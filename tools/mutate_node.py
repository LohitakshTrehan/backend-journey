#!/usr/bin/env python3
"""Runs wrong implementations of a Node lab, or of the notes app, against its tests.

Usage: python3 tools/mutate_node.py APP MUTANTS.py --work DIR [--tests 'test/ch04.test.mjs' ...]
           [--db postgres://postgres@127.0.0.1/BASE] [-j 2] [--timeout 90] [--only NAME ...] [--env K=V ...]

  APP         the finished code, with its tests (a rebuilt state; its node_modules is linked, not copied)
  MUTANTS.py  defines MUTANTS, a list of
                  (name, file, old, new)                  one replacement, or
                  (name, [(file, old, new), ...])         several
              `old` must occur exactly once in the file. `new` replaces it.
  --work      a new or empty folder for the copies
  --tests     the test files to run, relative to APP (default: Node's own discovery)
  --db        TEST_DATABASE_URL's base. Each worker gets its own database, BASE_m0, BASE_m1 and so on,
              created if missing, because freshDatabase names a test file's database after the base.
  -j          how many mutants run at once

Each mutant must pass `node --check` and must load: a syntax error fails every test and looks caught.
Files that start something when imported (server.mjs, worker.mjs) are only syntax-checked.
A mutant is CAUGHT when a test fails, and ACCEPTED when every test passes. ALL FAILED means that every
test failed: check that the mutant breaks what you meant, and not the whole file.
The unchanged code runs first, and must pass.
"""
import argparse, os, re, runpy, shutil, subprocess, sys, threading, queue
from pathlib import Path

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('app'); ap.add_argument('mutants'); ap.add_argument('--work', required=True)
ap.add_argument('--tests', nargs='*', default=[]); ap.add_argument('--db'); ap.add_argument('-j', type=int, default=2)
ap.add_argument('--timeout', type=int, default=90); ap.add_argument('--only', nargs='*'); ap.add_argument('--env', nargs='*', default=[])
a = ap.parse_args()
app, work = Path(a.app).resolve(), Path(a.work).resolve()
work.mkdir(parents=True, exist_ok=True)
STARTS = {'server.mjs', 'worker.mjs', 'migrate.mjs', 'supervisor.mjs', 'scale.mjs', 'gameday.mjs'}

mutants = []
for m in runpy.run_path(a.mutants)['MUTANTS']:
    name, edits = (m[0], m[1]) if len(m) == 2 else (m[0], [tuple(m[1:])])
    if not a.only or name in a.only: mutants.append((name, edits))
if len({n for n, _ in mutants}) != len(mutants): sys.exit('two mutants share a name')

def run(cmd, cwd, env=None, timeout=20):
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    try:
        out, _ = p.communicate(timeout=timeout)
        return p.returncode, out
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, 9)
        out, _ = p.communicate()
        return None, out

def copy(dest):
    if dest.exists(): sys.exit(f'{dest} exists: use a new --work folder')
    shutil.copytree(app, dest, symlinks=True, ignore=shutil.ignore_patterns('node_modules', '.tap.out'))
    if (app / 'node_modules').exists(): (dest / 'node_modules').symlink_to((app / 'node_modules').resolve())

def judge(name, edits, env):
    dest = work / re.sub(r'[^A-Za-z0-9_-]+', '-', name)
    copy(dest)
    for file, old, new in edits:
        text = (dest / file).read_text()
        if text.count(old) != 1: return 'INVALID', f'{file}: the old text occurs {text.count(old)} times'
        if old == new: return 'INVALID', f'{file}: nothing changes'
        (dest / file).write_text(text.replace(old, new))
    for file in {e[0] for e in edits}:
        if not file.endswith('.mjs') and not file.endswith('.js'): continue
        code, out = run(['node', '--check', file], dest)
        if code != 0: return 'INVALID', f'{file} does not parse: ' + ' '.join(out.split())[:200]
        if Path(file).name not in STARTS and not file.startswith(('test/', 'load/', 'fixtures/', 'bench/')):
            code, out = run(['node', '--input-type=module', '-e', f"await import('./{file}'); process.exit(0)"], dest)
            if code not in (0, None): return 'INVALID', f'{file} does not load: ' + ' '.join(out.split())[:200]
    code, out = run(['node', '--test', '--test-reporter=tap', '--test-concurrency=1', *a.tests], dest, env, a.timeout)
    (dest / '.tap.out').write_text(out)
    failed = [re.sub(r'\s+#.*', '', l)[7:] for l in out.splitlines() if l.startswith('not ok')]
    passed = sum(l.startswith('ok ') and '# SKIP' not in l for l in out.splitlines())
    if code is None: return 'CAUGHT', f'hung for {a.timeout} s; failed before that: {"; ".join(failed) or "none"}'
    if code == 0: return 'ACCEPTED', f'{passed} tests pass'
    if not passed: return 'ALL FAILED', '; '.join(failed)[:300]
    return 'CAUGHT', '; '.join(failed)[:300]

def env_for(k):
    env = {**os.environ, **dict(e.split('=', 1) for e in a.env)}
    if a.db:
        head, base = a.db.rsplit('/', 1)
        name = f'{base}_m{k}'
        subprocess.run(['psql', f'{head}/postgres', '-qc', f'create database {name}'], capture_output=True)
        env['TEST_DATABASE_URL'] = f'{head}/{name}'
    return env

envs = [env_for(k) for k in range(a.j)]
kind, note = judge('unchanged', [], envs[0])
print(f'{"unchanged":<44} {"passes" if kind == "ACCEPTED" else kind}  {note}', flush=True)
if kind != 'ACCEPTED': sys.exit('the unchanged code must pass first')
todo, results, lock = queue.Queue(), {}, threading.Lock()
for m in mutants: todo.put(m)

def worker(env):
    while True:
        try: name, edits = todo.get_nowait()
        except queue.Empty: return
        kind, note = judge(name, edits, env)
        with lock:
            results[name] = kind
            print(f'{name:<44} {kind}  {note}', flush=True)

threads = [threading.Thread(target=worker, args=(e,)) for e in envs]
for t in threads: t.start()
for t in threads: t.join()
by = {k: [n for n, _ in mutants if results[n] == k] for k in ('CAUGHT', 'ALL FAILED', 'ACCEPTED', 'INVALID')}
print('\n' + ', '.join(f'{len(v)} {k.lower()}' for k, v in by.items()))
for k in ('ACCEPTED', 'INVALID', 'ALL FAILED'):
    if by[k]: print(f'{k}: ' + ', '.join(by[k]))
sys.exit(1 if by['ACCEPTED'] or by['INVALID'] else 0)
