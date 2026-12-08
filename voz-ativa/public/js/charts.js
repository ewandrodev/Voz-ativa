import { h } from './dom.js';

const CORES = ['#2a7fd4', '#9b6fd1', '#17a35a', '#f5a623', '#e5484d', '#0085c6', '#7ab8e8'];

/** items: [{nome,total}] */
export function donut(items) {
  const total = items.reduce((s, i) => s + i.total, 0);
  if (!total) return h('div', { class: 'empty' }, 'Sem dados ainda.');
  let acc = 0;
  const stops = items.map((it, i) => {
    const from = acc / total * 100; acc += it.total;
    return `${CORES[i % CORES.length]} ${from}% ${acc / total * 100}%`;
  }).join(',');
  const ring = h('div', { class: 'donut', role: 'img', 'aria-label': 'Distribuição por categoria' });
  ring.style.background = `conic-gradient(${stops})`; // CSSOM: permitido pela CSP
  const legend = h('div', { class: 'leg' }, items.map((it, i) => {
    const dot = h('i'); dot.style.background = CORES[i % CORES.length];
    return h('div', {}, dot, `${it.nome} (${it.total})`);
  }));
  return h('div', { class: 'donutbox' }, ring, legend);
}

export function bars(values, labels) {
  const max = Math.max(1, ...values);
  const cols = values.map((v, i) => {
    const col = h('div', { role: 'img', 'aria-label': `${labels[i]}: ${v}` }, h('span', {}, v));
    col.style.height = `${v / max * 100}%`;
    return col;
  });
  return h('div', {}, h('div', { class: 'bars' }, cols), h('div', { class: 'blab' }, labels.map(l => h('span', {}, l))));
}
