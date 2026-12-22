#!/usr/bin/env node
/*
 * Backup atomico e seguro do banco SQLite (compativel com WAL).
 * Uso: node backup-sqlite.js [DB_PATH] [BACKUP_DIR]
 * Env: DB_PATH, BACKUP_DIR, RETENTION_DAYS (padrao 7)
 *
 * Usa VACUUM INTO para gerar snapshot consistente mesmo com o banco em uso,
 * valida PRAGMA integrity_check na copia e aplica rotacao por RETENTION_DAYS.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.argv[2] || process.env.DB_PATH || '/data/portal.db';
const BACKUP_DIR = process.argv[3] || process.env.BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 7);

function log(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function nowIso() {
  return new Date().toISOString();
}

function safeSqlString(p) {
  return "'" + String(p).replace(/'/g, "''") + "'";
}

try {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupPath = path.join(BACKUP_DIR, `portal.db.${ts}.bak`);

  if (fs.existsSync(backupPath)) {
    fs.unlinkSync(backupPath);
  }

  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    const origCheck = db.prepare('PRAGMA integrity_check').get();
    if (!origCheck || origCheck.integrity_check !== 'ok') {
      log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed', reason: 'integrity_check_original', db: DB_PATH });
      process.exit(1);
    }
    db.exec(`VACUUM INTO ${safeSqlString(backupPath)};`);
  } finally {
    db.close();
  }

  const copy = new DatabaseSync(backupPath, { readonly: true });
  try {
    const copyCheck = copy.prepare('PRAGMA integrity_check').get();
    if (!copyCheck || copyCheck.integrity_check !== 'ok') {
      copy.close();
      fs.unlinkSync(backupPath);
      log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed', reason: 'integrity_check_copy', backup: backupPath });
      process.exit(1);
    }
  } finally {
    try { copy.close(); } catch (_) {}
  }

  const nowMs = Date.now();
  const limitMs = RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const entry of fs.readdirSync(BACKUP_DIR)) {
    if (!entry.startsWith('portal.db.') || !entry.endsWith('.bak')) continue;
    const full = path.join(BACKUP_DIR, entry);
    if (nowMs - fs.statSync(full).mtimeMs > limitMs) {
      fs.unlinkSync(full);
      removed.push(entry);
    }
  }

  log({
    ts: nowIso(),
    level: 'info',
    action: 'backup',
    status: 'ok',
    db: DB_PATH,
    backup: backupPath,
    size_bytes: fs.statSync(backupPath).size,
    retention_days: RETENTION_DAYS,
    removed,
  });
} catch (err) {
  log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed', reason: err.message, db: DB_PATH });
  process.exit(1);
}
