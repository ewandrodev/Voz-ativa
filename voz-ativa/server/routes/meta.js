export const CARGOS = ['Diretor(a)', 'Coordenador(a)', 'Secretário(a)', 'Outro'];

export function metaRoutes(router, { db }) {
  const names = sql => db.prepare(sql).all().map(r => r.nome);
  router.add('GET', '/api/meta', ctx => {
    ctx.json(200, {
      categorias: names('SELECT nome FROM categorias WHERE ativo = 1 ORDER BY id'),
      tipos: names('SELECT nome FROM tipos_manifestacao WHERE ativo = 1 ORDER BY id'),
      status: names('SELECT nome FROM status_manifestacao ORDER BY ordem'),
      cargos: CARGOS,
    });
  });
}
