// Hard problem 1, sandbox check: the user tower in Node, served over HTTP.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-node';

const dir = new URL(process.env.OUT ?? '../onnx-out/', import.meta.url);
const { items, ufeat, known } = JSON.parse(readFileSync(new URL('vectors.json', dir), 'utf8'));
const knownUsers = new Set(known);
const session = await ort.InferenceSession.create(new URL('user_tower.onnx', dir).pathname);

async function recommend(user, k = 50) {
  const id = knownUsers.has(user) ? user : 0;
  const feeds = {
    ids: new ort.Tensor('int64', BigInt64Array.from([BigInt(id)]), [1]),
    feats: new ort.Tensor('float32', Float32Array.from(ufeat[user]), [1, ufeat[user].length]),
  };
  const { vectors } = await session.run(feeds);
  const u = vectors.data;
  const scored = [];
  for (let i = 1; i < items.length; i++) {
    let s = 0;
    for (let d = 0; d < u.length; d++) s += u[d] * items[i][d];
    scored.push([s, i]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  return scored.slice(0, k).map(([, i]) => i);
}

const server = createServer(async (req, res) => {
  const m = req.url.match(/^\/recommendations\/(\d+)$/);
  if (!m) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ items: await recommend(Number(m[1])) }));
});
server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const want = JSON.parse(readFileSync(new URL('expected.json', dir), 'utf8'));
  const times = [];
  let same = 0, overlap = 0;
  for (let round = 0; round < 5; round++) {
    for (const user of [...want.warm, ...want.cold]) {
      const began = performance.now();
      const { items: got } = await (await fetch(`http://127.0.0.1:${port}/recommendations/${user}`)).json();
      times.push(performance.now() - began);
      if (round === 0) {
        const exp = want.expected[user];
        if (JSON.stringify(got) === JSON.stringify(exp)) same++;
        overlap += got.filter((i) => exp.includes(i)).length / 50;
      }
    }
  }
  times.sort((a, b) => a - b);
  const pct = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(2);
  console.log(`same top 50, in order: ${same} of ${want.warm.length + want.cold.length} users; mean overlap ${(overlap / 20).toFixed(3)}`);
  console.log(`${times.length} requests: p50 ${pct(0.5)} ms, p95 ${pct(0.95)} ms`);
  server.close();
});
