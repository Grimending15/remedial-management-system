/*
 * Database backup (production ops).
 * Run from server/:  node scripts/backup-db.js
 * Writes a timestamped mysqldump to server/backups/ (git-ignored).
 * Schedule it with cron/systemd/Task Scheduler, e.g. nightly:
 *   0 2 * * *  cd /path/to/server && node scripts/backup-db.js >> backups/backup.log 2>&1
 * Requires `mysqldump` on PATH (or set MYSQLDUMP_PATH).
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || '127.0.0.1';
const port = process.env.DB_PORT || '3306';
const user = process.env.DB_USER || 'root';
const database = process.env.DB_NAME || 'remedial_management';
const mysqldump = process.env.MYSQLDUMP_PATH || 'mysqldump';

const backupDir = path.join(__dirname, '..', 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = path.join(backupDir, `${database}-${stamp}.sql`);
const out = fs.createWriteStream(outFile);

const child = spawn(mysqldump, [
  `--host=${host}`,
  `--port=${port}`,
  `--user=${user}`,
  '--single-transaction',
  '--routines',
  '--triggers',
  database,
], {
  env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' },
});

child.stdout.pipe(out);
child.stderr.on('data', (chunk) => process.stderr.write(chunk));
child.on('error', (err) => {
  console.error(`Failed to start mysqldump (${mysqldump}): ${err.message}`);
  process.exit(1);
});
child.on('close', (code) => {
  out.end();
  if (code !== 0) {
    console.error(`mysqldump exited with code ${code}`);
    process.exit(code);
  }
  console.log(`Backup written: ${outFile}`);
});
