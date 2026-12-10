// Cliente mínimo da API de push do Expo.
// https://docs.expo.dev/push-notifications/sending-notifications/

import type { MensagemExpo } from "./mensagens.ts";

const URL_ENVIO = "https://exp.host/--/api/v2/push/send";
const URL_RECIBOS = "https://exp.host/--/api/v2/push/getReceipts";
export const LIMITE_ENVIO = 100;    // mensagens por requisição
export const LIMITE_RECIBOS = 1000; // ids por requisição

export type Fetch = typeof fetch;

export interface Ticket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface Recibo {
  status: "ok" | "error";
  message?: string;
  details?: { error?: string };
}

function cabecalhos(accessToken?: string): HeadersInit {
  const h: Record<string, string> = {
    "Accept": "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
  };
  // Obrigatório só com "Enhanced Security for Push Notifications" ligado no Expo.
  if (accessToken) h["Authorization"] = `Bearer ${accessToken}`;
  return h;
}

export function emLotes<T>(itens: T[], tamanho: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

/**
 * Envia até LIMITE_ENVIO mensagens. Devolve um ticket por mensagem, na mesma
 * ordem. Erro de rede ou HTTP lança exceção (o lote inteiro volta para a fila).
 */
export async function enviar(
  mensagens: MensagemExpo[],
  opcoes: { accessToken?: string; fetch?: Fetch } = {},
): Promise<Ticket[]> {
  if (mensagens.length === 0) return [];
  if (mensagens.length > LIMITE_ENVIO) throw new Error("mais de 100 mensagens num lote");
  const f = opcoes.fetch ?? fetch;
  const resp = await f(URL_ENVIO, {
    method: "POST",
    headers: cabecalhos(opcoes.accessToken),
    body: JSON.stringify(mensagens),
  });
  const texto = await resp.text();
  if (!resp.ok) throw new Error(`Expo HTTP ${resp.status}: ${texto.slice(0, 500)}`);
  const json = JSON.parse(texto) as { data?: Ticket[]; errors?: unknown };
  if (!Array.isArray(json.data) || json.data.length !== mensagens.length) {
    throw new Error(`Expo: resposta inesperada: ${texto.slice(0, 500)}`);
  }
  return json.data;
}

/** Recibos dos tickets. Ids ainda sem recibo não aparecem no resultado. */
export async function buscarRecibos(
  ids: string[],
  opcoes: { accessToken?: string; fetch?: Fetch } = {},
): Promise<Record<string, Recibo>> {
  if (ids.length === 0) return {};
  if (ids.length > LIMITE_RECIBOS) throw new Error("mais de 1000 ids num lote");
  const f = opcoes.fetch ?? fetch;
  const resp = await f(URL_RECIBOS, {
    method: "POST",
    headers: cabecalhos(opcoes.accessToken),
    body: JSON.stringify({ ids }),
  });
  const texto = await resp.text();
  if (!resp.ok) throw new Error(`Expo HTTP ${resp.status}: ${texto.slice(0, 500)}`);
  const json = JSON.parse(texto) as { data?: Record<string, Recibo> };
  return json.data ?? {};
}
