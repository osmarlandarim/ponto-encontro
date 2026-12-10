// Tarefa em segundo plano: no Android ela roda quando a pessoa toca num botão
// da notificação com o app em segundo plano ou fechado.
// Precisa ser definida no escopo do módulo, carregado cedo (index.ts).
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { responderAcao } from './notificacoes';

export const TAREFA_NOTIFICACAO = 'ponto-resposta-notificacao';

TaskManager.defineTask(TAREFA_NOTIFICACAO, async ({ data, error }) => {
  if (error || !data || typeof data !== 'object') return;
  // Toque em botão (NotificationResponse) ou notificação recebida
  if ('actionIdentifier' in data) {
    await responderAcao(data as unknown as Notifications.NotificationResponse, 'tarefa');
  }
});

Notifications.registerTaskAsync(TAREFA_NOTIFICACAO).catch(() => {
  // Já registrada ou indisponível (ex.: Expo Go): o listener do App cobre o primeiro plano.
});
