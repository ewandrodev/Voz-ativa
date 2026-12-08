import { api } from '../api.js';
import { h, field, bindForm } from '../dom.js';
import { state, setUser, go } from '../state.js';

export function loginView() {
  const box = h('div');
  const form = h('form', {},
    field('E-mail', 'email', { type: 'email', required: true, autocomplete: 'email' }),
    field('Senha', 'senha', { type: 'password', required: true, autocomplete: 'current-password' }),
    box,
    h('button', { class: 'btn', type: 'submit' }, 'Entrar'));
  bindForm(form, box, async fd => {
    const { usuario } = await api('/auth/login', { method: 'POST', body: { email: fd.get('email'), senha: fd.get('senha') } });
    setUser(usuario);
    go(usuario.papel === 'gestao' ? 'painel' : 'nova');
  });
  return h('div', { class: 'card' }, h('h2', {}, 'Login'), form,
    h('div', { class: 'links' }, h('a', { href: '#cadastro' }, 'Cadastrar-se')));
}

export function cadastroView(gestao = false) {
  const box = h('div');
  const cargos = h('div', { class: 'checks' }, state.meta.cargos.map((c, i) =>
    h('label', {}, h('input', { type: 'radio', name: 'cargo', value: c, checked: i === 0 }), c)));

  const form = h('form', {},
    field('Nome completo', 'nome', { required: true, maxlength: 120, autocomplete: 'name' }),
    h('div', { class: 'row' },
      field(gestao ? 'E-mail institucional' : 'E-mail', 'email', { type: 'email', required: true, autocomplete: 'email' }),
      field('Confirmação de e-mail', 'email_confirmacao', { type: 'email', required: true, autocomplete: 'off' })),
    gestao && h('div', {}, h('label', {}, 'Cargo / Função'), cargos),
    gestao && field('Setor responsável', 'setor', { maxlength: 100 }),
    h('div', { class: 'row' },
      field(gestao ? 'Telefone profissional' : 'Telefone', 'telefone', { type: 'tel', required: !gestao, autocomplete: 'tel', maxlength: 20 }),
      gestao && field('Código de autorização', 'codigo', { type: 'password', required: true, autocomplete: 'off' })),
    h('div', { class: 'row' },
      field('Senha', 'senha', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }),
      field('Confirmação de senha', 'senha_confirmacao', { type: 'password', required: true, autocomplete: 'new-password' })),
    h('p', { class: 'hint' }, 'A senha precisa ter no mínimo 8 caracteres, com letras e números.'),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'aceite', required: true }),
      gestao ? 'Declaro ser funcionário(a) autorizado(a)' : 'Declaro que li e concordo com as regras de uso.'),
    box,
    h('button', { class: 'btn', type: 'submit' }, 'Concluir cadastro'));

  bindForm(form, box, async fd => {
    const body = Object.fromEntries(fd.entries());
    body.aceite = fd.get('aceite') === 'on';
    const { usuario } = await api(gestao ? '/auth/cadastro-gestao' : '/auth/cadastro', { method: 'POST', body });
    setUser(usuario);
    go(usuario.papel === 'gestao' ? 'painel' : 'nova');
  });
  return h('div', { class: 'card' }, h('h2', {}, gestao ? 'Cadastro de Gestão Escolar' : 'Cadastro de Usuário'), form);
}
