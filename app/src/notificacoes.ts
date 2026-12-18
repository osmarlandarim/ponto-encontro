// Push: canais, categorias com botões (status e convite), token e resposta aos botões (SPEC 9).
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';
import { enviarStatus } from './fila';
import { mensagemDeErro } from './formato';
import type { Prontidao } from './status';
import { sessaoGuardada, supabase } from './supabase';
import { ACAO_NAO_SAI, CATEGORIA_SAIDA, depoisDoStatus } from './chegadaAutomatica';

export const CANAL = 'readiness';
export const CATEGORIA = 'readiness';   // sem ":" nem "-" (exigência do expo-notifications)

/** Os 3 botões do push de prontidão. O identifier é o status enviado ao banco. */
// O Android mostra no máximo 3 botões por notificação. "No ponto" fica só no app:
// quem chegou costuma estar com o celular na mão.
export const ACOES = [
  { identifier: 'preparing', buttonTitle: 'Me preparando' },
  { identifier: 'on_the_way', buttonTitle: 'A caminho' },
  { identifier: 'cannot_go', buttonTitle: 'Não vou' },
] as const;

/** "Já finalizou?", no término previsto (SPEC P11). "Ainda não" só tira o aviso. */
export const CATEGORIA_FIM = 'finish_check';
const ACAO_AINDA_NAO = 'still_out';
export const ACOES_FIM = [
  { identifier: 'finished', buttonTitle: 'Finalizei' },
  { identifier: ACAO_AINDA_NAO, buttonTitle: 'Ainda não' },
] as const;
const STATUS = new Set<string>([...ACOES.map((a) => a.identifier), 'finished']);

/** Convite para evento: os 3 botões de RSVP. O identifier vira o RSVP (sem o prefixo). */
export const CANAL_CONVITE = 'invites';
export const CATEGORIA_CONVITE = 'invite';
export const ACOES_CONVITE = [
  { identifier: 'rsvp_confirmed', buttonTitle: 'Vou' },
  { identifier: 'rsvp_maybe', buttonTitle: 'Talvez' },
  { identifier: 'rsvp_declined', buttonTitle: 'Não vou' },
] as const;
const RSVP = new Set<string>(ACOES_CONVITE.map((a) => a.identifier));
/** Evento com itens obrigatórios (P16): "Vou" abre o app, para a pessoa ver os itens antes. */
export const CATEGORIA_CONVITE_OBRIGATORIO = 'invite_required';
export const ACAO_VER_OBRIGATORIOS = 'abrir_obrigatorios';

/** Aviso do grupo: alguém do evento mudou de status (SPEC 9.1.2). Sem botões. */
export const CANAL_GRUPO = 'group';

/**
 * Como cada push só com dados vira notificação local. porEvento: uma só
 * notificação por evento, trocada a cada aviso novo (não empilha).
 */
const LOCAIS: Record<string, { categoria?: string; canal: string; prioridade: Notifications.AndroidNotificationPriority; porEvento?: boolean }> = {
  readiness: { categoria: CATEGORIA, canal: CANAL, prioridade: Notifications.AndroidNotificationPriority.MAX },
  event_invite: { categoria: CATEGORIA_CONVITE, canal: CANAL_CONVITE, prioridade: Notifications.AndroidNotificationPriority.HIGH },
  finish_check: { categoria: CATEGORIA_FIM, canal: CANAL, prioridade: Notifications.AndroidNotificationPriority.HIGH },
  status_update: { canal: CANAL_GRUPO, prioridade: Notifications.AndroidNotificationPriority.DEFAULT, porEvento: true },
};

export async function configurarNotificacoes(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // Push só com dados (prontidão no Android): não mostra nada aqui;
      // quem mostra é apresentarDoPush, com os botões ou no lugar da anterior.
      const semTexto = !n.request.content.title && !n.request.content.body;
      return {
        shouldShowBanner: !semTexto,
        shouldShowList: !semTexto,
        shouldPlaySound: !semTexto,
        shouldSetBadge: false,
      };
    },
  });
  await garantirCanalECategoria();
}

