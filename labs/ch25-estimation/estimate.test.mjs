import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bandwidth, cacheBytes, formatBytes, inFlight, maxThroughput, model, parseQuantity, peakPerSecond, perSecond,
  serversNeeded, storageBytes,
} from './estimate.mjs';
import { snapshot, used } from './cpu-seconds.mjs';

const close = (actual, expected, what) => assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * 1e-9, `${what}: got ${actual}, want ${expected}`);

test('perSecond spreads a day over 86,400 seconds', () => {
  close(perSecond(86_400), 1, 'perSecond(86,400)');
  close(perSecond(1_000_000), 11.574074074074074, 'a million a day');
});

test('peakPerSecond multiplies the average by the peak factor', () => {
  close(peakPerSecond(86_400_000, 3), 3000, 'peakPerSecond(86.4M, 3)');
  close(peakPerSecond(864_000, 1), 10, 'a factor of 1 is the average');
});

test('storageBytes counts every day of every year, on every copy', () => {
  close(storageBytes({ itemsPerDay: 1000, bytesPerItem: 1000, years: 1, replication: 3 }), 1.095e9, 'one year, 3 copies');
  close(storageBytes({ itemsPerDay: 1000, bytesPerItem: 1000, years: 2 }), 7.3e8, 'replication defaults to 1');
});

test('bandwidth and inFlight (Little\'s law)', () => {
  close(bandwidth(6944, 8000), 55_552_000, 'bandwidth');
  close(inFlight(2000, 0.025), 50, '2,000 a second at 25 ms');
  close(inFlight(100, 2), 200, '100 a second at 2 s');
  close(inFlight(250, 0.0102), 2.55, '250 a second at 10.2 ms: an average isn\'t a whole number, so don\'t round it');
});

test('cacheBytes keeps the hot fraction of a day\'s reads, a fifth by default', () => {
  close(cacheBytes({ readsPerDay: 200e6, bytesPerRead: 8000 }), 320e9, 'default hotFraction');
  close(cacheBytes({ readsPerDay: 1e6, bytesPerRead: 1000, hotFraction: 0.5 }), 5e8, 'hotFraction 0.5');
});

test('maxThroughput names the resource that runs out first', () => {
  const app = { name: 'app', units: 1, demandSeconds: 0.00085 };
  const postgres = { name: 'postgres', units: 4, demandSeconds: 0.0012 };
  const one = maxThroughput([app, postgres]);
  assert.equal(one.bottleneck, 'app');
  close(one.perSecond, 1176.4705882352941, 'one app process');
  const four = maxThroughput([{ ...app, units: 4 }, postgres]);
  assert.equal(four.bottleneck, 'postgres', 'with four app processes, Postgres runs out first');
  close(four.perSecond, 3333.3333333333335, 'four app processes');
  assert.throws(() => maxThroughput([{ name: 'pool', units: 10, demandSeconds: 0 }]), RangeError);
  assert.throws(() => maxThroughput([]), RangeError);
  assert.throws(() => maxThroughput([{ name: 'app', units: 0, demandSeconds: 0.001 }]), RangeError, 'no workers at all');
  assert.throws(() => maxThroughput([app, { name: 'pool', units: 0, demandSeconds: 0.001 }]), RangeError, 'every resource is checked, not only the first');
  assert.throws(() => maxThroughput([{ name: 'app', unit: 1, demandSeconds: 0.001 }]), RangeError, 'a resource with no units (here the key is misspelled) should be refused, not get a ceiling of NaN');
  // cpu-seconds.mjs, which measures the demands: a process that starts between two snapshots counts in full.
  const rows = [{ pid: '1', name: 'postgres', seconds: 5 }, { pid: '2', name: 'postgres', seconds: 1 }];
  const before = snapshot(['db=postgres'], rows.slice(0, 1));
  assert.deepEqual(used(before, snapshot(['db=postgres'], [{ ...rows[0], seconds: 7 }, rows[1]])), { db: 3 }, 'process 1 used 2 seconds more, and the new process 2 used 1');
});

test('serversNeeded runs each server at the target utilization, plus spares', () => {
  assert.equal(serversNeeded({ peakPerSecond: 7638.9, perServerPerSecond: 1000 }), 12);
  assert.equal(serversNeeded({ peakPerSecond: 1400, perServerPerSecond: 1000, targetUtilization: 0.7, spares: 0 }), 2);
  assert.equal(serversNeeded({ peakPerSecond: 1401, perServerPerSecond: 1000, targetUtilization: 0.7, spares: 2 }), 5);
  // 350 * 0.7 is 244.99999999999997 in floating point, so rounding up 245 / (350 * 0.7) as it is gives 2.
  assert.equal(serversNeeded({ peakPerSecond: 245, perServerPerSecond: 350, targetUtilization: 0.7, spares: 0 }), 1, "exactly one server's worth of work needs one server");
  assert.equal(serversNeeded({ peakPerSecond: 2000, perServerPerSecond: 1000, targetUtilization: 1, spares: 0 }), 2, 'a target of 1, all of a server, is allowed');
  for (const targetUtilization of [70, 0]) {
    assert.throws(() => serversNeeded({ peakPerSecond: 7639, perServerPerSecond: 1000, targetUtilization }), RangeError, `a targetUtilization of ${targetUtilization} should be a RangeError: it's a share, above 0 and at most 1`);
  }
});

