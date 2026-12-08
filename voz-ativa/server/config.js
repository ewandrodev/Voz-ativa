import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Lê o .env (se existir) e monta a configuração. Aceita sobrescritas para testes. */
export function buildConfig(overrides = {}) {
  try { process.loadEnvFile(resolve(ROOT, '.env')); } catch { /* sem .env: usa o ambiente */ }
  const e = process.env;
  const isProd = e.NODE_ENV === 'production';

  const cfg = {
    root: ROOT,
    isProd,
    host: e.HOST || '127.0.0.1',
    port: Number(e.PORT || 3000),
    dbPath: resolve(ROOT, e.DB_PATH || 'database/voz_ativa.db'),
    uploadDir: resolve(ROOT, e.UPLOAD_DIR || 'uploads'),
    publicDir: resolve(ROOT, 'public'),
    managementCode: e.VOZ_CODIGO_GESTAO || '',
    sessionHours: Number(e.SESSION_HOURS || 8),
    trustProxy: e.TRUST_PROXY === 'true',
    allowedOrigins: (e.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
    maxUploadBytes: 5 * 1024 * 1024,
    maxJsonBytes: 64 * 1024,
    maxAttachmentsPerItem: 3,
    rateLimit: true,
    ...overrides,
  };

  if (cfg.isProd && cfg.managementCode.length < 12) {
    throw new Error('Em produção, VOZ_CODIGO_GESTAO precisa ter pelo menos 12 caracteres.');
  }
  return cfg;
}
