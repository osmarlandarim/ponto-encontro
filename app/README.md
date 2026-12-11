# App mobile

App Android e iOS em Expo (SDK 58, React Native). Fala direto com o Supabase (`@supabase/supabase-js`): login, funções RPC (SPEC 7.1) e Realtime (SPEC 7.4). Só a chave publishable fica no app ([src/config.ts](src/config.ts)).

## Estrutura

Navegação com Expo Router (rotas em [src/app](src/app)) e o visual do design system "Ponto" (tokens em [src/tema](src/tema)).

| Rota | Tela (SPEC 12) |
| --- | --- |
| [entrar.tsx](src/app/entrar.tsx) | T1/T2 · Entrar ou criar conta com e-mail (Google vem depois) |
| [(abas)/index.tsx](src/app/(abas)/index.tsx) | T4 · Eventos: próximos, passados e convites |
| [(abas)/pessoas.tsx](src/app/(abas)/pessoas.tsx) | T12/T13 · Amigos, pedidos, grupos e convites de grupo |
| [(abas)/perfil.tsx](src/app/(abas)/perfil.tsx) | T10 · Nome, notificações, sair e excluir conta |
| [evento/[id].tsx](src/app/evento/[id].tsx) | T7/T8 · Painel: contagem, resumo, RSVP, meu status e a lista em tempo real |
| [novo-evento.tsx](src/app/novo-evento.tsx) | T5/T6 · Criar ou editar (`?editar=<id>`) evento e convidar grupo ou amigos (modal) |
| [convite/[codigo].tsx](src/app/convite/[codigo].tsx) | T7 · Convite por link (`ponto://convite/<codigo>`), com ou sem login |
| [grupo/[codigo].tsx](src/app/grupo/[codigo].tsx) | T14 · Link do grupo (`ponto://grupo/<codigo>`), com ou sem login |
| [amigo/[codigo].tsx](src/app/amigo/[codigo].tsx) | T14 · Link de amizade (`ponto://amigo/<codigo>`): adiciona na hora, com ou sem login |
| [grupos/[id].tsx](src/app/grupos/[id].tsx) | T13 · Detalhe do grupo: membros e papéis (admin, posse, remover), convidar amigos, link, renomear, sair e apagar |
| [votacao/nova.tsx](src/app/votacao/nova.tsx) | Criar votação (rota, ponto de encontro, parada ou outra): opções, "Outra" e prazo (modal) |
| [emergencia/index.tsx](src/app/emergencia/index.tsx) | Meus dados de emergência: contatos, saúde, quem pode ver e quem abriu |
| [emergencia/ver.tsx](src/app/emergencia/ver.tsx) | Dados de emergência de alguém do evento (registra e avisa a pessoa) |

- As 3 abas são nativas (`expo-router/native-tabs`); o painel e o modal ficam na pilha raiz, por cima das abas.
- [index.ts](index.ts) carrega a tarefa de notificação ([src/tarefaNotificacao.ts](src/tarefaNotificacao.ts)) antes do router: no Android ela trata os botões do push com o app fechado.
- [src/notificacoes.ts](src/notificacoes.ts): canal `readiness`, categoria com os 3 botões, token e resposta aos botões. Tocar no corpo da notificação abre o painel do evento.
- Componentes em [src/componentes](src/componentes); nenhuma cor ou tamanho solto nas telas, tudo vem de [src/tema](src/tema). Claro e escuro seguem o celular.
- O [.npmrc](.npmrc) liga `legacy-peer-deps`: o expo-router pede um `react-dom` (só para web) que não bate com o `react` do SDK.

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
