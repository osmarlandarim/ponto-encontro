// Saída, chegada e fim automáticos pela localização (SPEC P19, migrations 015 e 018).
//
// Tudo fica no celular: o Android vigia as cercas e só falamos com o servidor
// quando uma é cruzada (set_readiness com p_auto). Por evento:
//   - "p": onde marcou "Me preparando". Sair dela marca "A caminho";
//   - "e": ponto de encontro (só se tiver pino). Entrar marca "No ponto";
//   - "s": de onde saiu ("A caminho" na mão, ou a "p" depois de cruzada).
//   - "g": 1 km em volta do ponto, depois de "No ponto" (022). Sair dela avisa
//     o servidor (mark_left_point), que decide se o grupo saiu. Uma vez por
//     evento, e nunca depois que o grupo saiu.
// Voltar a uma cerca de que SAIU há pelo menos 30 min, depois do início,
// finaliza. Raios e regras em cercasRegras.ts. Ao abrir o app, a mesma regra
// roda com a posição atual (cobre o app morto).
// Com o evento encerrado, a volta ainda finaliza por 24 h (021).
//
// Precisa ser carregado cedo (index.ts): a tarefa é definida no escopo do módulo.
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { enviarPendentes, enviarStatus, itensDoEvento } from './fila';
import { recusaDefinitiva } from './filaRegras';
import { CORRIGIR_ATE, encerrado, encerrouEm, naRua } from './fimRegras';
import { lerGuardados } from './guardados';
import { supabase } from './supabase';
import { armazenamentoSeguro } from './armazenamento';
import {
  cruzar, FORA_MINIMO, marcarPreparo, marcarSaida, RAIO, vigiarSaidaDoPonto, virarSaida,
  type Acao, type EstadoEvento, type Ponto, type Tipo,
} from './cercasRegras';
import { distancia, posicaoAtual } from './localizacao';
import type { Prontidao } from './status';

export const TAREFA_CERCAS = 'ponto-cercas';
const CHAVE_LIGADO = 'chegada_auto';
const CHAVE_ESTADO = 'cercas';
const CANAL = 'readiness';
export const CATEGORIA_SAIDA = 'auto_saida';      // botão "Ainda não saí" (notificacoes.ts)
export const ACAO_NAO_SAI = 'undo_departure';
const ANTES_DO_INICIO = 24 * 3_600_000;   // cercas ligadas a partir de 24 h antes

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

// Quem lê, muda e grava o estado passa por aqui, um por vez: a cerca, o toque
// e a conferência ao abrir o app podem acontecer juntos.
let vez: Promise<unknown> = Promise.resolve();
function emOrdem<T>(fn: () => Promise<T>): Promise<T> {
  const p = vez.then(fn);
  vez = p.catch(() => undefined);
  return p;
}

// ------------------------------------------------------------- servidor
const STATUS = { saiu: 'on_the_way', chegou: 'arrived', finalizou: 'finished' } as const;
const avisoSaida = (eventoId: string) => `saida-${eventoId}`;
const tirarAvisoSaida = (eventoId: string) => Notifications.dismissNotificationAsync(avisoSaida(eventoId)).catch(() => undefined);

async function aplicar(eventoId: string, ev: EstadoEvento, acao: Exclude<Acao, null | 'saiuDoPonto'>): Promise<boolean> {
  const r = await enviarStatus(eventoId, STATUS[acao], { auto: true });
  if (r.estado === 'recusado' || (r.estado === 'enviado' && !r.mudou)) return false;
  const depois = r.estado === 'guardado' ? ' Sem internet agora: o grupo vê quando a conexão voltar.' : '';
  if (acao !== 'saiu') await tirarAvisoSaida(eventoId);
  const texto = {
    saiu: { title: 'Marcamos que você está a caminho', body: `${ev.titulo}: você se afastou de onde estava se preparando. Se ainda não saiu, toque em "Ainda não saí".${depois}` },
    chegou: { title: 'Você chegou', body: `${ev.titulo}: marcamos você no ponto.${depois}` },
    finalizou: { title: `Finalizou ${ev.titulo}?`, body: `Marcamos "Finalizei" porque você voltou. Toque para informar o km ou corrigir.${depois}` },
  }[acao];
  await Notifications.scheduleNotificationAsync({
    identifier: acao === 'saiu' ? avisoSaida(eventoId) : undefined,
    content: {
      ...texto,
      data: { kind: 'auto_status', event_id: eventoId },
      categoryIdentifier: acao === 'saiu' ? CATEGORIA_SAIDA : undefined,
    },
    trigger: Platform.OS === 'android' ? { channelId: CANAL } : null,
  }).catch(() => undefined);
  return true;
}

