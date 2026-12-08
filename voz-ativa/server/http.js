export class HttpError extends Error {
  constructor(status, message, campos) {
    super(message);
    this.status = status;
    this.campos = campos;
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function readBody(req, limit) {
  if (Number(req.headers['content-length'] || 0) > limit) throw new HttpError(413, 'Conteúdo grande demais.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Conteúdo grande demais.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(req, limit) {
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Envie os dados em JSON.');
  }
  const raw = await readBody(req, limit);
  let data;
  try { data = JSON.parse(raw.toString('utf8') || '{}'); }
  catch { throw new HttpError(400, 'JSON inválido.'); }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Formato inválido.');
  return data;
}

export class Router {
  routes = [];
  add(method, path, ...handlers) {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handlers });
  }
  match(method, pathname) {
    let pathMatched = false;
    for (const route of this.routes) {
      const m = route.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = {};
      try { route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); }
      catch { throw new HttpError(400, 'Endereço inválido.'); }
      return { route, params };
    }
    return { pathMatched };
  }
}

export const requireAuth = ctx => {
  if (!ctx.user) throw new HttpError(401, 'Faça login para continuar.');
};
export const requireRole = papel => ctx => {
  requireAuth(ctx);
  if (ctx.user.papel !== papel) throw new HttpError(403, 'Você não tem permissão para esta ação.');
};

/** Limitador por IP (janela fixa, em memória). Para vários servidores, troque por Redis. */
export function createLimiter(enabled = true) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 60_000);
  timer.unref();
  const limiter = (name, max, windowMs) => ctx => {
    if (!enabled) return;
    const key = `${name}:${ctx.ip}`;
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset < now) { e = { n: 0, reset: now + windowMs }; hits.set(key, e); }
    if (++e.n > max) {
      ctx.res.setHeader('Retry-After', Math.ceil((e.reset - now) / 1000));
      throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    }
  };
  limiter.stop = () => clearInterval(timer);
  return limiter;
}

/** Defesa contra CSRF: cookie SameSite=Strict + conferência de Origin/Sec-Fetch-Site. */
export function checkOrigin(req, cfg) {
  const site = req.headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) throw new HttpError(403, 'Origem não autorizada.');
  const origin = req.headers.origin;
  if (!origin) return;
  let host;
  try { host = new URL(origin).host; } catch { throw new HttpError(403, 'Origem não autorizada.'); }
  if (host !== req.headers.host && !cfg.allowedOrigins.includes(origin)) {
    throw new HttpError(403, 'Origem não autorizada.');
  }
}

export function setSecurityHeaders(res, cfg) {
  const csp = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'",
    "form-action 'self'", "frame-ancestors 'none'",
  ];
  if (cfg.isProd) csp.push('upgrade-insecure-requests');
  res.setHeader('Content-Security-Policy', csp.join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (cfg.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}
