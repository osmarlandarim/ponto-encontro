// Chegada e fim automáticos pela localização (SPEC P19, migration 015).
//
// Tudo fica no celular: o Android vigia até 2 cercas por evento e só falamos
// com o servidor quando uma é cruzada (set_readiness com p_auto).
//   - "e": ponto de encontro (só se o evento tiver pino), raio 150 m;
//   - "s": lugar de saída, gravado ao marcar "A caminho", raio 200 m.
// Entrar numa cerca de que a pessoa SAIU há pelo menos 30 min, depois do
// início, finaliza. Entrar no encontro, fora isso, marca "No ponto".
// Ao abrir o app, a mesma regra roda com a posição atual (cobre o app morto).
//
// Precisa ser carregado cedo (index.ts): a tarefa é definida no escopo do módulo.
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabase';
import { armazenamentoSeguro } from './armazenamento';
import { distancia, posicaoAtual, type Coordenadas } from './localizacao';

export const TAREFA_CERCAS = 'ponto-cercas';
const CHAVE_LIGADO = 'chegada_auto';
const CHAVE_ESTADO = 'cercas';
const CANAL = 'readiness';
const RAIO = { e: 150, s: 200 } as const;
const FORA_MINIMO = 30 * 60_000;
const ANTES_DO_INICIO = 24 * 3_600_000;   // cercas ligadas a partir de 24 h antes

type Tipo = keyof typeof RAIO;
interface Cerca extends Coordenadas { dentro: boolean; saiuEm?: number; criadaEm: number }
interface EstadoEvento {
  titulo: string;
  inicio: number;
  fim: number;
  e?: Cerca;
  s?: Cerca;
  perguntou?: boolean;
}
type Estado = Record<string, EstadoEvento>;

// ------------------------------------------------------------ ligado/desligado
export async function chegadaAutoLigada(): Promise<boolean> {
  return (await SecureStore.getItemAsync(CHAVE_LIGADO)) === '1';
}

export type ResultadoLigar = 'ok' | 'sem_segundo_plano' | 'negado';

/**
 * Liga pedindo as permissões em duas etapas (com o app aberto e depois "o
 * tempo todo"). Sem a segunda, liga assim mesmo: só a conferência ao abrir
 * o app funciona.
 */
export async function ligarChegadaAuto(): Promise<ResultadoLigar> {
  const primeiro = await Location.requestForegroundPermissionsAsync();
  if (primeiro.status !== 'granted') return 'negado';
  await SecureStore.setItemAsync(CHAVE_LIGADO, '1');
  const fundo = await Location.requestBackgroundPermissionsAsync().catch(() => null);
  return fundo?.status === 'granted' ? 'ok' : 'sem_segundo_plano';
}

export async function desligarChegadaAuto(): Promise<void> {
  await SecureStore.deleteItemAsync(CHAVE_LIGADO);
  await armazenamentoSeguro.removeItem(CHAVE_ESTADO);
  await pararCercas();
}

export async function temPermissaoSegundoPlano(): Promise<boolean> {
  const p = await Location.getBackgroundPermissionsAsync().catch(() => null);
  return p?.status === 'granted';
}

// ------------------------------------------------------------------- estado
async function lerEstado(): Promise<Estado> {
  try {
    return JSON.parse((await armazenamentoSeguro.getItem(CHAVE_ESTADO)) ?? '{}') as Estado;
  } catch {
    return {};
  }
}

async function gravarEstado(e: Estado): Promise<void> {
  if (Object.keys(e).length === 0) await armazenamentoSeguro.removeItem(CHAVE_ESTADO);
  else await armazenamentoSeguro.setItem(CHAVE_ESTADO, JSON.stringify(e));
}

type Acao = 'chegou' | 'finalizou' | null;

/**
 * Regra de cruzamento, a mesma para o aviso do Android e para a posição lida
 * ao abrir o app. Só conta a saída de quem estava dentro: o Android avisa o
 * estado atual ao registrar a cerca, e isso não pode virar "saiu".
 */
