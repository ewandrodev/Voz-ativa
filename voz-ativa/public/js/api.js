// Única camada que fala com o servidor. Nenhuma tela usa fetch diretamente.
export class ApiError extends Error {
  constructor(status, message, campos) { super(message); this.status = status; this.campos = campos || {}; }
}

export async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const opts = { method, credentials: 'same-origin', headers: { ...headers } };
  if (raw !== undefined) opts.body = raw;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }

  let res;
  try { res = await fetch('/api' + path, opts); }
  catch { throw new ApiError(0, 'Sem conexão com o servidor. Verifique a internet e tente de novo.'); }

  let data = null;
  try { data = await res.json(); } catch { /* resposta sem corpo */ }
  if (!res.ok) throw new ApiError(res.status, data?.erro || 'Algo deu errado. Tente de novo.', data?.campos);
  return data;
}
