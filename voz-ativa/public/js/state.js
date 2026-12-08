import { api } from './api.js';

export const state = { user: null, meta: { categorias: [], tipos: [], status: [], cargos: [] } };
export const isGestao = () => state.user?.papel === 'gestao';

export async function boot() {
  const [me, meta] = await Promise.all([api('/auth/me'), api('/meta')]);
  state.user = me.usuario;
  state.meta = meta;
}
export const setUser = u => { state.user = u; };
export const go = hash => { location.hash = hash; };
