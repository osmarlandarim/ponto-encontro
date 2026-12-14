// Fim do evento (SPEC P11, migration 021), sem nada do celular, para testar
// com `npm test`. O evento encerra quando todos finalizam, quando alguém
// encerra ou no prazo máximo (ends_at). Encerrar não finaliza ninguém: quem
// não marcou fica "Sem confirmação".
import type { Prontidao, Rsvp, Situacao } from './status';

/** Depois de encerrado, ainda dá para marcar o próprio fim por 24 h. */
export const CORRIGIR_ATE = 24 * 3_600_000;

interface Pessoa {
  rsvp: Rsvp;
  readiness: Prontidao | null;
  stopped_at?: string | null;
}
interface Fim {
  status: 'scheduled' | 'cancelled' | 'finished';
  ends_at: string;
  finished_at?: string | null;
}

/** Ainda na rua (ou saindo): segura o encerramento do evento. */
export function naRua(p: Pessoa): boolean {
  return p.rsvp === 'confirmed' && !p.stopped_at
    && (p.readiness === 'preparing' || p.readiness === 'on_the_way' || p.readiness === 'arrived');
}

export function encerrado(e: Fim, agora = Date.now()): boolean {
  return e.status !== 'scheduled' || Date.parse(e.ends_at) <= agora;
}

/** Quando encerrou (ou vai encerrar, no máximo). */
export const encerrouEm = (e: Fim): number => Date.parse(e.finished_at ?? e.ends_at);

/** Encerrado há pouco e a pessoa ainda não disse como terminou. */
export function podeConfirmarFim(e: Fim, p: Pessoa, agora = Date.now()): boolean {
  return e.status !== 'cancelled' && encerrado(e, agora) && naRua(p) && agora < encerrouEm(e) + CORRIGIR_ATE;
}

/** O que mostrar de cada pessoa: o status dela, "Parou no caminho" ou "Sem confirmação". */
export function situacaoDe(p: Pessoa, fechado: boolean): Situacao | null {
  if (p.stopped_at) return 'stopped';
  return fechado && naRua(p) ? 'unconfirmed' : p.readiness;
}

/** "3 finalizaram · 1 parou no caminho · 1 sem confirmação" */
export function resumoDoFim(r: Partial<Record<Situacao, number>>): string {
  const partes: string[] = [];
  if (r.finished) partes.push(r.finished === 1 ? '1 finalizou' : `${r.finished} finalizaram`);
  if (r.stopped) partes.push(r.stopped === 1 ? '1 parou no caminho' : `${r.stopped} pararam no caminho`);
  if (r.unconfirmed) partes.push(`${r.unconfirmed} sem confirmação`);
  return partes.join(' · ');
}

/** Nova duração ao adiar 1 h: a partir da previsão ou, se ela já passou, de agora. */
export function duracaoEstendida(inicio: number, duracao: number, agora: number): number {
  return Math.min(1440, Math.max(duracao, Math.ceil((agora - inicio) / 60_000)) + 60);
}
