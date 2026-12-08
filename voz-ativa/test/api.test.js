import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

let server, app, base, tmp;
const CODIGO = 'codigo-de-teste-123';

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'voz-'));
  const cfg = buildConfig({ dbPath: join(tmp, 't.db'), uploadDir: join(tmp, 'up'), managementCode: CODIGO, rateLimit: false });
  app = createApp(cfg);
  server = createServer(app.listener);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); app.close(); rmSync(tmp, { recursive: true, force: true }); });

/** Cliente mínimo com cookie. */
function client() {
  let cookie = '';
  return async (method, path, body, extra = {}) => {
    const headers = { ...(cookie && { Cookie: cookie }), ...extra };
    let payload = body;
    if (body && !(body instanceof Buffer)) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + path, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
}

const novoUsuario = (n, extra = {}) => ({
  nome: `Aluno Teste ${n}`, email: `aluno${n}@escola.test`, email_confirmacao: `aluno${n}@escola.test`,
  telefone: '(98) 99999-0000', senha: 'senha1234', senha_confirmacao: 'senha1234', aceite: true, ...extra,
});
const gestor = (extra = {}) => ({
  nome: 'Diretora Teste', email: 'diretora@escola.test', email_confirmacao: 'diretora@escola.test',
  senha: 'gestao1234', senha_confirmacao: 'gestao1234', cargo: 'Diretor(a)', setor: 'Direção', codigo: CODIGO, aceite: true, ...extra,
});
const manifestacao = (extra = {}) => ({
  titulo: 'Lâmpadas queimadas', tipo: 'Reclamação', categoria: 'Infraestrutura',
  data_ocorrido: '2026-11-10', local: 'Sala 5', descricao: 'Várias lâmpadas da sala 5 estão queimadas há semanas.', anonimo: true, ...extra,
});

test('cabeçalhos de segurança presentes na página e na API', async () => {
  for (const path of ['/', '/api/meta']) {
    const r = await fetch(base + path);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  }
});

test('servidor de arquivos bloqueia path traversal e não expõe banco/servidor', async () => {
  for (const p of ['/../server/config.js', '/%2e%2e/server/config.js', '/..%2fpackage.json', '/database/schema.sql', '/server/app.js']) {
    const r = await fetch(base + p);
    assert.ok([400, 403, 404].includes(r.status), `${p} => ${r.status}`);
  }
});

test('cadastro guarda senha com hash e define cookie HttpOnly + SameSite=Strict', async () => {
  const c = client();
  const r = await fetch(base + '/api/auth/cadastro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(novoUsuario(1)) });
  assert.equal(r.status, 201);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
  const row = app.db.prepare('SELECT senha_hash FROM usuarios WHERE email = ?').get('aluno1@escola.test');
  assert.match(row.senha_hash, /^scrypt\$/); assert.ok(!row.senha_hash.includes('senha1234'));
  void c;
});

test('validações: senha fraca, e-mails diferentes e e-mail duplicado', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/auth/cadastro', novoUsuario(2, { senha: 'abc', senha_confirmacao: 'abc' }))).status, 422);
  assert.equal((await c('POST', '/api/auth/cadastro', novoUsuario(2, { senha: 'somenteletras', senha_confirmacao: 'somenteletras' }))).status, 422);
  assert.equal((await c('POST', '/api/auth/cadastro', novoUsuario(2, { email_confirmacao: 'outro@escola.test' }))).status, 422);
  assert.equal((await c('POST', '/api/auth/cadastro', novoUsuario(1))).status, 409);
});

test('cadastro de gestão exige o código do servidor', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/auth/cadastro-gestao', gestor({ codigo: 'errado' }))).status, 403);
  const ok = await c('POST', '/api/auth/cadastro-gestao', gestor());
  assert.equal(ok.status, 201); assert.equal(ok.data.usuario.papel, 'gestao');
});

test('não dá para virar gestão enviando "papel" no cadastro comum', async () => {
  const c = client();
  const r = await c('POST', '/api/auth/cadastro', novoUsuario(3, { papel: 'gestao' }));
  assert.equal(r.status, 201); assert.equal(r.data.usuario.papel, 'usuario');
});

