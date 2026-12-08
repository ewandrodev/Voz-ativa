import { requireAuth, requireRole } from '../http.js';
import { todayBR } from '../db.js';

export function estatisticasRoutes(router, { db }) {
  const porCategoria = () => db.prepare(`
    SELECT c.nome, COUNT(m.id) AS total FROM categorias c
    LEFT JOIN manifestacoes m ON m.categoria_id = c.id
    WHERE c.ativo = 1 GROUP BY c.id ORDER BY c.id`).all();
  const porStatus = () => db.prepare(`
    SELECT s.nome, COUNT(m.id) AS total FROM status_manifestacao s
    LEFT JOIN manifestacoes m ON m.status_id = s.id GROUP BY s.id ORDER BY s.ordem`).all();

  // Estatísticas agregadas (sem dados pessoais) para qualquer usuário logado.
  router.add('GET', '/api/estatisticas', requireAuth, ctx => {
    ctx.json(200, { por_categoria: porCategoria(), por_status: porStatus() });
  });

  // Painel da gestão.
  router.add('GET', '/api/painel', requireRole('gestao'), ctx => {
    const ano = /^\d{4}$/.test(ctx.query.ano) ? ctx.query.ano : todayBR().slice(0, 4);
    const status = porStatus();
    const total = status.reduce((s, r) => s + r.total, 0);
    const resolvidos = status.find(r => r.nome === 'Concluída')?.total ?? 0;
    const meses = Array(12).fill(0);
    db.prepare(`SELECT CAST(strftime('%m', data_ocorrido) AS INTEGER) AS mes, COUNT(*) AS n
                FROM manifestacoes WHERE strftime('%Y', data_ocorrido) = ? GROUP BY mes`)
      .all(ano).forEach(r => { meses[r.mes - 1] = r.n; });
    ctx.json(200, { ano: Number(ano), total, pendentes: total - resolvidos, resolvidos,
      por_categoria: porCategoria(), por_status: status, por_mes: meses });
  });
}
