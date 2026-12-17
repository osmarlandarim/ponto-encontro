// Previsão do tempo do evento (SPEC P21, parte 1), pela Edge Function forecast.
// Fica 30 min na memória: abrir e fechar o painel não busca de novo.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Previsao } from './previsaoRegras';

const VALIDADE_MS = 30 * 60_000;
const guardadas = new Map<string, { chave: string; quando: number; previsao: Previsao }>();

interface EventoComPino {
  id: string;
  starts_at: string;
  duration_minutes: number;
  latitude: number | null;
  longitude: number | null;
}

/** Muda quando o evento muda de lugar ou de horário: a previsão guardada deixa de valer. */
const chaveDe = (e: EventoComPino) => [e.starts_at, e.duration_minutes, e.latitude, e.longitude].join('|');

/** A previsão já guardada, se ainda vale (para mostrar sem esperar). */
export function previsaoGuardada(e: EventoComPino): Previsao | null {
  const g = guardadas.get(e.id);
  return g && g.chave === chaveDe(e) && Date.now() - g.quando < VALIDADE_MS ? g.previsao : null;
}

export async function lerPrevisao(e: EventoComPino): Promise<Previsao> {
  const guardada = previsaoGuardada(e);
  if (guardada) return guardada;
  const { data, error } = await supabase.functions.invoke('forecast', { body: { event_id: e.id } });
  if (error) {
    // O erro da função vem no corpo: { erro: 'ERR_...' }
    const corpo = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
    throw new Error(corpo?.erro ?? error.message);
  }
  const previsao = data as Previsao;
  guardadas.set(e.id, { chave: chaveDe(e), quando: Date.now(), previsao });
  return previsao;
}
