#!/usr/bin/env node
/*
 * Backup automatizado do banco SQLite do portal (portal.db).
 * Uso: node backup-sqlite.js [DB_PATH] [BACKUP_DIR]
 * Variaveis de ambiente: DB_PATH, BACKUP_DIR, RETENTION_DAYS (padrao 7)
 *
 * Faz: checkpoint WAL, integridade do banco original, copia o arquivo .db
 * carimbado com data/hora, verifica integridade da copia, rotina de rotacao
 * (remove backups mais antigos que RETENTION_DAYS) e emite um manifesto JSON.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || process.argv[2] || path.join(__dirname, 'portal.db');
const BACKUP_DIR = process.env.BACKUP_DIR || process.argv[3] || path.join(__dirname, 'backups');
const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 7);

function log(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function nowIso() {
  return new Date().toISOString();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function fileSize(p) {
  try { return fs.statSync(p).size; } catch (_) { return -1; }
}

try {
  ensureDir(BACKUP_DIR);

  const db = new DatabaseSync(DB_PATH, { readonly: true });

  // 1) integridade do banco original
  const check = db.prepare('PRAGMA integrity_check').get();
  if (check.integrity_check !== 'ok') {
    log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed',
      reason: 'integrity_check_original', detail: JSON.stringify(check), db: DB_PATH });
    process.exit(1);
  }

  // 2) checkpoint do WAL para o arquivo .db ficar consistente para copia
  try { db.prepare('PRAGMA wal_checkpoint(FLUSH)').get(); } catch (_) { /* best effort */ }
  db.close();

  // 3) copia carimbada
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupName = `portal.db.${ts}.bak`;
  const backupPath = path.join(BACKUP_DIR, backupName);
  fs.copyFileSync(DB_PATH, backupPath);

  // 4) verifica integridade da copia
  const copy = new DatabaseSync(backupPath, { readonly: true });
  const checkCopy = copy.prepare('PRAGMA integrity_check').get();
  copy.close();
  if (checkCopy.integrity_check !== 'ok') {
    fs.unlinkSync(backupPath);
    log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed',
      reason: 'integrity_check_copia', detail: JSON.stringify(checkCopy), backup: backupPath });
    process.exit(1);
  }

  // 5) rotacao de backups antigos
  const agora = Date.now();
  const limite = RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const removidos = [];
  for (const entry of fs.readdirSync(BACKUP_DIR)) {
    if (!entry.startsWith('portal.db.') || !entry.endsWith('.bak')) continue;
    const full = path.join(BACKUP_DIR, entry);
    const stat = fs.statSync(full);
    if (agora - stat.mtimeMs > limite) {
      fs.unlinkSync(full);
      removidos.push(entry);
    }
  }

  log({
    ts: nowIso(), level: 'info', action: 'backup', status: 'ok',
    db: DB_PATH, backup: backupPath, size_bytes: fileSize(backupPath),
    retention_days: RETENTION_DAYS, removidos,
  });
} catch (err) {
  log({ ts: nowIso(), level: 'error', action: 'backup', status: 'failed',
    reason: err.message, db: DB_PATH });
  process.exit(1);
}