async function tratar(estado: Estado, eventoId: string, tipo: Tipo, dentro: boolean): Promise<void> {
  const ev = estado[eventoId];
  if (!ev) return;
  const agora = Date.now();
  if (agora > ev.fim + CORRIGIR_ATE) return;
  const acao = cruzar(ev, tipo, dentro, agora);
  if (!acao || (agora > ev.fim && acao !== 'finalizou')) return;
  // Fica marcada como pendente no estado; vai em enviarSaidasDoPonto, depois da fila
  if (acao === 'saiuDoPonto') return;
  const ok = await aplicar(eventoId, ev, acao).catch(() => false);
  if (ok && acao === 'finalizou') delete estado[eventoId];
  if (ok && acao === 'chegou') vigiarSaidaDoPonto(ev, true, agora);
}

/**
 * Manda ao servidor as saídas do ponto guardadas no celular (022). Espera o
 * "No ponto" da fila chegar antes: o servidor só aceita a saída de quem está
 * no ponto. Sem rede, fica para a próxima (ao abrir o app, num status, numa cerca).
 */
export async function enviarSaidasDoPonto(): Promise<void> {
  const pendentes = Object.entries(await lerEstado())
    .filter(([id, ev]) => ev.saidaDoPonto === 'pendente' && itensDoEvento(id).length === 0)
    .map(([id]) => id);
  if (pendentes.length === 0) return;
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return;
  for (const id of pendentes) {
    const corte = new AbortController();
    const relogio = setTimeout(() => corte.abort(), 15_000);
    const r = await supabase.rpc('mark_left_point', { p_event: id }).abortSignal(corte.signal)
      .then((x) => x, () => null);
    clearTimeout(relogio);
    // Sem rede (ou resposta que não é do banco): tenta de novo depois
    if (!r || (r.error && !recusaDefinitiva(r.status, r.error.message)) || (!r.error && typeof r.data !== 'boolean')) continue;
    // Aceita ou recusada de vez (grupo já saiu, evento encerrado): não manda mais
    await emOrdem(async () => {
      const estado = await lerEstado();
      if (estado[id]?.saidaDoPonto !== 'pendente') return;
      estado[id].saidaDoPonto = 'feita';
      await gravarEstado(estado);
    });
  }
}

// ------------------------------------------------------------- tarefa
TaskManager.defineTask(TAREFA_CERCAS, async ({ data, error }) => {
  if (error || !data) return;
  const { eventType, region } = data as { eventType: Location.GeofencingEventType; region: Location.LocationRegion };
  const [eventoId, tipo] = (region.identifier ?? '').split('|');
  if (!eventoId || !(tipo in RAIO)) return;
  await emOrdem(async () => {
    const estado = await lerEstado();
    const antes = cercasDe(estado);
    await tratar(estado, eventoId, tipo as Tipo, eventType === Location.GeofencingEventType.Enter);
    await gravarEstado(estado);
    // finalizou, a "p" virou "s", chegou (nasce a "g") ou saiu do ponto (some a "g")
    if (cercasDe(estado) !== antes) await registrarCercas(estado);
  });
  await enviarPendentes();
  await enviarSaidasDoPonto().catch(() => undefined);
});

const TIPOS = Object.keys(RAIO) as Tipo[];

const cercasDe = (estado: Estado) =>
  Object.entries(estado).map(([id, ev]) => id + TIPOS.filter((t) => ev[t]).join('')).join();

async function pararCercas(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(TAREFA_CERCAS).catch(() => false)) {
    await Location.stopGeofencingAsync(TAREFA_CERCAS).catch(() => undefined);
  }
}

async function registrarCercas(estado: Estado): Promise<void> {
  const regioes: Location.LocationRegion[] = [];
  for (const [id, ev] of Object.entries(estado)) {
    for (const tipo of TIPOS) {
      const c = ev[tipo];
      if (c) regioes.push({ identifier: `${id}|${tipo}`, latitude: c.lat, longitude: c.lng, radius: RAIO[tipo] });
    }
  }
  if (regioes.length === 0 || !(await temPermissaoSegundoPlano())) return pararCercas();
  await Location.startGeofencingAsync(TAREFA_CERCAS, regioes).catch(() => undefined);
}

// ------------------------------------------------------------- sincronizar
interface MeuEvento {
  readiness: Prontidao | null;
  stopped_at: string | null;
  left_point_at: string | null;   // 022: o servidor já recebeu minha saída do ponto
  events: {
    id: string; title: string; status: 'scheduled' | 'finished'; starts_at: string; ends_at: string; finished_at: string | null;
    latitude: number | null; longitude: number | null;
    group_departed_at: string | null;   // 022: o grupo já saiu do ponto
  };
}

