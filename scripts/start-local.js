import { mkdirSync, existsSync, readFileSync, realpathSync, lstatSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { EXERCISE_LIBRARY } from '../public/config/exercise-library.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
execFileSync(process.execPath, ['scripts/build.js'], { cwd:root, stdio:'inherit' });
const state = path.join(root, 'local-state');
const userPort = process.argv[2] || '5188';
if (!/^\d+$/.test(userPort) || Number(userPort)<1024 || Number(userPort)>65535) throw new Error('Choose a TCP port from 1024 to 65535.');
mkdirSync(state, { recursive:true, mode:0o700 });
if (realpathSync(state) !== path.join(realpathSync(root), 'local-state')) throw new Error('Local state must be a real directory.');
const dbpath = path.join(state, 'journal.sqlite');
try { if (!lstatSync(dbpath).isFile()) throw new Error('Database must be a regular file.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (!existsSync(dbpath)) {
  const db = new DatabaseSync(dbpath);
  try {
    db.exec('BEGIN');
    db.exec(readFileSync(path.join(root, 'schema-empty.sql'), 'utf8'));
    const add = db.prepare('INSERT INTO exercises VALUES (?,?,?,?,?,NULL,?,1)');
    for (const [id, row] of EXERCISE_LIBRARY) add.run(id,row.en,row.ru,row.group,row.equipment,'as_recorded');
    db.exec('COMMIT');
  } finally { db.close(); }
}
const child = spawn(process.execPath, ['server/index.js'], {
  cwd:root, stdio:'inherit',
  env:{ PATH:process.env.PATH, PORT:userPort, STATIC_DIR:'dist', DATABASE_PATH:dbpath, COOKIE_SECURE:'false',
    GYM_SYNC_V2_WRITES:'1', GYM_UUID_CREATION:'1', GYM_PULL_MODE:'version' }
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>child.kill(signal));
child.on('exit',(code)=>{ process.exitCode = code ?? 0; });
