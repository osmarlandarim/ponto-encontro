// A tarefa da notificação precisa ser definida antes de tudo, no escopo do
// módulo: no Android ela roda mesmo com o app fechado.
import './src/tarefaNotificacao';

// Expo Router por último (rotas em src/app).
import 'expo-router/entry';
