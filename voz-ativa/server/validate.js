import { HttpError } from './http.js';
import { todayBR } from './db.js';

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Valida campos de um corpo JSON e acumula erros por campo. */
export function validator(body) {
  const campos = {};
  const fail = (name, msg) => { campos[name] ??= msg; return null; };

  const api = {
    str(name, label, { min = 1, max = 200, optional = false, multiline = false } = {}) {
      let v = body[name];
      if (v == null || v === '') return optional ? null : fail(name, `${label} é obrigatório.`);
      if (typeof v !== 'string') return fail(name, `${label} é inválido.`);
      v = v.normalize('NFC').replace(multiline ? CONTROL : /[\u0000-\u001F\u007F]/g, '').trim();
      if (v.length < min) return fail(name, `${label} precisa ter pelo menos ${min} caracteres.`);
      if (v.length > max) return fail(name, `${label} pode ter no máximo ${max} caracteres.`);
      return v;
    },
    email(name, label = 'E-mail') {
      const v = api.str(name, label, { max: 254 });
      if (v && !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(v)) return fail(name, `${label} inválido.`);
      return v?.toLowerCase() ?? null;
    },
    phone(name, label, optional) {
      const v = api.str(name, label, { max: 20, optional });
      if (v && !/^[\d\s()+-]{8,20}$/.test(v)) return fail(name, `${label} inválido.`);
      return v;
    },
    password(name, label = 'Senha') {
      const v = body[name];
      if (typeof v !== 'string' || !v) return fail(name, `${label} é obrigatória.`);
      if (v.length < 8) return fail(name, `${label} precisa ter pelo menos 8 caracteres.`);
      if (v.length > 128) return fail(name, `${label} pode ter no máximo 128 caracteres.`);
      if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return fail(name, `${label} precisa ter letras e números.`);
      return v;
    },
    oneOf(name, label, allowed) {
      const v = body[name];
      if (!allowed.includes(v)) return fail(name, `${label} inválido.`);
      return v;
    },
    date(name, label) {
      const v = body[name];
      const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
        && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
      if (!ok) return fail(name, `${label} inválida.`);
      if (v > todayBR()) return fail(name, `${label} não pode ser no futuro.`);
      if (v < '2000-01-01') return fail(name, `${label} inválida.`);
      return v;
    },
    bool: (name, dflt = false) => (typeof body[name] === 'boolean' ? body[name] : dflt),
    fail: (name, msg) => fail(name, msg),
    done() {
      const keys = Object.keys(campos);
      if (keys.length) throw new HttpError(422, campos[keys[0]], campos);
    },
  };
  return api;
}
