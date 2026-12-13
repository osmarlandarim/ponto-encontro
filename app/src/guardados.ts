// Cópia dos próximos eventos no celular, para abrir o painel sem internet
// (SPEC 13). Fica no SecureStore, só desta conta, e some ao sair.
import { armazenamentoSeguro } from './armazenamento';
import type { Evento } from './eventos';

const CHAVE = 'eventos_guardados';
const ATE = 48 * 3_600_000;   // começa em até 48 h
const MAXIMO = 3;

let gravado = '';
let vez: Promise<unknown> = Promise.resolve();

async function ler(eu: string): Promise<Evento[]> {
  try {
    const d = JSON.parse((await armazenamentoSeguro.getItem(CHAVE)) ?? 'null') as { eu: string; eventos: Evento[] } | null;
    return d?.eu === eu ? d.eventos : [];
  } catch {
    return [];
  }
}

async function gravar(eu: string, eventos: Evento[]): Promise<void> {
  const agora = Date.now();
  const perto = eventos
    .filter((e) => e.status === 'scheduled' && Date.parse(e.ends_at) > agora && Date.parse(e.starts_at) < agora + ATE)
    .slice(0, MAXIMO);
  const texto = JSON.stringify({ eu, eventos: perto });
  if (texto === gravado) return;
  await armazenamentoSeguro.setItem(CHAVE, texto);
  gravado = texto;
}

const emOrdem = (fn: () => Promise<void>) => {
  vez = vez.then(fn).catch(() => undefined);   // é só uma cópia: falhar não importa
};

export const lerGuardados = ler;

export function guardarLista(eu: string, eventos: Evento[]): void {
  emOrdem(() => gravar(eu, eventos));
}

export function guardarEvento(eu: string, evento: Evento): void {
  emOrdem(async () => {
    const outros = (await ler(eu)).filter((e) => e.id !== evento.id);
    await gravar(eu, [...outros, evento].sort((a, b) => a.starts_at.localeCompare(b.starts_at)));
  });
}

export function limparGuardados(): void {
  emOrdem(async () => { gravado = ''; await armazenamentoSeguro.removeItem(CHAVE); });
}
