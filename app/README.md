# App mobile

App iOS e Android em Expo (React Native). Ainda não criado.

Telas, notificações e comportamento offline estão nas seções 9, 12 e 13 da [SPEC.md](../docs/SPEC.md). Antes de começar as telas, faça a prova de conceito de notificação da seção 15.4.

O app fala direto com o Supabase (`@supabase/supabase-js`): login, funções RPC da seção 7.1 e Realtime da seção 7.4. Use só a chave `anon` no app; a `service_role` nunca entra aqui.
