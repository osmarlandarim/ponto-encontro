// Regras das cercas (SPEC P19), sem nada do celular, para testar com `npm test`.
// A ligação com o Android e com o servidor fica em chegadaAutomatica.ts.
export const RAIO = {
  e: 200,   // ponto de encontro: um shopping ou parque passa fácil de 150 m
  s: 200,   // de onde a pessoa saiu
  p: 500,   // onde marcou "Me preparando": maior, para não errar com o GPS ou uma ida à esquina
} as const;
export const FORA_MINIMO = 30 * 60_000;

export type Tipo = keyof typeof RAIO;
export interface Ponto { lat: number; lng: number }
export interface Cerca extends Ponto {
  dentro: boolean;
  saiuEm?: number;
  criadaEm: number;
  /** Saída tirada do "Me preparando", e não do toque em "A caminho". */
  dePreparo?: boolean;
}
export interface EstadoEvento {
  titulo: string;
  inicio: number;
  fim: number;
  e?: Cerca;
  s?: Cerca;
  p?: Cerca;
  perguntou?: boolean;
  /** A pessoa disse "Ainda não saí": não tenta de novo neste evento. */
  semSaidaAuto?: boolean;
}
export type Acao = 'saiu' | 'chegou' | 'finalizou' | null;

/**
 * Regra de cruzamento, a mesma para o aviso do Android e para a posição lida
 * ao abrir o app. Só conta a saída de quem estava dentro: o Android avisa o
 * estado atual ao registrar a cerca, e isso não pode virar "saiu".
 */
export function cruzar(ev: EstadoEvento, tipo: Tipo, dentro: boolean, agora: number): Acao {
  const c = ev[tipo];
  if (!c) return null;
  if (!dentro) {
    if (!c.dentro) return null;
    c.dentro = false;
    c.saiuEm = agora;
    if (tipo !== 'p') return null;
    virarSaida(ev);
    return 'saiu';
  }
  if (c.dentro) return null;
  c.dentro = true;
  const voltou = c.saiuEm !== undefined && agora - c.saiuEm >= FORA_MINIMO && agora >= ev.inicio;
  c.saiuEm = undefined;
  if (voltou && tipo !== 'p') return 'finalizou';
  return tipo === 'e' ? 'chegou' : null;
}

/** Onde a pessoa se preparou passa a ser de onde ela saiu (para o fim automático). */
export function virarSaida(ev: EstadoEvento): void {
  if (ev.p && !ev.s) ev.s = { ...ev.p, dePreparo: true };
  delete ev.p;
}

/** "A caminho" na mão: vale o lugar do toque. Sem GPS, vale o do preparo. */
export function marcarSaida(ev: EstadoEvento, pos: Ponto | null, agora: number): void {
  if (!pos) return virarSaida(ev);
  if (!ev.s || ev.s.dePreparo) ev.s = { ...pos, dentro: true, criadaEm: agora };
  delete ev.p;
}

/**
 * "Me preparando" na mão. Se o app já tinha marcado a saída sozinho, é uma
 * correção: desfaz e não tenta mais. Perto do encontro não há o que vigiar.
 */
export function marcarPreparo(ev: EstadoEvento, pos: Ponto | null, pertoDoEncontro: boolean, agora: number): void {
  if (ev.s?.dePreparo) ev.semSaidaAuto = true;
  delete ev.s;
  delete ev.p;
  if (pos && !ev.semSaidaAuto && !pertoDoEncontro) ev.p = { ...pos, dentro: true, criadaEm: agora };
}
