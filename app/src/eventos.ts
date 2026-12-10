// Leitura de eventos e participantes (SPEC 7.3).
import { supabase } from './supabase';
import type { Prontidao, Rsvp } from './status';

export interface Participante {
  user_id: string;
  rsvp: Rsvp;
  readiness: Prontidao | null;
  readiness_updated_at: string | null;
  muted: boolean;             // silenciou os avisos do grupo deste evento
  profiles: { display_name: string; avatar_url: string | null } | null;
}

export interface Evento {
  id: string;
  organizer_id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  alert_at: string;
  timeout_at: string;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  status: 'scheduled' | 'cancelled' | 'finished';
  event_participants: Participante[];
}

const CAMPOS = `id, organizer_id, title, description, starts_at, ends_at, alert_at, timeout_at,
  location_name, latitude, longitude, status,
  event_participants(user_id, rsvp, readiness, readiness_updated_at, muted, profiles(display_name, avatar_url))`;

/** Eventos de que participo, dos últimos 30 dias em diante. */
export async function listarEventos(): Promise<Evento[]> {
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await supabase.from('events').select(CAMPOS)
    .gte('ends_at', desde).order('starts_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as Evento[];
}

export async function lerEvento(id: string): Promise<Evento | null> {
  const { data, error } = await supabase.from('events').select(CAMPOS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as Evento | null;
}

export function encerrado(e: Pick<Evento, 'status' | 'ends_at'>, agora = Date.now()): boolean {
  return e.status !== 'scheduled' || new Date(e.ends_at).getTime() <= agora;
}

export function nomeDe(p: Participante): string {
  return p.profiles?.display_name ?? 'Participante';
}

/** Contagem por status entre os confirmados. */
export function resumo(e: Evento): Partial<Record<Prontidao, number>> {
  const r: Partial<Record<Prontidao, number>> = {};
  for (const p of e.event_participants) {
    if (p.rsvp !== 'confirmed' || !p.readiness) continue;
    r[p.readiness] = (r[p.readiness] ?? 0) + 1;
  }
  return r;
}
