// Monta o DOM sem innerHTML: todo texto entra via textContent, o que elimina XSS por construção.
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'selected', 'disabled'].includes(k)) el[k] = v;
    else if (k === 'style') throw new Error('Use classes CSS ou CSSOM em vez de style="" (bloqueado pela CSP).');
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const msg = (kind, text) => h('div', { class: `msg ${kind}`, role: kind === 'err' ? 'alert' : 'status' }, text);
export const fmtDate = iso => iso.slice(0, 10).split('-').reverse().join('/');
export const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/** Campo rotulado. `err` é preenchido com a mensagem do servidor, se houver. */
export function field(label, name, attrs = {}, tag = 'input') {
  const id = 'f-' + name;
  const control = h(tag, { id, name, ...attrs });
  const err = h('div', { class: 'field-err', id: id + '-err', hidden: true });
  return Object.assign(h('div', {}, h('label', { for: id }, label), control, err), { control, err });
}

export function showFieldErrors(form, campos = {}) {
  form.querySelectorAll('.field-err').forEach(e => { e.hidden = true; e.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
  for (const [name, text] of Object.entries(campos)) {
    const input = form.querySelector(`[name="${name}"]`);
    const err = form.querySelector(`#f-${name}-err`);
    if (input && err) { err.textContent = text; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', err.id); }
  }
}

/** Liga um formulário: bloqueia duplo envio, limpa/mostra erros e mensagens. */
export function bindForm(form, box, run) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; box.replaceChildren(); showFieldErrors(form);
    try { await run(new FormData(form)); }
    catch (err) {
      showFieldErrors(form, err.campos);
      box.replaceChildren(msg('err', err.message || 'Algo deu errado. Tente de novo.'));
    } finally { btn.disabled = false; }
  });
}