test('login: erro genérico, bloqueio após 5 falhas e logout invalida a sessão', async () => {
  const c = client();
  await c('POST', '/api/auth/cadastro', novoUsuario(4));
  const outro = client();
  const falha = await outro('POST', '/api/auth/login', { email: 'aluno4@escola.test', senha: 'errada123' });
  const inexistente = await outro('POST', '/api/auth/login', { email: 'nao@existe.test', senha: 'errada123' });
  assert.equal(falha.status, 401); assert.equal(falha.data.erro, inexistente.data.erro);
  for (let i = 0; i < 4; i++) await outro('POST', '/api/auth/login', { email: 'aluno4@escola.test', senha: 'errada123' });
  const bloqueada = await outro('POST', '/api/auth/login', { email: 'aluno4@escola.test', senha: 'senha1234' });
  assert.equal(bloqueada.status, 429);

  const s = client();
  await s('POST', '/api/auth/login', { email: 'aluno1@escola.test', senha: 'senha1234' });
  assert.ok((await s('GET', '/api/auth/me')).data.usuario);
  const antes = (await s('GET', '/api/auth/me')).data.usuario;
  assert.ok(antes);
  await s('POST', '/api/auth/logout');
  assert.equal((await s('GET', '/api/auth/me')).data.usuario, null);
});

test('rotas protegidas: sem login 401; usuário comum não acessa painel (403)', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/manifestacoes/minhas')).status, 401);
  assert.equal((await anon('GET', '/api/painel')).status, 401);
  const u = client();
  await u('POST', '/api/auth/login', { email: 'aluno1@escola.test', senha: 'senha1234' });
  assert.equal((await u('GET', '/api/painel')).status, 403);
  assert.equal((await u('GET', '/api/manifestacoes')).status, 403);
  assert.equal((await u('PATCH', '/api/manifestacoes/OUV-2026-00001/status', { status: 'Concluída' })).status, 403);
});

test('manifestação anônima: gestão não vê o autor; protocolo é sequencial; status gera histórico', async () => {
  const u = client();
  await u('POST', '/api/auth/login', { email: 'aluno1@escola.test', senha: 'senha1234' });
  const a = await u('POST', '/api/manifestacoes', manifestacao());
  const b = await u('POST', '/api/manifestacoes', manifestacao({ titulo: 'Elogio à merenda', tipo: 'Elogio', categoria: 'Atendimento', anonimo: false }));
  assert.equal(a.status, 201);
  assert.match(a.data.protocolo, /^OUV-\d{4}-\d{5}$/);
  assert.equal(Number(b.data.protocolo.slice(-5)), Number(a.data.protocolo.slice(-5)) + 1);

  const g = client();
  await g('POST', '/api/auth/login', { email: 'diretora@escola.test', senha: 'gestao1234' });
  const lista = await g('GET', '/api/manifestacoes');
  const itemA = lista.data.itens.find(i => i.protocolo === a.data.protocolo);
  const itemB = lista.data.itens.find(i => i.protocolo === b.data.protocolo);
  assert.equal(itemA.autor, null); assert.equal(itemA.anonimo, true);
  assert.equal(itemB.autor, 'Aluno Teste 1');
  assert.ok(!JSON.stringify(lista.data).includes('aluno1@escola.test'), 'e-mail não pode vazar');

  const up = await g('PATCH', `/api/manifestacoes/${a.data.protocolo}/status`, { status: 'Em andamento' });
  assert.equal(up.status, 200);
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM historico_status').get().n >= 3, true);
  assert.equal((await g('PATCH', `/api/manifestacoes/${a.data.protocolo}/status`, { status: 'Inventado' })).status, 422);

  const minhas = await u('GET', '/api/manifestacoes/minhas');
  assert.equal(minhas.data.itens.find(i => i.protocolo === a.data.protocolo).status, 'Em andamento');

  const busca = await g('GET', '/api/manifestacoes?q=merenda');
  assert.equal(busca.data.total, 1);
  const painel = await g('GET', '/api/painel');
  assert.equal(painel.data.total, 2); assert.equal(painel.data.por_mes.length, 12);
});