function cruzar(ev: EstadoEvento, tipo: Tipo, dentro: boolean, agora: number): Acao {
  const c = ev[tipo];
  if (!c) return null;
  if (!dentro) {
    if (c.dentro) { c.dentro = false; c.saiuEm = agora; }
    return null;
  }
  if (c.dentro) return null;
  c.dentro = true;
  const voltou = c.saiuEm !== undefined && agora - c.saiuEm >= FORA_MINIMO && agora >= ev.inicio;
  c.saiuEm = undefined;
  if (voltou) return 'finalizou';
  return tipo === 'e' ? 'chegou' : null;
}

// ------------------------------------------------------------- servidor
async function aplicar(eventoId: string, ev: EstadoEvento, acao: Exclude<Acao, null>): Promise<boolean> {
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return false;
  const { data, error } = await supabase.rpc('set_readiness', {
    p_event: eventoId, p_status: acao === 'chegou' ? 'arrived' : 'finished', p_auto: true,
  });
  if (error || data !== true) return false;
  await Notifications.scheduleNotificationAsync({
    content: acao === 'chegou'
      ? { title: 'Você chegou', body: `${ev.titulo}: marcamos você no ponto.`, data: { kind: 'auto_status', event_id: eventoId } }
      : { title: `Finalizou ${ev.titulo}?`, body: 'Marcamos "Finalizei" porque você voltou. Toque para informar o km ou corrigir.', data: { kind: 'auto_status', event_id: eventoId } },
    trigger: Platform.OS === 'android' ? { channelId: CANAL } : null,
  }).catch(() => undefined);
  return true;
}

async function tratar(estado: Estado, eventoId: string, tipo: Tipo, dentro: boolean): Promise<void> {
  const ev = estado[eventoId];
  if (!ev) return;
  const agora = Date.now();
  if (agora > ev.fim) return;
  const acao = cruzar(ev, tipo, dentro, agora);
  if (!acao) return;
  const ok = await aplicar(eventoId, ev, acao).catch(() => false);
  if (ok && acao === 'finalizou') delete estado[eventoId];
}

// ------------------------------------------------------------- tarefa
TaskManager.defineTask(TAREFA_CERCAS, async ({ data, error }) => {
  if (error || !data) return;
  const { eventType, region } = data as { eventType: Location.GeofencingEventType; region: Location.LocationRegion };
  const [eventoId, tipo] = (region.identifier ?? '').split('|');
  if (!eventoId || (tipo !== 'e' && tipo !== 's')) return;
  const estado = await lerEstado();
  await tratar(estado, eventoId, tipo, eventType === Location.GeofencingEventType.Enter);
  await gravarEstado(estado);
  if (!estado[eventoId]) await registrarCercas(estado);
});

async function pararCercas(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(TAREFA_CERCAS).catch(() => false)) {
    await Location.stopGeofencingAsync(TAREFA_CERCAS).catch(() => undefined);
  }
}

async function registrarCercas(estado: Estado): Promise<void> {
  const regioes: Location.LocationRegion[] = [];
  for (const [id, ev] of Object.entries(estado)) {
    for (const tipo of ['e', 's'] as const) {
      const c = ev[tipo];
      if (c) regioes.push({ identifier: `${id}|${tipo}`, latitude: c.lat, longitude: c.lng, radius: RAIO[tipo] });
    }
  }
  if (regioes.length === 0 || !(await temPermissaoSegundoPlano())) return pararCercas();
  await Location.startGeofencingAsync(TAREFA_CERCAS, regioes).catch(() => undefined);
}

// ------------------------------------------------------------- sincronizar
interface MeuEvento {
  readiness: string | null;
  events: { id: string; title: string; starts_at: string; ends_at: string; latitude: number | null; longitude: number | null };
}

async function meusEventos(eu: string): Promise<MeuEvento[]> {
  const agora = Date.now();
  const { data } = await supabase.from('event_participants')
    .select('readiness, events!inner(id, title, starts_at, ends_at, latitude, longitude)')
    .eq('user_id', eu).eq('rsvp', 'confirmed')
    .eq('events.status', 'scheduled')
    .gt('events.ends_at', new Date(agora).toISOString())
    .lt('events.starts_at', new Date(agora + ANTES_DO_INICIO).toISOString());
  return (data ?? []) as unknown as MeuEvento[];
}

