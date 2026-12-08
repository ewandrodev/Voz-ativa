import { api } from '../api.js';
import { h, msg, fmtDate } from '../dom.js';
import { state } from '../state.js';
import { donut, bars } from '../charts.js';
import { pill } from './manifestacoes.js';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const RESUMO = 140;

export async function painelView() {
  let busca = '', pagina = 1, timer;
  const kpis = h('div'), graficos = h('div'), lista = h('div');
  const campo = h('input', { type: 'search', placeholder: 'Pesquisar por protocolo, título, tipo...', 'aria-label': 'Pesquisar', maxlength: 100 });

  async function carregarResumo() {
    const p = await api('/painel');
    kpis.replaceChildren(h('div', { class: 'kpis' },
      h('div', { class: 'kpi k1' }, 'Total', h('b', {}, p.total)),
      h('div', { class: 'kpi k2' }, 'Pendentes', h('b', {}, p.pendentes)),
      h('div', { class: 'kpi k3' }, 'Resolvidos', h('b', {}, p.resolvidos))));
    graficos.replaceChildren(h('div', { class: 'charts' },
      h('div', { class: 'card' }, h('h3', {}, 'Por categoria'), donut(p.por_categoria)),
      h('div', { class: 'card' }, h('h3', {}, `Por mês (${p.ano})`), bars(p.por_mes, MESES))));
  }

  async function carregarLista() {
    const r = await api(`/manifestacoes?q=${encodeURIComponent(busca)}&pagina=${pagina}`);
    const paginas = Math.max(1, Math.ceil(r.total / r.por_pagina));
    if (!r.itens.length) { lista.replaceChildren(h('div', { class: 'empty' }, 'Nenhuma manifestação encontrada.')); return; }

    const linha = i => {
      const resumo = i.descricao.length > RESUMO
        ? h('details', {}, h('summary', {}, i.descricao.slice(0, RESUMO) + '…'), h('p', {}, i.descricao))
        : h('span', { class: 'hint' }, i.descricao);
      const sel = h('select', { 'aria-label': `Alterar status de ${i.protocolo}` },
        state.meta.status.map(s => h('option', { selected: s === i.status }, s)));
      sel.addEventListener('change', async () => {
        sel.disabled = true;
        try { await api(`/manifestacoes/${i.protocolo}/status`, { method: 'PATCH', body: { status: sel.value } }); await Promise.all([carregarResumo(), carregarLista()]); }
        catch (e) { lista.prepend(msg('err', e.message)); sel.value = i.status; sel.disabled = false; }
      });
      return h('tr', {},
        h('td', {}, i.protocolo),
        h('td', {}, h('b', {}, i.titulo), h('br'), resumo, i.local && h('div', { class: 'hint' }, `Local: ${i.local} · ${fmtDate(i.data_ocorrido)}`),
          i.anexos.map(a => h('div', {}, h('a', { href: `/api/anexos/${a.id}` }, `📎 ${a.nome}`)))),
        h('td', {}, i.tipo), h('td', {}, i.categoria),
        h('td', {}, i.anonimo ? 'Anônimo' : i.autor),
        h('td', {}, pill(i.status), h('br'), sel));
    };
    const ant = h('button', { class: 'btn sm ghost', type: 'button', disabled: pagina <= 1, onclick: () => { pagina--; carregarLista(); } }, 'Anterior');
    const prox = h('button', { class: 'btn sm ghost', type: 'button', disabled: pagina >= paginas, onclick: () => { pagina++; carregarLista(); } }, 'Próxima');
    lista.replaceChildren(
      h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Protocolo', 'Assunto', 'Tipo', 'Categoria', 'Autor', 'Status'].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, r.itens.map(linha)))),
      h('div', { class: 'pager' }, h('span', { class: 'hint' }, `${r.total} resultado(s) · página ${pagina} de ${paginas}`), ant, prox));
  }

  campo.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { busca = campo.value.trim(); pagina = 1; carregarLista().catch(() => {}); }, 300);
  });

  await Promise.all([carregarResumo(), carregarLista()]);
  return h('div', {}, h('h2', { class: 'page-h' }, 'Painel de controle'), kpis, graficos,
    h('div', { class: 'card' }, h('h3', {}, 'Lista de manifestações'), campo, lista));
}
