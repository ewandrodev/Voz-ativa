import { newToken, sha256 } from './security.js';
import { nowIso } from './db.js';

export function createSessions(db, cfg) {
  const COOKIE = cfg.isProd ? '__Host-sid' : 'sid'; // __Host- exige Secure, Path=/ e sem Domain
  const maxAge = Math.round(cfg.sessionHours * 3600);

  const insert = db.prepare(
    'INSERT INTO sessoes (token_hash, usuario_id, expira_em, ip, user_agent) VALUES (?,?,?,?,?)');
  const find = db.prepare(`
    SELECT u.id, u.nome, u.email, u.papel, u.cargo, u.setor
    FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ? AND s.expira_em > ? AND u.ativo = 1`);
  const remove = db.prepare('DELETE FROM sessoes WHERE token_hash = ?');
  const purge = db.prepare('DELETE FROM sessoes WHERE expira_em <= ?');

  const parseCookies = header => Object.fromEntries(
    String(header || '').split(';').map(p => p.trim()).filter(Boolean).map(p => {
      const i = p.indexOf('=');
      return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 1)];
    }));

  const cookieAttrs = `Path=/; HttpOnly; SameSite=Strict${cfg.isProd ? '; Secure' : ''}`;

  return {
    /** Cria sessão NOVA (token novo a cada login evita fixação de sessão) e envia o cookie. */
    start(res, userId, ctx) {
      const token = newToken();
      const expires = new Date(Date.now() + maxAge * 1000).toISOString();
      insert.run(sha256(token), userId, expires, ctx.ip, String(ctx.req.headers['user-agent'] || '').slice(0, 200));
      res.setHeader('Set-Cookie', `${COOKIE}=${token}; Max-Age=${maxAge}; ${cookieAttrs}`);
    },
    fromRequest(req) {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (!token || token.length > 100) return null;
      return find.get(sha256(token), nowIso()) ?? null;
    },
    end(req, res) {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (token) remove.run(sha256(token));
      res.setHeader('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieAttrs}`);
    },
    purgeExpired: () => purge.run(nowIso()),
  };
}
