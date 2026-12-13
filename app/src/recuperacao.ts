// "Esqueci a senha": o link do e-mail loga a pessoa e a leva a /nova-senha.
// Só por esse caminho a tela dispensa a senha atual: quem pega um celular
// desbloqueado não troca a senha de outra pessoa.
let ativa = false;
export const marcarRecuperacao = (v: boolean) => { ativa = v; };
export const emRecuperacao = () => ativa;
