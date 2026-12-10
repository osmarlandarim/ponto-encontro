import { registerRootComponent } from 'expo';

// A tarefa da notificação precisa ser definida antes de tudo, no escopo do
// módulo: no Android ela roda mesmo com o app fechado.
import './src/tarefaNotificacao';

import App from './App';

registerRootComponent(App);
