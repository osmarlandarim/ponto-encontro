// Relato de erros antes de tudo, para pegar também os erros ao carregar.
import './src/erros';

// A tarefa da notificação precisa ser definida cedo, no escopo do
// módulo: no Android ela roda mesmo com o app fechado.
import './src/tarefaNotificacao';
// Cercas da chegada e do fim automáticos (SPEC P19): também rodam com o app fechado.
import './src/chegadaAutomatica';

// Expo Router por último (rotas em src/app).
import 'expo-router/entry';