/**
 * Acerta as cercas com os eventos de agora: entra quem tem pino (ou já
 * registrou a saída), sai quem encerrou, finalizou ou desistiu.
 */
export async function sincronizarCercas(eu: string): Promise<MeuEvento[]> {
  if (!(await chegadaAutoLigada())) return [];
  const eventos = await meusEventos(eu);
  const antes = await lerEstado();
  const agora = Date.now();
  const estado: Estado = {};
  for (const { readiness, events: e } of eventos) {
    if (readiness === 'finished' || readiness === 'cannot_go') continue;
    const ev: EstadoEvento = { ...antes[e.id], titulo: e.title, inicio: Date.parse(e.starts_at), fim: Date.parse(e.ends_at) };
    if (e.latitude != null && e.longitude != null) {
      const mudou = !ev.e || ev.e.lat !== e.latitude || ev.e.lng !== e.longitude;
      if (mudou) ev.e = { lat: e.latitude, lng: e.longitude, dentro: false, criadaEm: agora };
    } else delete ev.e;
    if (ev.e || ev.s) estado[e.id] = ev;
  }
  await gravarEstado(estado);
  await registrarCercas(estado);
  return eventos;
}

/** "A caminho": grava onde a pessoa está como lugar de saída. */
export async function registrarSaida(eventoId: string, eu: string): Promise<void> {
  if (!(await chegadaAutoLigada())) return;
  const pos = await posicaoAtual(false);
  if (!pos) return;
  await sincronizarCercas(eu);
  const estado = await lerEstado();
  let ev = estado[eventoId];
  if (!ev) {
    const { data } = await supabase.from('events').select('title, starts_at, ends_at').eq('id', eventoId).maybeSingle();
    if (!data) return;
    ev = { titulo: data.title, inicio: Date.parse(data.starts_at), fim: Date.parse(data.ends_at) };
    estado[eventoId] = ev;
  }
  if (ev.s) return;   // já tinha a saída: vale a primeira
  ev.s = { ...pos, dentro: true, criadaEm: Date.now() };
  await gravarEstado(estado);
  await registrarCercas(estado);
}

// ------------------------------------------------------------- ao abrir o app
export interface Pergunta { eventoId: string; titulo: string }

/**
 * Conferência ao abrir o app (P19): lê a posição uma vez e aplica as mesmas
 * regras. Quando a pessoa está no lugar de saída mas a saída não foi vista
 * (app morto), devolve uma pergunta em vez de finalizar.
 */
export async function conferirAoAbrir(eu: string): Promise<Pergunta[]> {
  if (!(await chegadaAutoLigada())) return [];
  const eventos = await sincronizarCercas(eu);
  const estado = await lerEstado();
  const agora = Date.now();
  const ativos = Object.entries(estado).filter(([, ev]) => agora >= ev.inicio - 3 * 3_600_000 && agora < ev.fim);
  if (ativos.length === 0) return [];
  const pos = await posicaoAtual(false);
  if (!pos) return [];

  const perguntas: Pergunta[] = [];
  for (const [id, ev] of ativos) {
    for (const tipo of ['e', 's'] as const) {
      const c = ev[tipo];
      if (c) await tratar(estado, id, tipo, distancia(pos, c) <= RAIO[tipo]);
    }
    const atual = estado[id];
    if (!atual?.s || atual.perguntou) continue;
    const status = eventos.find((x) => x.events.id === id)?.readiness;
    const naSaida = atual.s.dentro && atual.s.saiuEm === undefined;
    const pedalou = status === 'arrived'
      || (status === 'on_the_way' && agora - atual.s.criadaEm >= 2 * FORA_MINIMO);
    if (naSaida && pedalou && agora >= atual.inicio + FORA_MINIMO) {
      atual.perguntou = true;
      perguntas.push({ eventoId: id, titulo: atual.titulo });
    }
  }
  await gravarEstado(estado);
  await registrarCercas(estado);
  return perguntas;
}