/** Canal e categoria com os botões. Seguro chamar de novo (também na tarefa). */
export async function garantirCanalECategoria(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CANAL, {
      name: 'Status do encontro',
      description: 'Pergunta como você está antes do encontro, com botões de resposta.',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
    });
    await Notifications.setNotificationChannelAsync(CANAL_CONVITE, {
      name: 'Convites',
      description: 'Convites para encontros, com os botões Vou, Talvez e Não vou.',
      importance: AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync(CANAL_GRUPO, {
      name: 'Avisos do grupo',
      description: 'Quando alguém do encontro está se preparando, sai, chega ou desiste.',
      importance: AndroidImportance.DEFAULT,
    });
  }

  const botoes = (lista: readonly { identifier: string; buttonTitle: string; abre?: boolean }[]) =>
    lista.map((a) => ({ identifier: a.identifier, buttonTitle: a.buttonTitle, options: { opensAppToForeground: !!a.abre } }));
  await Notifications.setNotificationCategoryAsync(CATEGORIA, botoes(ACOES));
  await Notifications.setNotificationCategoryAsync(CATEGORIA_SAIDA, botoes([{ identifier: ACAO_NAO_SAI, buttonTitle: 'Ainda não saí' }]));
  await Notifications.setNotificationCategoryAsync(CATEGORIA_FIM, botoes(ACOES_FIM));
  await Notifications.setNotificationCategoryAsync(CATEGORIA_CONVITE, botoes(ACOES_CONVITE));
  await Notifications.setNotificationCategoryAsync(CATEGORIA_CONVITE_OBRIGATORIO,
    botoes([{ identifier: ACAO_VER_OBRIGATORIOS, buttonTitle: 'Vou', abre: true }, ...ACOES_CONVITE.slice(1)]));
}

/** Pede permissão, pega o token do Expo e grava no banco. Devolve o token. */
export async function registrarToken(): Promise<string> {
  if (!Device.isDevice) throw new Error('Push só funciona em aparelho real.');

  // Android 13+: o pedido de permissão só aparece depois que existe um canal.
  await configurarNotificacoes();

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== 'granted') throw new Error('Permissão de notificação negada.');

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('projectId do EAS ausente (rode eas init).');

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    // Para contar aparelhos por versão (P23)
    p_app_version: `${Application.nativeApplicationVersion ?? '?'} (${Application.nativeBuildVersion ?? '?'})`,
    p_update_id: Updates.updateId ?? null,
  });
  if (error) throw new Error(error.message);
  ultimoToken = token;
  return token;
}

let ultimoToken: string | null = null;

/** Tira este aparelho dos pushes (ao sair da conta). */
export async function desregistrarToken(token: string | null = ultimoToken): Promise<void> {
  if (token) await supabase.rpc('unregister_push_token', { p_token: token });
  ultimoToken = null;
}

// ---------------------------------------------------------------------------
// Push só com dados (Android): mostrar como notificação local
// ---------------------------------------------------------------------------

/** Converte um valor que pode ser objeto ou JSON em texto num objeto. */
function comoObjeto(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === 'object') return v as Record<string, unknown>;
  if (typeof v === 'string') {
    try {
      const o = JSON.parse(v);
      return o && typeof o === 'object' ? o : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Acha os dados do servidor ({ kind, event_id, id, titulo, corpo }) no que a
 * tarefa ou o listener receberam. O formato muda conforme o caminho: dados
 * soltos, em data.dataString, data.body ou dentro de request.content.data.
 */
export function extrairDadosDoPush(entrada: unknown): Record<string, unknown> {
  const candidatos: unknown[] = [];
  const raiz = comoObjeto(entrada);
  if (raiz) {
    const data = comoObjeto(raiz.data);
    const conteudo = comoObjeto(comoObjeto(comoObjeto(raiz.request)?.content)?.data);
    candidatos.push(conteudo, data?.dataString, data?.body, data, raiz);
  }
  for (const c of candidatos) {
    const o = comoObjeto(c);
    if (o && typeof o.kind === 'string') return o;
  }
  return {};
}

const jaApresentadas = new Set<string>();

/**
 * Mostra a notificação de um push só com dados: prontidão e convite com os
 * botões; aviso do grupo no lugar do anterior do mesmo evento. Não repete o
 * mesmo push (a tarefa e o listener podem receber).
 */
export async function apresentarDoPush(dados: Record<string, unknown>, origem: Origem): Promise<boolean> {
  const tipo = typeof dados.kind === 'string' ? LOCAIS[dados.kind] : undefined;
  if (!tipo || typeof dados.titulo !== 'string') return false;
  const id = typeof dados.id === 'string' ? dados.id : `${dados.event_id}`;
  const chave = `apresentada_${id.replace(/[^A-Za-z0-9._-]/g, '_')}`;
  if (jaApresentadas.has(id) || (await SecureStore.getItemAsync(chave))) return true;
  jaApresentadas.add(id);
  await SecureStore.setItemAsync(chave, '1');

  const inicio = Date.now();
  await garantirCanalECategoria();
  await Notifications.scheduleNotificationAsync({
    identifier: tipo.porEvento && dados.event_id ? `grupo-${dados.event_id}` : undefined,
    content: {
      title: dados.titulo,
      body: typeof dados.corpo === 'string' ? dados.corpo : '',
      data: { kind: dados.kind as string, event_id: `${dados.event_id ?? ''}` },
      categoryIdentifier: dados.kind === 'event_invite' && dados.required ? CATEGORIA_CONVITE_OBRIGATORIO : tipo.categoria,
      sound: 'default',
      priority: tipo.prioridade,
    },
    trigger: Platform.OS === 'android' ? { channelId: tipo.canal } : null,
  });
  await registrar({
    quando: new Date(inicio).toISOString(),
    origem,
    acao: 'push recebido',
    evento: `${dados.event_id ?? ''}`,
    ms: Date.now() - inicio,
    resultado: tipo.categoria ? 'mostrado com botões' : 'mostrado',
  });
  return true;
}

// ---------------------------------------------------------------------------
// Resposta aos botões
// ---------------------------------------------------------------------------

/** Dados que o servidor mandou no push ({ kind, event_id }). */
function dadosDaNotificacao(n: Notifications.Notification | undefined): Record<string, unknown> {
  const conteudo = n?.request?.content as unknown as Record<string, unknown> | undefined;
  const dados = conteudo?.data as Record<string, unknown> | undefined;
  if (dados && Object.keys(dados).length > 0) return dados;
  // Na tarefa em segundo plano o Android pode entregar os dados como texto
  const bruto = (conteudo?.dataString as string | undefined) ??
    ((n?.request?.trigger as unknown as { remoteMessage?: { data?: { body?: string } } })
      ?.remoteMessage?.data?.body);
  try {
    return bruto ? JSON.parse(bruto) : {};
  } catch {
    return {};
  }
}

export type Origem = 'tarefa' | 'app';

export interface Registro {
  quando: string;
  origem: Origem;
  acao: string;
  evento: string;
  ms: number;
  resultado: string;
}

const CHAVE_LOG = 'poc.registro';

async function registrar(r: Registro): Promise<void> {
  try {
    const atual = JSON.parse((await SecureStore.getItemAsync(CHAVE_LOG)) ?? '[]') as Registro[];
    await SecureStore.setItemAsync(CHAVE_LOG, JSON.stringify([r, ...atual].slice(0, 10)));
  } catch {
    // O registro é só para a prova de conceito: falhar aqui não importa.
  }
}

export async function lerRegistro(): Promise<Registro[]> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(CHAVE_LOG)) ?? '[]') as Registro[];
  } catch {
    return [];
  }
}

