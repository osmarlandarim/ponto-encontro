// Tarefa em segundo plano (Android), rodando mesmo com o app fechado:
//   - push só com dados (prontidão ou convite): mostra a notificação com os botões;
//   - toque num botão: grava o status ou o RSVP no banco sem abrir o app.
// Precisa ser definida no escopo do módulo, carregado cedo (index.ts).
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { apresentarComBotoes, extrairDadosDoPush, responderAcao } from './notificacoes';

export const TAREFA_NOTIFICACAO = 'ponto-resposta-notificacao';

TaskManager.defineTask(TAREFA_NOTIFICACAO, async ({ data, error }) => {
  if (error || !data || typeof data !== 'object') return;
  if ('actionIdentifier' in data) {
    await responderAcao(data as unknown as Notifications.NotificationResponse, 'tarefa');
  } else {
    await apresentarComBotoes(extrairDadosDoPush(data), 'tarefa');
  }
});

Notifications.registerTaskAsync(TAREFA_NOTIFICACAO).catch(() => {
  // Já registrada ou indisponível (ex.: Expo Go): o listener do App cobre o primeiro plano.
});
