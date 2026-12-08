import { openDb, ensureSchema } from './db.js';
import { createSessions } from './sessions.js';
import { HttpError, Router, sendJson, checkOrigin, setSecurityHeaders, createLimiter } from './http.js';
import { serveStatic } from './static.js';
import { metaRoutes } from './routes/meta.js';
import { authRoutes } from './routes/auth.js';
import { manifestacaoRoutes } from './routes/manifestacoes.js';
import { estatisticasRoutes } from './routes/estatisticas.js';

export function createApp(cfg) {
  const db = openDb(cfg.dbPath);
  ensureSchema(db);
  const sessions = createSessions(db, cfg);
  const limit = createLimiter(cfg.rateLimit);
  const router = new Router();
  const deps = { db, cfg, sessions, limit };

  metaRoutes(router, deps);
  authRoutes(router, deps);
  manifestacaoRoutes(router, deps);
  estatisticasRoutes(router, deps);

  const purgeTimer = setInterval(() => sessions.purgeExpired(), 10 * 60_000);
  purgeTimer.unref();
  sessions.purgeExpired();

  const clientIp = req => {
    if (cfg.trustProxy) {
      const parts = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1]; // o último é o que o nosso proxy anexou
    }
    return req.socket.remoteAddress || 'desconhecido';
  };

  async function listener(req, res) {
    setSecurityHeaders(res, cfg);
    let pathname;
    try { pathname = new URL(req.url, 'http://local').pathname; }
    catch { res.writeHead(400); return res.end(); }

    if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname, cfg);

    const url = new URL(req.url, 'http://local');
    const ctx = {
      req, res, cfg, ip: clientIp(req),
      query: Object.fromEntries(url.searchParams), params: {}, user: null,
      json: (status, data) => sendJson(res, status, data),
    };
    try {
      if (req.method !== 'GET') checkOrigin(req, cfg);
      const m = router.match(req.method, pathname);
      if (!m.route) throw new HttpError(m.pathMatched ? 405 : 404, m.pathMatched ? 'Método não permitido.' : 'Rota não encontrada.');
      ctx.params = m.params;
      ctx.user = sessions.fromRequest(req);
      for (const handler of m.route.handlers) {
        await handler(ctx);
        if (res.writableEnded) break;
      }
      if (!res.writableEnded) throw new Error('Rota sem resposta');
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err instanceof HttpError) {
        if (err.status === 413) res.setHeader('Connection', 'close');
        return sendJson(res, err.status, { erro: err.message, ...(err.campos && { campos: err.campos }) });
      }
      console.error('[erro]', req.method, pathname, err);
      sendJson(res, 500, { erro: 'Erro interno. Tente novamente em instantes.' });
    }
  }

  return {
    listener, db,
    close() { clearInterval(purgeTimer); limit.stop(); db.close(); },
  };
}