/** null: não deu para ler (sem rede). */
async function meusEventos(eu: string): Promise<MeuEvento[] | null> {
  const agora = Date.now();
  const { data, error } = await supabase.from('event_participants')
    .select('readiness, stopped_at, left_point_at, events!inner(id, title, status, starts_at, ends_at, finished_at, latitude, longitude, group_departed_at)')
    .eq('user_id', eu).eq('rsvp', 'confirmed')
    .in('events.status', ['scheduled', 'finished'])
    .gt('events.ends_at', new Date(agora - CORRIGIR_ATE).toISOString())
    .lt('events.starts_at', new Date(agora + ANTES_DO_INICIO).toISOString());
  return error ? null : (data ?? []) as unknown as MeuEvento[];
}

/**
 * Acerta as cercas com os eventos de agora: entra quem tem pino (ou já
 * registrou a saída ou o preparo), sai quem finalizou, parou ou desistiu. Do
 * evento encerrado há pouco fica só quem ainda não confirmou a volta.
 */
export async function sincronizarCercas(eu: string): Promise<MeuEvento[]> {
  if (!(await chegadaAutoLigada())) return [];
  const eventos = await meusEventos(eu);
  if (!eventos) return [];   // sem rede: mantém as cercas como estão
  await emOrdem(async () => {
    const antes = await lerEstado();
    const agora = Date.now();
    const estado: Estado = {};
    for (const { readiness, stopped_at, left_point_at, events: e } of eventos) {
      if (readiness !== 'on_the_way') await tirarAvisoSaida(e.id);
      if (readiness === 'finished' || readiness === 'cannot_go' || stopped_at) continue;
      if (encerrado(e, agora) && (!antes[e.id] || !naRua({ rsvp: 'confirmed', readiness }) || agora > encerrouEm(e) + CORRIGIR_ATE)) continue;
      const ev: EstadoEvento = { ...antes[e.id], titulo: e.title, inicio: Date.parse(e.starts_at), fim: encerrouEm(e) };
      if (e.latitude != null && e.longitude != null) {
        const mudou = !ev.e || ev.e.lat !== e.latitude || ev.e.lng !== e.longitude;
        if (mudou) ev.e = { lat: e.latitude, lng: e.longitude, dentro: false, criadaEm: agora };
      } else delete ev.e;
      // Já marcou "A caminho" ou "No ponto" sem a cerca avisar: ainda serve de saída
      if (readiness === 'on_the_way' || readiness === 'arrived') virarSaida(ev);
      // Saída do grupo (022): vigia quem está no ponto até sair ou o grupo sair
      if (left_point_at || e.group_departed_at) ev.saidaDoPonto = 'feita';
      vigiarSaidaDoPonto(ev, readiness === 'arrived' && !encerrado(e, agora), agora);
      // Preparando sem "p" também fica: conferirAoAbrir tenta de novo
      if (ev.e || ev.s || ev.p || ev.semSaidaAuto || readiness === 'preparing') estado[e.id] = ev;
    }
    await gravarEstado(estado);
    await registrarCercas(estado);
  });
  await enviarSaidasDoPonto().catch(() => undefined);   // tem rede: a leitura deu certo
  return eventos;
}

/**
 * Muda as cercas de um evento, criando o registro dele se ainda não existir.
 * Grava primeiro com o que está no celular: a rede pode demorar ou nem
 * responder, e a pessoa já pode estar saindo.
 */
async function mudarEvento(eventoId: string, eu: string, mudar: (ev: EstadoEvento) => void): Promise<void> {
  const dados = (await lerGuardados(eu)).find((e) => e.id === eventoId)
    ?? (await supabase.from('events').select('title, starts_at, ends_at, latitude, longitude').eq('id', eventoId).maybeSingle()).data;
  await emOrdem(async () => {
    const estado = await lerEstado();
    const ev = estado[eventoId]
      ?? (dados && { titulo: dados.title, inicio: Date.parse(dados.starts_at), fim: Date.parse(dados.ends_at) } as EstadoEvento);
    if (!ev) return;
    if (!ev.e && dados?.latitude != null && dados.longitude != null) {
      ev.e = { lat: dados.latitude, lng: dados.longitude, dentro: false, criadaEm: Date.now() };
    }
    mudar(ev);
    estado[eventoId] = ev;
    await gravarEstado(estado);
    await registrarCercas(estado);
  });
  await sincronizarCercas(eu);
}

