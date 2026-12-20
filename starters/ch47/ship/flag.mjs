// Sets a feature flag (Chapter 47):
//
//   DATABASE_URL=postgres://localhost/notes_dev node ship/flag.mjs ask-notes --percent 10
//   node ship/flag.mjs ask-notes --allow you@example.com   (you see it whatever the percentage)
//   node ship/flag.mjs ask-notes --kill                    (off for everyone, within the cache's 5 s)
//   node ship/flag.mjs ask-notes --on                      (back on, at its percentage)
//   node ship/flag.mjs                                     (lists every flag)
import pg from 'pg';
import { setFlag } from './flags.mjs';

const [name, option, value] = process.argv.slice(2);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
try {
  if (name) {
    if (option === '--percent') {
      const percent = Number(value);
      if (!(percent >= 0 && percent <= 100)) throw new Error('--percent takes a number from 0 to 100');
      await setFlag(pool, name, { percent });
    } else if (option === '--kill') await setFlag(pool, name, { enabled: false });
    else if (option === '--on') await setFlag(pool, name, { enabled: true });
    else if (option === '--allow') {
      const { rows: [user] } = await pool.query('SELECT id FROM users WHERE email = $1', [value]);
      if (!user) throw new Error(`no user with the email ${value}`);
      const { rows: [flag] } = await pool.query('SELECT allow FROM feature_flags WHERE name = $1', [name]);
      await setFlag(pool, name, { allow: [...new Set([...(flag?.allow ?? []), user.id])] });
    } else throw new Error('use --percent N, --allow EMAIL, --kill or --on');
  }
  const { rows } = await pool.query('SELECT name, enabled, percent, cardinality(allow) AS allowed FROM feature_flags ORDER BY name');
  for (const r of rows) console.log(`${r.name}: ${r.enabled ? `on for ${Number(r.percent)}%` : 'KILLED'}, plus ${r.allowed} allowed`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
