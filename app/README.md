# App mobile

App Android e iOS em Expo (SDK 58, React Native). Fala direto com o Supabase (`@supabase/supabase-js`): login, funções RPC (SPEC 7.1) e Realtime (SPEC 7.4). Só a chave publishable fica no app ([src/config.ts](src/config.ts)).

## Estado atual: prova de conceito do push (SPEC 15.4)

Uma tela só ([App.tsx](App.tsx)): login por e-mail, registro do token de push, botão "Criar evento de teste" (o push chega uns 6 minutos depois) e a lista dos meus eventos com o status gravado no servidor. Os 3 botões da notificação gravam o status sem abrir o app:

- [src/notificacoes.ts](src/notificacoes.ts): canal `readiness`, categoria com os 3 botões, token e `responderAcao`.
- [src/tarefaNotificacao.ts](src/tarefaNotificacao.ts): tarefa em segundo plano que, no Android, roda o toque no botão com o app fechado. Carregada em [index.ts](index.ts) antes de tudo.
- A tela mostra os últimos toques: se vieram com o app fechado ou aberto, quanto tempo levaram e se deram certo.

As telas de verdade (SPEC 12) vêm depois, com Expo Router.

## Gerar o APK de teste (Android)

Pré-requisitos (uma vez):

1. `npx eas-cli@latest login` e `npx eas-cli@latest init` nesta pasta (grava o `projectId` no `app.json`).
2. Firebase: projeto com um app Android `br.com.ponto.app`; baixe o `google-services.json` para esta pasta. Ele fica fora do git; para o EAS Build, envie como variável de ambiente do tipo arquivo (o [app.config.ts](app.config.ts) lê dela):
   `npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret --environment preview --environment development --environment production`
3. Firebase → Configurações → Contas de serviço → "Gerar nova chave privada". Envie esse arquivo em expo.dev → projeto → Credentials → Android → FCM V1 service account key. **Não coloque essa chave no repositório.**

Build na nuvem (sem Android Studio):

```powershell
npx eas-cli@latest build --profile preview --platform android
```

No fim aparece um link e um QR code para instalar o APK no celular.

## Comandos

```powershell
npx expo install <pacote>   # sempre, em vez de npm install
npx tsc --noEmit            # tipos
npx expo-doctor             # dependências e configuração
```