/**
 * Trata o toque num dos 3 botões: grava o status no banco sem abrir o app.
 * Sem rede, o status fica na fila (fila.ts). Se não der (status recusado,
 * convite sem rede), mostra um aviso que abre o app (SPEC 9.2). Devolve true se tratou uma ação de prontidão.
 */
export async function responderAcao(
  resposta: Notifications.NotificationResponse,
  origem: Origem,
): Promise<boolean> {
  if (resposta.actionIdentifier === ACAO_AINDA_NAO) {
    await Notifications.dismissNotificationAsync(resposta.notification.request.identifier);
    return true;
  }
  // "Ainda não saí" desfaz a saída automática (P19)
  const acao = resposta.actionIdentifier === ACAO_NAO_SAI ? 'preparing' : resposta.actionIdentifier;
  const convite = RSVP.has(acao);
  if (!STATUS.has(acao) && !convite) return false;

  const inicio = Date.now();
  const dados = dadosDaNotificacao(resposta.notification);
  const evento = typeof dados.event_id === 'string' ? dados.event_id : '';
  let resultado = 'ok';

  try {
    if (!evento) throw new Error('push sem event_id');
    const sessao = await sessaoGuardada();
    if (!sessao) throw new Error('sem sessão');
    if (convite) {
      const { error } = await supabase.rpc('set_rsvp', { p_event: evento, p_rsvp: acao.replace('rsvp_', '') });
      if (error) throw new Error(error.message);
    } else {
      const r = await enviarStatus(evento, acao as Prontidao, { canal: 'push_action' });
      if (r.estado === 'recusado') throw new Error(mensagemDeErro(r.erro));
      if (r.estado === 'guardado') {
        resultado = 'guardado (sem rede)';
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Sem internet: status guardado',
            body: 'Vai sozinho quando a conexão voltar. Para garantir, abra o app quando tiver sinal.',
            data: { kind: 'readiness_retry', event_id: evento },
          },
          trigger: Platform.OS === 'android' ? { channelId: CANAL } : null,
        });
      }
    }
    await Notifications.dismissNotificationAsync(resposta.notification.request.identifier);
    // Espera: com o app fechado, o Android encerra tudo quando a tarefa termina
    if (!convite) await depoisDoStatus(evento, sessao.user.id, acao).catch(() => undefined);
  } catch (e) {
    resultado = e instanceof Error ? e.message : String(e);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: convite ? 'Não deu para enviar sua resposta' : 'Não deu para enviar seu status',
        body: 'Toque para abrir o app e responder de novo.',
        data: { kind: convite ? 'invite_retry' : 'readiness_retry', event_id: evento },
      },
      trigger: Platform.OS === 'android' ? { channelId: CANAL } : null,
    });
  }

  await registrar({
    quando: new Date(inicio).toISOString(),
    origem,
    acao,
    evento,
    ms: Date.now() - inicio,
    resultado,
  });
  return true;
}
