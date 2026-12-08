import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './config.js';

export function openDb(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return db;
}

/** Cria tabelas e dados iniciais se ainda não existirem (idempotente). */
export function ensureSchema(db) {
  db.exec(readFileSync(join(ROOT, 'database', 'schema.sql'), 'utf8'));
  db.exec(readFileSync(join(ROOT, 'database', 'seed.sql'), 'utf8'));
}

/** Executa fn dentro de uma transação. */
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const isUniqueViolation = err => /UNIQUE constraint/i.test(String(err?.message));
export const nowIso = () => new Date().toISOString();
/** Data de hoje no fuso de Maranhão (UTC-3), formato AAAA-MM-DD. */
export const todayBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