/** "A caminho": grava onde a pessoa está como lugar de saída. */
export async function registrarSaida(eventoId: string, eu: string): Promise<void> {
  if (!(await chegadaAutoLigada())) return;
  await tirarAvisoSaida(eventoId);
  const pos = await posicaoAtual(false);
  await mudarEvento(eventoId, eu, (ev) => marcarSaida(ev, pos, Date.now()));
}

/** "Me preparando": vigia daqui, para marcar "A caminho" se a pessoa esquecer. */
export async function registrarPreparo(eventoId: string, eu: string): Promise<void> {
  if (!(await chegadaAutoLigada())) return;
  await tirarAvisoSaida(eventoId);
  const pos = await posicaoAtual(false);
  await mudarEvento(eventoId, eu, (ev) => marcarPreparo(ev, pos, pertoDoEncontro(ev, pos), Date.now()));
}

const pertoDoEncontro = (ev: EstadoEvento, pos: Ponto | null) => !!pos && !!ev.e && distancia(pos, ev.e) <= RAIO.p;

/** "Parei no caminho": chegar em casa de carona não pode virar "Finalizei". */
const esquecerEvento = (eventoId: string) => emOrdem(async () => {
  const estado = await lerEstado();
  if (!estado[eventoId]) return;
  delete estado[eventoId];
  await gravarEstado(estado);
  await registrarCercas(estado);
});

/**
 * "No ponto" marcado na mão (027): manda ao servidor só a distância até o pino
 * (nunca a posição), a precisão do GPS e se a cerca existia, para entender por
 * que a marcação automática não marcou. Uma vez por evento; sem permissão de
 * localização, não manda nada (e não pede).
 */
async function anotarChegadaNaMao(eventoId: string): Promise<void> {
  if ((await Location.getForegroundPermissionsAsync()).status !== 'granted') return;
  const ev = (await lerEstado())[eventoId];
  const pino = ev?.e
    ?? await supabase.from('events').select('latitude, longitude').eq('id', eventoId).maybeSingle()
      .then(({ data }) => (data?.latitude != null && data.longitude != null ? { lat: data.latitude, lng: data.longitude } : null));
  if (!pino) return;   // evento sem pino: não há cerca de chegada
  const tempo = new Promise<null>((ok) => setTimeout(() => ok(null), 15_000));
  const pos = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
    tempo,
  ]);
  const metros = pos ? Math.round(distancia({ lat: pos.coords.latitude, lng: pos.coords.longitude }, pino) / 10) * 10 : null;
  await supabase.rpc('note_arrival_check', {
    p_event: eventoId,
    p_meters: metros,
    p_accuracy: pos?.coords.accuracy != null ? Math.round(pos.coords.accuracy) : null,
    p_auto_on: await chegadaAutoLigada(),
    p_background: await temPermissaoSegundoPlano(),
    p_had_fence: !!ev?.e,
  });
}

/** Depois de a pessoa marcar um status (na tela ou na notificação). */
export async function depoisDoStatus(eventoId: string, eu: string, status: string): Promise<void> {
  if (status === 'stopped') await esquecerEvento(eventoId);
  if (status === 'on_the_way') await registrarSaida(eventoId, eu);
  else if (status === 'preparing') await registrarPreparo(eventoId, eu);
  else await sincronizarCercas(eu);
  if (status === 'arrived') await anotarChegadaNaMao(eventoId).catch(() => undefined);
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
  const ativos = (estado: Estado) => Object.entries(estado)
    .filter(([, ev]) => Date.now() >= ev.inicio - 4 * 3_600_000 && Date.now() < ev.fim + CORRIGIR_ATE);
  if (ativos(await lerEstado()).length === 0) return [];
  const pos = await posicaoAtual(false);   // até 15 s: fora da fila, para não segurar o toque da pessoa
  if (!pos) return [];

  return emOrdem(async () => {
    const perguntas: Pergunta[] = [];
    const estado = await lerEstado();
    const agora = Date.now();
    for (const [id, ev] of ativos(estado)) {
      for (const tipo of ['p', 'e', 's', 'g'] as const) {
        const c = ev[tipo];
        if (c) await tratar(estado, id, tipo, distancia(pos, c) <= RAIO[tipo]);
      }
      const atual = estado[id];
      const status = eventos.find((x) => x.events.id === id)?.readiness;
      // O GPS falhou na hora do toque, ou marcou em outro aparelho: vigia daqui
      if (status === 'preparing' && atual && agora < atual.fim && !atual.s && !atual.p) marcarPreparo(atual, pos, pertoDoEncontro(atual, pos), agora);
      if (!atual?.s || atual.perguntou) continue;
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
  });
}
