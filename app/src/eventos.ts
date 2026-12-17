// Leitura de eventos e participantes (SPEC 7.3).
import { comFila } from './filaRegras';
import { encerrado, situacaoDe } from './fimRegras';
import { itensDoEvento } from './fila';
import { guardarEvento, guardarLista, lerGuardados } from './guardados';
import { supabase } from './supabase';
import type { Prontidao, Rsvp, Situacao } from './status';

export { encerrado };

export interface Participante {
  user_id: string;
  rsvp: Rsvp;
  readiness: Prontidao | null;
  readiness_updated_at: string | null;
  readiness_source?: 'user' | 'timeout' | 'system' | 'geofence';   // geofence: chegada/fim automáticos (P19)
  stopped_at?: string | null;      // "Parei no caminho" (021)
  stop_note?: string | null;
  confirmed_by?: string | null;    // quem encerrou o evento disse que a pessoa chegou bem
  muted: boolean;
  distance_km: number | null;  // "Finalizei" com km             // silenciou os avisos do grupo deste evento
  profiles: { display_name: string; avatar_url: string | null } | null;
}

export interface Evento {
  id: string;
  organizer_id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;                 // prazo máximo (início + duração + 6 h): encerra sozinho
  finished_at?: string | null;
  finished_by?: string | null;     // nulo: encerrou sozinho
  group_departed_at?: string | null;   // o grupo saiu do ponto (022)
  group_departed_by?: string | null;   // líder que saiu ou tocou em "Grupo saiu"; nulo: pela regra da metade
  alert_at: string;
  timeout_at: string;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  status: 'scheduled' | 'cancelled' | 'finished';
  invite_code: string;
  alert_lead_minutes: number;
  response_timeout_minutes: number;
  duration_minutes: number;
  end_mode: 'auto' | 'manual';
  event_participants: Participante[];
}

const CAMPOS = `id, organizer_id, title, description, starts_at, ends_at, finished_at, finished_by,
  group_departed_at, group_departed_by, alert_at, timeout_at,
  location_name, latitude, longitude, status, invite_code, alert_lead_minutes, response_timeout_minutes,
  duration_minutes, end_mode,
  event_participants(user_id, rsvp, readiness, readiness_updated_at, readiness_source,
    stopped_at, stop_note, confirmed_by, muted, distance_km, profiles(display_name, avatar_url))`;

/** Eventos de que participo, dos últimos 30 dias em diante, menos os que tirei da lista. */
export async function listarEventos(eu: string): Promise<Evento[]> {
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await supabase.from('events').select(`${CAMPOS}, meu:event_participants!inner(hidden)`)
    .eq('meu.user_id', eu).eq('meu.hidden', false)
    .gte('ends_at', desde).order('starts_at', { ascending: true });
  if (error) throw error;
  const eventos = (data ?? []) as unknown as Evento[];
  guardarLista(eu, eventos);
  return eventos.map((e) => comMeuStatus(e, eu));
}

/** Os eventos perto, guardados no celular: abre na hora e sem internet. */
export async function eventosGuardados(eu: string): Promise<Evento[]> {
  return (await lerGuardados(eu)).map((e) => comMeuStatus(e, eu));
}

/** Mostra o meu status que ainda está na fila para enviar (fila.ts). */
export function comMeuStatus(e: Evento, eu: string): Evento {
  const itens = itensDoEvento(e.id);
  if (itens.length === 0) return e;
  return { ...e, event_participants: e.event_participants.map((p) => (p.user_id === eu ? comFila(p, itens) : p)) };
}

export async function lerEvento(id: string, eu?: string): Promise<Evento | null> {
  const { data, error } = await supabase.from('events').select(CAMPOS).eq('id', id).maybeSingle();
  if (error) throw error;
  const evento = data as unknown as Evento | null;
  if (!evento || !eu) return evento;
  guardarEvento(eu, evento);
  return comMeuStatus(evento, eu);
}

/** Prazo de resposta para cada antecedência do alerta (P14): mais tempo para responder num alerta longo. */
export function prazoPara(antecedenciaMin: number): number {
  if (antecedenciaMin <= 60) return Math.min(15, antecedenciaMin);
  if (antecedenciaMin <= 120) return 30;
  return 45;
}

export function nomeDe(p: Participante): string {
  return p.profiles?.display_name ?? 'Participante';
}

/** Contagem por situação entre os confirmados. */
export function resumo(e: Evento, agora = Date.now()): Partial<Record<Situacao, number>> {
  const r: Partial<Record<Situacao, number>> = {};
  const fechado = encerrado(e, agora);
  for (const p of e.event_participants) {
    const s = p.rsvp === 'confirmed' ? situacaoDe(p, fechado) : null;
    if (s) r[s] = (r[s] ?? 0) + 1;
  }
  return r;
}
