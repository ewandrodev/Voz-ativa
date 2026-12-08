import { api } from '../api.js';
import { h, field, bindForm, msg, fmtDate, today } from '../dom.js';
import { state } from '../state.js';
import { donut, bars } from '../charts.js';

const PILL = { 'Em análise': 's-an', 'Em andamento': 's-and', 'Concluída': 's-ok' };
export const pill = s => h('span', { class: `pill ${PILL[s] || 's-an'}` }, s);

export function novaView() {
  const box = h('div');
  const hoje = today();
  const tipo = field('Tipo', 'tipo', {}, 'select'), cat = field('Categoria', 'categoria', {}, 'select');
  state.meta.tipos.forEach(t => tipo.control.append(h('option', {}, t)));
  state.meta.categorias.forEach(c => cat.control.append(h('option', {}, c)));
  const arquivo = h('input', { id: 'f-arquivo', name: 'arquivo', type: 'file', accept: 'image/jpeg,image/png,image/webp,application/pdf' });

  const form = h('form', {},
    field('Título do relato', 'titulo', { required: true, minlength: 3, maxlength: 100 }),
    h('div', { class: 'row' }, tipo, cat),
    h('div', { class: 'row' },
      field('Data do ocorrido', 'data_ocorrido', { type: 'date', max: hoje, value: hoje, required: true }),
      field('Local', 'local', { maxlength: 100, placeholder: 'Ex.: pátio, sala 5' })),
    field('Descrição', 'descricao', { required: true, minlength: 10, maxlength: 5000 }, 'textarea'),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'anonimo', checked: true }),
      'Envio anônimo (a gestão não verá meu nome)'),
    h('label', { for: 'f-arquivo' }, 'Anexo (JPG, PNG, WEBP ou PDF, até 5 MB)'),
    arquivo,
    h('p', { class: 'hint' }, 'Atenção: fotos podem trazer dados do aparelho (como local). Se quiser ficar anônimo, prefira capturas de tela.'),
    box,
    h('button', { class: 'btn', type: 'submit' }, 'Enviar manifestação'));

  bindForm(form, box, async fd => {
    const file = arquivo.files[0];
    if (file && file.size > 5 * 1024 * 1024) { const e = new Error('O anexo passa de 5 MB. Escolha um arquivo menor.'); throw e; }
    const body = Object.fromEntries(fd.entries());
    delete body.arquivo;
    body.anonimo = fd.get('anonimo') === 'on';
    const { protocolo } = await api('/manifestacoes', { method: 'POST', body });

    let aviso = null;
    if (file) {
      try {
        await api(`/manifestacoes/${protocolo}/anexo`, {
          method: 'POST', raw: file,
          headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
        });
      } catch (e) { aviso = `O anexo não foi enviado: ${e.message}`; }
    }
    form.reset();
    form.querySelector('[name=data_ocorrido]').value = today();
    form.querySelector('[name=anonimo]').checked = true;
    box.replaceChildren(
      msg('ok', ['Manifestação enviada. Seu protocolo é ', h('b', {}, protocolo), '. Guarde-o para acompanhar.']),
      aviso && msg('err', aviso));
  });
  return h('div', { class: 'card' }, h('h2', {}, 'Registrar manifestação'), form);
}

export async function acompanhamentoView() {
  const [{ itens }, est] = await Promise.all([api('/manifestacoes/minhas'), api('/estatisticas')]);
  const tabela = itens.length
    ? h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Protocolo', 'Título', 'Data', 'Status'].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, itens.map(i => h('tr', {}, h('td', {}, i.protocolo), h('td', {}, i.titulo), h('td', {}, fmtDate(i.data_ocorrido)), h('td', {}, pill(i.status)))))))
    : h('div', { class: 'empty' }, 'Você ainda não enviou nenhuma manifestação. ', h('a', { href: '#nova' }, 'Registrar a primeira'));

  return h('div', {},
    h('div', { class: 'card' }, h('h2', { class: 'page-h' }, 'Minhas manifestações'), tabela),
    h('h3', {}, 'Estatísticas públicas'),
    h('div', { class: 'charts' },
      h('div', { class: 'card' }, h('h3', {}, 'Distribuição por categoria'), donut(est.por_categoria)),
      h('div', { class: 'card' }, h('h3', {}, 'Taxa de resolução'), bars(est.por_status.map(s => s.total), est.por_status.map(s => s.nome)))));
}
