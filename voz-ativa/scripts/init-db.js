// Cria (ou recria, com --reset) o banco SQLite e carrega os dados iniciais.
import { existsSync, rmSync } from 'node:fs';
import { buildConfig } from '../server/config.js';
import { openDb, ensureSchema } from '../server/db.js';

const cfg = buildConfig();
if (process.argv.includes('--reset')) {
  for (const suf of ['', '-wal', '-shm']) rmSync(cfg.dbPath + suf, { force: true });
  console.log('Banco anterior removido.');
}
const existed = existsSync(cfg.dbPath);
const db = openDb(cfg.dbPath);
ensureSchema(db);
const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
console.log(`${existed ? 'Banco atualizado' : 'Banco criado'}: ${cfg.dbPath}`);
console.log('Tabelas:', tabelas.join(', '));
db.close();