test('parseQuantity reads the numbers people write', () => {
  assert.equal(parseQuantity('219 TB'), 219e12);
  assert.equal(parseQuantity('320 GiB'), 320 * 2 ** 30);
  assert.equal(parseQuantity('1.2K/s'), 1200);
  assert.equal(parseQuantity('1.2 kB'), 1200, 'kB, the SI symbol, with a lowercase k');
  assert.equal(parseQuantity('56 MB/s'), 56e6);
  assert.equal(parseQuantity('7,638'), 7638);
  assert.equal(parseQuantity('12'), 12);
  assert.equal(parseQuantity('7,638/s'), 7638, 'a rate with no prefix');
  assert.equal(parseQuantity('200,000,000'), 2e8, 'remove every comma, not only the first');
  assert.equal(parseQuantity('1,234.5 MB'), 1.2345e9, 'commas and a decimal point together');
  for (const [i, prefix] of ['K', 'M', 'G', 'T', 'P'].entries()) {
    assert.equal(parseQuantity(`5 ${prefix}B`), 5 * 1000 ** (i + 1), `5 ${prefix}B is in powers of 1,000`);
    assert.equal(parseQuantity(`5 ${prefix}iB`), 5 * 1024 ** (i + 1), `5 ${prefix}iB is in powers of 1,024`);
  }
  assert.throws(() => parseQuantity('lots'), /lots/);
  assert.throws(() => parseQuantity('2.5e6'), /2\.5e6/, 'the whole text must be a quantity, not just its start');
  assert.throws(() => parseQuantity('10 Mbit/s'), /Mbit/, 'bits are not bytes: 10 Mbit/s is 1.25 MB/s');
  assert.throws(() => parseQuantity('10 Mb/s'), /10 Mb\/s/, 'a lowercase b is bits too, not bytes');
  assert.throws(() => parseQuantity('5 b'), /5 b/, 'bits with no prefix');
  assert.throws(() => parseQuantity('1.5.2'), /1\.5\.2/, 'two decimal points are not a number: throw, rather than return NaN');
  assert.throws(() => parseQuantity('1,5 TB'), /1,5 TB/, 'a comma that isn\'t between groups of three digits: 1,5 may mean 1.5, and must not be read as 15');
});

test('formatBytes uses powers of 1,000 and three significant digits', () => {
  assert.equal(formatBytes(219e12), '219 TB');
  assert.equal(formatBytes(55_555_555), '55.6 MB');
  assert.equal(formatBytes(2000), '2 KB');
  assert.equal(formatBytes(999), '999 B');
  assert.equal(formatBytes(1e12), '1 TB', 'exactly 1,000 GB is the next unit');
  assert.equal(formatBytes(1_234_567), '1.23 MB');
  assert.equal(formatBytes(3.2e18), '3200 PB');
  assert.equal(formatBytes(999_600), '1 MB', '999.6 KB rounds to 1,000 KB: that is 1 MB');
  assert.equal(formatBytes(999_999_999_999), '1 TB');
});

const NOTES_APP = {
  dailyActiveUsers: 10_000_000, readsPerUser: 20, writesPerUser: 2, peakFactor: 3, bytesPerWrite: 2000, bytesPerRead: 8000,
  years: 5, replication: 3, hotFraction: 0.2, perServerPerSecond: 1000, targetUtilization: 0.7, spares: 1,
};

test('model puts the pieces together for a product', () => {
  const m = model(NOTES_APP);
  close(m.readsPerSecond, 2314.814814814815, 'readsPerSecond');
  close(m.writesPerSecond, 231.4814814814815, 'writesPerSecond');
  close(m.peakReadsPerSecond, 6944.444444444444, 'peakReadsPerSecond');
  close(m.peakWritesPerSecond, 694.4444444444445, 'peakWritesPerSecond');
  close(m.storageBytes, 219e12, 'storageBytes');
  close(m.peakEgressBytesPerSecond, 55_555_555.55555555, 'peakEgressBytesPerSecond');
  close(m.cacheBytes, 320e9, 'cacheBytes');
  assert.equal(m.servers, 12);
  assert.deepEqual(Object.keys(m).sort(), ['cacheBytes', 'peakEgressBytesPerSecond', 'peakReadsPerSecond', 'peakWritesPerSecond',
    'readsPerSecond', 'servers', 'storageBytes', 'writesPerSecond']);
  const other = model({ ...NOTES_APP, hotFraction: 0.5, spares: 3 });
  close(other.cacheBytes, 800e9, 'cacheBytes with hotFraction 0.5: the model passes hotFraction on');
  assert.equal(other.servers, 14, 'servers with 3 spares: 11 + 3, so the model passes spares on');
  const bare = model({ ...NOTES_APP, replication: 1, spares: 0 });
  close(bare.storageBytes, 73e12, 'storageBytes with replication 1: the model passes replication on');
  assert.equal(bare.servers, 11, 'servers with 0 spares: 0 is a number, not a missing input');
});

test('model names the first input that is missing', () => {
  const { peakFactor, ...rest } = NOTES_APP;
  assert.throws(() => model(rest), /missing input: peakFactor/);
  assert.throws(() => model({}), /missing input: dailyActiveUsers/, 'the first in INPUTS order, not the last');
  assert.throws(() => model({ ...NOTES_APP, years: null }), /missing input: years/);
  assert.throws(() => model({ ...NOTES_APP, spares: '1' }), /missing input: spares/, 'a number written as a string is still missing');
});
