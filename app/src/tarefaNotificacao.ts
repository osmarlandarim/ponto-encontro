// Tarefa em segundo plano (Android), rodando mesmo com o app fechado:
//   - push só com dados (prontidão, convite ou aviso do grupo): mostra a notificação;
//   - toque num botão: grava o status ou o RSVP no banco sem abrir o app.
// Precisa ser definida no escopo do módulo, carregado cedo (index.ts).
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { enviarPendentes } from './fila';
import { apresentarDoPush, extrairDadosDoPush, responderAcao } from './notificacoes';

export const TAREFA_NOTIFICACAO = 'ponto-resposta-notificacao';

TaskManager.defineTask(TAREFA_NOTIFICACAO, async ({ data, error }) => {
  if (error || !data || typeof data !== 'object') return;
  if ('actionIdentifier' in data) {
    await responderAcao(data as unknown as Notifications.NotificationResponse, 'tarefa');
  } else {
    await apresentarDoPush(extrairDadosDoPush(data), 'tarefa');
    await enviarPendentes();   // chegou push: tem rede
  }
});

Notifications.registerTaskAsync(TAREFA_NOTIFICACAO).catch(() => {
  // Já registrada ou indisponível (ex.: Expo Go): o listener do App cobre o primeiro plano.
});
