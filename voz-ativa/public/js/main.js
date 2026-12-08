import { api } from './api.js';
import { h, msg } from './dom.js';
import { state, boot, setUser, isGestao, go } from './state.js';
import { loginView, cadastroView } from './views/auth.js';
import { novaView, acompanhamentoView } from './views/manifestacoes.js';
import { painelView } from './views/painel.js';

const $ = s => document.querySelector(s);
const VIEWS = {
  login: loginView,
  cadastro: () => cadastroView(false),
  gestao: () => cadastroView(true),
  nova: novaView,
  acompanhamento: acompanhamentoView,
  painel: painelView,
};
const PUBLICAS = ['login', 'cadastro', 'gestao'];

/** Decide para onde o usuário pode ir. O servidor é quem realmente protege os dados. */
function resolverRota() {
  let r = location.hash.slice(1) || 'login';
  if (!VIEWS[r]) r = 'login';
  const u = state.user;
  if (!u) return PUBLICAS.includes(r) ? r : 'login';
  if (PUBLICAS.includes(r)) return isGestao() ? 'painel' : 'nova';
  if (isGestao()) return r === 'painel' ? r : 'painel';
  return r === 'painel' ? 'nova' : r;
}

function renderNav(rota) {
  const link = (hash, texto) => h('a', { href: `#${hash}`, class: rota === hash ? 'on' : null, 'aria-current': rota === hash ? 'page' : null }, texto);
  const u = state.user;
  const itens = u
    ? [...(isGestao() ? [link('painel', 'Painel de controle')] : [link('nova', 'Nova manifestação'), link('acompanhamento', 'Acompanhamento')]),
       h('span', { class: 'sp' }),
       h('span', { class: 'hint' }, u.nome.split(' ')[0]),
       h('button', { class: 'lnk', type: 'button', onclick: sair }, 'Sair')]
    : [link('login', 'Entrar'), link('cadastro', 'Cadastro'), link('gestao', 'Sou da gestão')];
  $('#nav').replaceChildren(...itens);
}

async function sair() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* sai mesmo assim */ }
  setUser(null);
  if (location.hash === '#login') route(); else go('login');
}

let ticket = 0;
async function route() {
  const meu = ++ticket;
  const rota = resolverRota();
  if (location.hash.slice(1) !== rota) history.replaceState(null, '', '#' + rota);
  renderNav(rota);
  const app = $('#app');
  try {
    const view = await VIEWS[rota]();
    if (meu !== ticket) return; // chegou resposta de uma tela antiga
    app.replaceChildren(view);
  } catch (err) {
    if (meu !== ticket) return;
    if (err.status === 401) { setUser(null); return route(); } // sessão expirou
    app.replaceChildren(h('div', { class: 'card' }, msg('err', err.message)));
  }
}

addEventListener('hashchange', route);
boot().then(route).catch(err => {
  $('#app').replaceChildren(h('div', { class: 'card' }, msg('err', err.message || 'Não foi possível iniciar o sistema.')));
});