test('validação de manifestação: data futura, tipo inexistente e injeção de SQL não quebram nada', async () => {
  const u = client();
  await u('POST', '/api/auth/login', { email: 'aluno1@escola.test', senha: 'senha1234' });
  assert.equal((await u('POST', '/api/manifestacoes', manifestacao({ data_ocorrido: '2999-01-01' }))).status, 422);
  assert.equal((await u('POST', '/api/manifestacoes', manifestacao({ tipo: 'Hack' }))).status, 422);
  assert.equal((await u('POST', '/api/manifestacoes', manifestacao({ titulo: "x'); DROP TABLE usuarios;--" }))).status, 201);
  assert.ok(app.db.prepare('SELECT COUNT(*) n FROM usuarios').get().n > 0);
  const g = client();
  await g('POST', '/api/auth/login', { email: 'diretora@escola.test', senha: 'gestao1234' });
  assert.equal((await g('GET', "/api/manifestacoes?q=' OR 1=1 --")).status, 200);
});

test('anexos: aceita PNG real, rejeita arquivo disfarçado, e só o dono/gestão baixa', async () => {
  const u = client();
  await u('POST', '/api/auth/login', { email: 'aluno1@escola.test', senha: 'senha1234' });
  const { data: { protocolo } } = await u('POST', '/api/manifestacoes', manifestacao());
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(32)]);
  const ok = await u('POST', `/api/manifestacoes/${protocolo}/anexo`, png, { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent('../../foto.png') });
  assert.equal(ok.status, 201);
  const fake = await u('POST', `/api/manifestacoes/${protocolo}/anexo`, Buffer.from('<script>alert(1)</script>'), { 'Content-Type': 'image/png', 'X-Filename': 'x.png' });
  assert.equal(fake.status, 415);
  const big = await u('POST', `/api/manifestacoes/${protocolo}/anexo`, Buffer.alloc(5 * 1024 * 1024 + 10), { 'Content-Type': 'image/png' });
  assert.equal(big.status, 413);

  const id = app.db.prepare('SELECT id, nome_original, arquivo FROM anexos ORDER BY id DESC LIMIT 1').get();
  assert.equal(id.nome_original, 'foto.png'); assert.ok(!id.arquivo.includes('foto'));
  const dl = await u('GET', `/api/anexos/${id.id}`);
  assert.equal(dl.status, 200); assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
  assert.match(dl.headers.get('content-disposition'), /^attachment/);

  const intruso = client();
  await intruso('POST', '/api/auth/cadastro', novoUsuario(9));
  assert.equal((await intruso('GET', `/api/anexos/${id.id}`)).status, 404);
  const g = client();
  await g('POST', '/api/auth/login', { email: 'diretora@escola.test', senha: 'gestao1234' });
  assert.equal((await g('GET', `/api/anexos/${id.id}`)).status, 200);
});

test('CSRF: origem diferente é rejeitada; JSON é obrigatório', async () => {
  const h = { 'Content-Type': 'application/json' };
  const body = JSON.stringify({ email: 'a@b.co', senha: 'x' });
  assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { ...h, Origin: 'https://site-malvado.example' }, body })).status, 403);
  assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { ...h, 'Sec-Fetch-Site': 'cross-site' }, body })).status, 403);
  assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body })).status, 415);
});

test('limite de requisições responde 429', async () => {
  const cfg = buildConfig({ dbPath: join(tmp, 'rl.db'), uploadDir: join(tmp, 'up2'), managementCode: CODIGO, rateLimit: true });
  const a2 = createApp(cfg); const s2 = createServer(a2.listener);
  await new Promise(r => s2.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s2.address().port}/api/auth/login`;
  const codes = [];
  for (let i = 0; i < 22; i++) {
    codes.push((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x@y.co', senha: 'abc12345' }) })).status);
  }
  assert.ok(codes.includes(429)); assert.equal(codes[0], 401);
  s2.close(); a2.close();
});
