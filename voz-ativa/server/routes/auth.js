import { HttpError, readJson } from '../http.js';
import { validator } from '../validate.js';
import { hashPassword, verifyPassword, safeEqual } from '../security.js';
import { isUniqueViolation, nowIso } from '../db.js';
import { CARGOS } from './meta.js';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

export function authRoutes(router, { db, cfg, sessions, limit }) {
  const audit = db.prepare('INSERT INTO auditoria (usuario_id, acao, detalhe, ip) VALUES (?,?,?,?)');
  const byEmail = db.prepare('SELECT * FROM usuarios WHERE email = ?');
  const insertUser = db.prepare(`INSERT INTO usuarios (nome, email, telefone, senha_hash, papel, cargo, setor)
                                 VALUES (?,?,?,?,?,?,?)`);
  const publicUser = u => ({ nome: u.nome, email: u.email, papel: u.papel, cargo: u.cargo ?? null, setor: u.setor ?? null });

  async function createAccount(ctx, gestao) {
    const body = await readJson(ctx.req, cfg.maxJsonBytes);
    const v = validator(body);
    const nome = v.str('nome', 'Nome', { min: 3, max: 120 });
    const email = v.email('email');
    const email2 = v.email('email_confirmacao', 'Confirmação de e-mail');
    const telefone = v.phone('telefone', 'Telefone', gestao);
    const senha = v.password('senha');
    const senha2 = typeof body.senha_confirmacao === 'string' ? body.senha_confirmacao : '';
    let cargo = null, setor = null;
    if (gestao) {
      cargo = v.oneOf('cargo', 'Cargo', CARGOS);
      setor = v.str('setor', 'Setor', { max: 100, optional: true });
      v.str('codigo', 'Código de autorização', { max: 200 });
    }
    v.done();
    if (email !== email2) v.fail('email_confirmacao', 'Os e-mails não são iguais.');
    if (senha !== senha2) v.fail('senha_confirmacao', 'As senhas não são iguais.');
    if (senha.toLowerCase() === email) v.fail('senha', 'A senha não pode ser igual ao e-mail.');
    if (!body.aceite) v.fail('aceite', 'É preciso aceitar a declaração para continuar.');
    v.done();

    if (gestao) {
      if (!cfg.managementCode) throw new HttpError(503, 'Cadastro de gestão indisponível. Fale com o administrador.');
      if (!safeEqual(body.codigo, cfg.managementCode)) {
        audit.run(null, 'cadastro_gestao_codigo_invalido', null, ctx.ip);
        throw new HttpError(403, 'Código de autorização inválido. Peça o código à direção.', { codigo: 'Código inválido.' });
      }
    }
    if (byEmail.get(email)) throw new HttpError(409, 'Este e-mail já tem cadastro. Use a tela de login.', { email: 'E-mail já cadastrado.' });

    const hash = await hashPassword(senha);
    let id;
    try {
      id = insertUser.run(nome, email, telefone, hash, gestao ? 'gestao' : 'usuario', cargo, setor).lastInsertRowid;
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, 'Este e-mail já tem cadastro. Use a tela de login.');
      throw err;
    }
    audit.run(id, gestao ? 'cadastro_gestao' : 'cadastro', null, ctx.ip);
    sessions.start(ctx.res, id, ctx);
    ctx.json(201, { usuario: publicUser(byEmail.get(email)) });
  }

  router.add('POST', '/api/auth/cadastro', limit('cadastro', 10, 3600_000), ctx => createAccount(ctx, false));
  router.add('POST', '/api/auth/cadastro-gestao', limit('cadastro-gestao', 5, 3600_000), ctx => createAccount(ctx, true));

  router.add('POST', '/api/auth/login', limit('login', 20, 15 * 60_000), async ctx => {
    const body = await readJson(ctx.req, cfg.maxJsonBytes);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
    const senha = typeof body.senha === 'string' ? body.senha.slice(0, 128) : '';
    if (!email || !senha) throw new HttpError(400, 'Informe e-mail e senha.');

    const u = byEmail.get(email);
    if (u?.bloqueado_ate && u.bloqueado_ate > nowIso()) {
      throw new HttpError(429, `Conta bloqueada por ${LOCK_MINUTES} minutos após várias tentativas erradas.`);
    }
    const ok = await verifyPassword(senha, u?.senha_hash);
    if (!u || !ok || !u.ativo) {
      if (u) {
        const until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
        db.prepare(`UPDATE usuarios SET
            tentativas_falhas = CASE WHEN tentativas_falhas + 1 >= ? THEN 0 ELSE tentativas_falhas + 1 END,
            bloqueado_ate = CASE WHEN tentativas_falhas + 1 >= ? THEN ? ELSE bloqueado_ate END
          WHERE id = ?`).run(MAX_FAILS, MAX_FAILS, until, u.id);
      }
      audit.run(u?.id ?? null, 'login_falha', null, ctx.ip);
      throw new HttpError(401, 'E-mail ou senha incorretos. Confira os dados e tente de novo.');
    }
    db.prepare('UPDATE usuarios SET tentativas_falhas = 0, bloqueado_ate = NULL WHERE id = ?').run(u.id);
    audit.run(u.id, 'login_ok', null, ctx.ip);
    sessions.start(ctx.res, u.id, ctx);
    ctx.json(200, { usuario: publicUser(u) });
  });

  router.add('POST', '/api/auth/logout', ctx => {
    sessions.end(ctx.req, ctx.res);
    ctx.json(200, { ok: true });
  });

  router.add('GET', '/api/auth/me', ctx => {
    ctx.json(200, { usuario: ctx.user ? publicUser(ctx.user) : null });
  });
}
