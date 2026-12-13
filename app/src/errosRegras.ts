// O que sai do celular num relato de erro (Sentry), sem nada do celular, para
// testar com `npm test`. Aqui só se tira: nome, e-mail, lugar e códigos não
// ajudam a corrigir um erro.

/** Tira de um texto e-mails, coordenadas, ids, tokens e a parte variável dos links. */
export function limpar(texto: string): string {
  return texto
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s/?#"')]+)[^\s"')]*/gi, '$1/…')
    .replace(/[^\s@"'()<>,;:=]+@[^\s@"'()<>,;]+\.[a-z]{2,}/gi, '<e-mail>')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '<token>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/-?\d{1,3}\.\d{3,}/g, '<número>');
}

export interface Passo { category?: string; message?: string; data?: Record<string, unknown> }

/**
 * Dos passos antes do erro, só ficam as chamadas ao nosso servidor, com o
 * caminho e o resultado. Links abertos, mapas, toques e console ficam fora:
 * podem trazer lugar, código de convite ou de login.
 */
export function limparPasso<T extends Passo>(p: T, servidor: string): T | null {
  const url = p.data?.url;
  if ((p.category !== 'fetch' && p.category !== 'xhr') || typeof url !== 'string') return null;
  // "/rest/...": já passou por aqui ao ser anotado, e passa de novo no envio
  if (!url.startsWith(`${servidor}/`) && !/^\/(rest|auth|storage|functions)\//.test(url)) return null;
  const caminho = (url.startsWith('/') ? url : url.slice(servidor.length)).split(/[?#]/)[0]
    .replace(/^(\/storage\/v1\/object\/(?:public\/)?[^/]+).*/, '$1/…')
    .replace(/^(\/functions\/v1\/[^/]+).*/, '$1');
  return {
    ...p, message: undefined,
    data: { method: p.data?.method, url: limpar(caminho), status_code: p.data?.status_code },
  };
}
