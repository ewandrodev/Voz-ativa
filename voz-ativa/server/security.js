import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64;
const MAXMEM = 128 * N * R * 2; // folga sobre os 32 MiB exigidos

/** Gera "scrypt$N$r$p$salt$hash" (base64). Nunca guardamos a senha. */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

const DUMMY = hashPassword('senha-falsa-para-igualar-tempo');

/** Compara em tempo constante. Com hash ausente, gasta o mesmo tempo (evita revelar se o e-mail existe). */
export async function verifyPassword(password, stored) {
  const hash = stored || await DUMMY;
  const [alg, n, r, p, salt, key] = hash.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(key, 'base64');
  const got = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length,
    { N: +n, r: +r, p: +p, maxmem: 128 * +n * +r * 2 });
  return Boolean(stored) && timingSafeEqual(got, expected);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = v => createHash('sha256').update(v).digest('hex');

/** Compara segredos de tamanhos diferentes em tempo constante. */
export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}
