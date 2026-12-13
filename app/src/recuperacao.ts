// "Esqueci a senha": o link do e-mail loga a pessoa e a leva a /nova-senha.
// A tela só abre por esse caminho: quem pega um celular desbloqueado não
// troca a senha de outra pessoa por um link qualquer.
let ativa = false;
export const marcarRecuperacao = (v: boolean) => { ativa = v; };
export const emRecuperacao = () => ativa;
