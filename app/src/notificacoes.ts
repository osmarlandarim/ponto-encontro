// Push: canal, categoria com os 4 botões, token e resposta aos botões (SPEC 9).
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export const CANAL = 'readiness';
export const CATEGORIA = 'readiness';   // sem ":" nem "-" (exigência do expo-notifications)

/** Os 4 botões do push de prontidão. O identifier é o status enviado ao banco. */
export const ACOES = [
  { identifier: 'preparing', buttonTitle: 'Me preparando' },
  { identifier: 'on_the_way', buttonTitle: 'A caminho' },
  { identifier: 'arrived', buttonTitle: 'No ponto' },
  { identifier: 'cannot_go', buttonTitle: 'Não vou' },
] as const;
const STATUS = new Set<string>(ACOES.map((a) => a.identifier));

export async function configurarNotificacoes(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CANAL, {
      name: 'Status do encontro',
      description: 'Pergunta como você está antes do encontro, com botões de resposta.',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
    });
  }

  await Notifications.setNotificationCategoryAsync(
    CATEGORIA,
    ACOES.map((a) => ({
      identifier: a.identifier,
      buttonTitle: a.buttonTitle,
      options: { opensAppToForeground: false },
    })),
  );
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
  });
  if (error) throw new Error(error.message);
  return token;
}

export async function desregistrarToken(token: string | null): Promise<void> {
  if (token) await supabase.rpc('unregister_push_token', { p_token: token });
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
 * Trata o toque num dos 4 botões: grava o status no banco sem abrir o app.
 * Se falhar (sem rede, sessão expirada), mostra um aviso que abre o app
 * (SPEC 9.2). Devolve true se tratou uma ação de prontidão.
 */
export async function responderAcao(
  resposta: Notifications.NotificationResponse,
  origem: Origem,
): Promise<boolean> {
  const acao = resposta.actionIdentifier;
  if (!STATUS.has(acao)) return false;

  const inicio = Date.now();
  const dados = dadosDaNotificacao(resposta.notification);
  const evento = typeof dados.event_id === 'string' ? dados.event_id : '';
  let resultado = 'ok';

  try {
    if (!evento) throw new Error('push sem event_id');
    const { data: sessao } = await supabase.auth.getSession();
    if (!sessao.session) throw new Error('sem sessão');
    const { error } = await supabase.rpc('set_readiness', { p_event: evento, p_status: acao });
    if (error) throw new Error(error.message);
    await Notifications.dismissNotificationAsync(resposta.notification.request.identifier);
  } catch (e) {
    resultado = e instanceof Error ? e.message : String(e);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Não deu para enviar seu status',
        body: 'Toque para abrir o app e marcar de novo.',
        data: { kind: 'readiness_retry', event_id: evento },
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
