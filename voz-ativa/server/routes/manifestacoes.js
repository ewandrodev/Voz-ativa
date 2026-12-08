import { randomUUID } from 'node:crypto';
import { writeFile, readFile, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError, readJson, readBody, requireAuth, requireRole } from '../http.js';
import { validator } from '../validate.js';
import { transaction, todayBR } from '../db.js';

const PROTOCOLO = /^OUV-\d{4}-\d{5}$/;

// Confere o conteúdo real do arquivo (não confiamos no tipo informado pelo navegador).
const ASSINATURAS = [
  { mime: 'image/jpeg', ext: '.jpg', test: b => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF },
  { mime: 'image/png', ext: '.png', test: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) },
  { mime: 'image/webp', ext: '.webp', test: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'application/pdf', ext: '.pdf', test: b => b.subarray(0, 5).toString('latin1') === '%PDF-' },
];

const likeEscape = s => s.replace(/[\\%_]/g, c => '\\' + c);
const safeName = raw => {
  let n = '';
  try { n = decodeURIComponent(String(raw || '')); } catch { /* ignora */ }
  n = n.split(/[\\/]/).pop().replace(/[\u0000-\u001F\u007F"<>|:*?]/g, '').trim().slice(0, 120);
  return n || 'anexo';
};

export function manifestacaoRoutes(router, { db, cfg, limit }) {
  const q = {
    tipo: db.prepare('SELECT id FROM tipos_manifestacao WHERE nome = ? AND ativo = 1'),
    categoria: db.prepare('SELECT id FROM categorias WHERE nome = ? AND ativo = 1'),
    status: db.prepare('SELECT id FROM status_manifestacao WHERE nome = ?'),
    inicial: db.prepare('SELECT id FROM status_manifestacao ORDER BY ordem LIMIT 1'),
    seq: db.prepare(`INSERT INTO protocolo_seq (ano, ultimo) VALUES (?, 1)
                     ON CONFLICT(ano) DO UPDATE SET ultimo = ultimo + 1 RETURNING ultimo`),
    insert: db.prepare(`INSERT INTO manifestacoes
      (protocolo, usuario_id, titulo, tipo_id, categoria_id, status_id, data_ocorrido, local, descricao, anonimo)
      VALUES (?,?,?,?,?,?,?,?,?,?)`),
    hist: db.prepare(`INSERT INTO historico_status (manifestacao_id, status_anterior_id, status_novo_id, alterado_por)
                      VALUES (?,?,?,?)`),
    byProt: db.prepare('SELECT id, usuario_id, status_id FROM manifestacoes WHERE protocolo = ?'),
    audit: db.prepare('INSERT INTO auditoria (usuario_id, acao, detalhe, ip) VALUES (?,?,?,?)'),
    anexoCount: db.prepare('SELECT COUNT(*) AS n FROM anexos WHERE manifestacao_id = ?'),
    anexoInsert: db.prepare(`INSERT INTO anexos (manifestacao_id, nome_original, arquivo, mime, tamanho)
                             VALUES (?,?,?,?,?)`),
    anexoGet: db.prepare(`SELECT a.*, m.usuario_id FROM anexos a
                          JOIN manifestacoes m ON m.id = a.manifestacao_id WHERE a.id = ?`),
  };

  // ---- Criar manifestação (somente usuários comuns, como no sistema original) ----
  router.add('POST', '/api/manifestacoes', requireRole('usuario'), limit('nova', 30, 3600_000), async ctx => {
    const body = await readJson(ctx.req, cfg.maxJsonBytes);
    const v = validator(body);
    const titulo = v.str('titulo', 'Título', { min: 3, max: 100 });
    const tipo = v.str('tipo', 'Tipo', { max: 60 });
    const categoria = v.str('categoria', 'Categoria', { max: 60 });
    const data = v.date('data_ocorrido', 'Data do ocorrido');
    const local = v.str('local', 'Local', { max: 100, optional: true });
    const descricao = v.str('descricao', 'Descrição', { min: 10, max: 5000, multiline: true });
    const anonimo = v.bool('anonimo', true);
    v.done();

    const tipoId = q.tipo.get(tipo)?.id;
    const catId = q.categoria.get(categoria)?.id;
    if (!tipoId) v.fail('tipo', 'Tipo inválido.');
    if (!catId) v.fail('categoria', 'Categoria inválida.');
    v.done();

    const protocolo = transaction(db, () => {
      const ano = Number(todayBR().slice(0, 4));
      const { ultimo } = q.seq.get(ano);
      const prot = `OUV-${ano}-${String(ultimo).padStart(5, '0')}`;
      const inicial = q.inicial.get().id;
      const { lastInsertRowid: id } = q.insert.run(prot, ctx.user.id, titulo, tipoId, catId, inicial, data, local, descricao, anonimo ? 1 : 0);
      q.hist.run(id, null, inicial, ctx.user.id);
      return prot;
    });
    q.audit.run(ctx.user.id, 'manifestacao_criada', protocolo, ctx.ip);
    ctx.json(201, { protocolo });
  });

  // ---- Minhas manifestações ----
  router.add('GET', '/api/manifestacoes/minhas', requireAuth, ctx => {
    const itens = db.prepare(`SELECT protocolo, titulo, tipo, categoria, status, data_ocorrido, criado_em
                              FROM vw_manifestacoes WHERE usuario_id = ? ORDER BY id DESC LIMIT 200`).all(ctx.user.id);
    ctx.json(200, { itens });
  });

  // ---- Lista da gestão (busca + paginação). Autor só aparece se NÃO for anônima. ----
  router.add('GET', '/api/manifestacoes', requireRole('gestao'), ctx => {
    const busca = String(ctx.query.q || '').trim().slice(0, 100);
    const porPagina = Math.min(Math.max(parseInt(ctx.query.por_pagina, 10) || 15, 1), 100);
    const pagina = Math.max(parseInt(ctx.query.pagina, 10) || 1, 1);
    const like = `%${likeEscape(busca)}%`;
    const where = busca
      ? `WHERE (protocolo LIKE ?1 ESCAPE '\\' OR titulo LIKE ?1 ESCAPE '\\' OR categoria LIKE ?1 ESCAPE '\\' OR tipo LIKE ?1 ESCAPE '\\')`
      : '';
    const args = busca ? [like] : [];
    const total = db.prepare(`SELECT COUNT(*) AS n FROM vw_manifestacoes ${where}`).get(...args).n;
    const rows = db.prepare(`SELECT id, protocolo, titulo, tipo, categoria, status, data_ocorrido, local, descricao,
                                    anonimo, autor_visivel, criado_em
                             FROM vw_manifestacoes ${where} ORDER BY id DESC LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`).all(...args);

    const anexos = {};
    if (rows.length) {
      const ids = rows.map(r => r.id);
      db.prepare(`SELECT id, manifestacao_id, nome_original FROM anexos
                  WHERE manifestacao_id IN (${ids.map(() => '?').join(',')})`).all(...ids)
        .forEach(a => (anexos[a.manifestacao_id] ??= []).push({ id: a.id, nome: a.nome_original }));
    }
    ctx.json(200, {
      total, pagina, por_pagina: porPagina,
      itens: rows.map(({ id, autor_visivel, anonimo, ...r }) => ({
        ...r, anonimo: Boolean(anonimo), autor: autor_visivel, anexos: anexos[id] ?? [],
      })),
    });
  });

  // ---- Alterar status (gestão) com histórico ----
  router.add('PATCH', '/api/manifestacoes/:protocolo/status', requireRole('gestao'), async ctx => {
    if (!PROTOCOLO.test(ctx.params.protocolo)) throw new HttpError(400, 'Protocolo inválido.');
    const body = await readJson(ctx.req, cfg.maxJsonBytes);
    const novo = typeof body.status === 'string' ? q.status.get(body.status) : null;
    if (!novo) throw new HttpError(422, 'Status inválido.');
    const m = q.byProt.get(ctx.params.protocolo);
    if (!m) throw new HttpError(404, 'Manifestação não encontrada.');
    if (m.status_id !== novo.id) {
      transaction(db, () => {
        db.prepare("UPDATE manifestacoes SET status_id = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(novo.id, m.id);
        q.hist.run(m.id, m.status_id, novo.id, ctx.user.id);
      });
      q.audit.run(ctx.user.id, 'status_alterado', `${ctx.params.protocolo} -> ${body.status}`, ctx.ip);
    }
    ctx.json(200, { protocolo: ctx.params.protocolo, status: body.status });
  });

  // ---- Upload de anexo (apenas o dono da manifestação) ----
  router.add('POST', '/api/manifestacoes/:protocolo/anexo', requireRole('usuario'), limit('anexo', 30, 3600_000), async ctx => {
    if (!PROTOCOLO.test(ctx.params.protocolo)) throw new HttpError(400, 'Protocolo inválido.');
    const m = q.byProt.get(ctx.params.protocolo);
    if (!m || m.usuario_id !== ctx.user.id) throw new HttpError(404, 'Manifestação não encontrada.');
    if (q.anexoCount.get(m.id).n >= cfg.maxAttachmentsPerItem) {
      throw new HttpError(422, `Limite de ${cfg.maxAttachmentsPerItem} anexos por manifestação.`);
    }
    const buf = await readBody(ctx.req, cfg.maxUploadBytes);
    if (!buf.length) throw new HttpError(422, 'Arquivo vazio.');
    const tipo = ASSINATURAS.find(a => a.test(buf));
    if (!tipo) throw new HttpError(415, 'Formato não aceito. Envie JPG, PNG, WEBP ou PDF.');

    await mkdir(cfg.uploadDir, { recursive: true });
    const arquivo = randomUUID() + tipo.ext;
    await writeFile(join(cfg.uploadDir, arquivo), buf, { flag: 'wx', mode: 0o640 });
    try {
      q.anexoInsert.run(m.id, safeName(ctx.req.headers['x-filename']), arquivo, tipo.mime, buf.length);
    } catch (err) {
      await unlink(join(cfg.uploadDir, arquivo)).catch(() => {});
      throw err;
    }
    ctx.json(201, { ok: true });
  });

  // ---- Baixar anexo: dono ou gestão ----
  router.add('GET', '/api/anexos/:id', requireAuth, async ctx => {
    const a = /^\d+$/.test(ctx.params.id) ? q.anexoGet.get(Number(ctx.params.id)) : null;
    if (!a || (ctx.user.papel !== 'gestao' && a.usuario_id !== ctx.user.id)) throw new HttpError(404, 'Anexo não encontrado.');
    let data;
    try { data = await readFile(join(cfg.uploadDir, a.arquivo)); }
    catch { throw new HttpError(404, 'Arquivo não encontrado.'); }
    ctx.res.writeHead(200, {
      'Content-Type': a.mime,
      'Content-Length': data.length,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nome_original)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    ctx.res.end(data);
  });
}
