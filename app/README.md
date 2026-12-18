# App mobile

App Android e iOS em Expo (SDK 58, React Native). Fala direto com o Supabase (`@supabase/supabase-js`): login, funções RPC (SPEC 7.1) e Realtime (SPEC 7.4). Só a chave publishable fica no app ([src/config.ts](src/config.ts)).

## Estrutura

Navegação com Expo Router (rotas em [src/app](src/app)) e o visual do design system "Ponto" (tokens em [src/tema](src/tema)).

| Rota | Tela (SPEC 12) |
| --- | --- |
| [entrar.tsx](src/app/entrar.tsx) | T1/T2 · Entrar ou criar conta com Google (Android) ou e-mail |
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
| [lista/[evento].tsx](src/app/lista/%5Bevento%5D.tsx) | T15 · O que levar no evento: obrigatórios e meus itens; marcar funciona sem internet |
| [listas/](src/app/listas/) | Minhas listas modelo: ver, criar, alterar e apagar |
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

## Atualizar quem já instalou (fora da loja)

**Mudança só de código** (telas, regras, textos): vai pelo EAS Update, sem APK novo. O app baixa ao abrir e oferece reiniciar.

```powershell
npx eas-cli@latest update --channel preview --environment preview --message "o que mudou"
```

Depois, mande o mapa do código ao Sentry, para os erros mostrarem arquivo e linha (lê `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` e `SENTRY_PROJECT` do `.env.local`, que fica fora do git):

```powershell
node scripts/mapa-sentry.mjs
```

A atualização só chega a APKs com o mesmo `runtimeVersion`, que é a `version` do [app.json](app.json) (policy `appVersion`).

**Mudança nativa** (pacote novo com código nativo, permissão, plugin ou SDK no `app.json`): suba a `version` do [app.json](app.json) (ex.: 0.1.0 → 0.2.0), gere o APK e registre a build para o app avisar quem está na versão antiga (migration 016):

```powershell
npx supabase db query --remote "insert into app_releases (platform, version_code, version_name, url, notes) values ('android', <versionCode>, '<version>', '<link do APK>', 'o que mudou')"
```

O `versionCode` aparece em `eas build:view <id>` (`appBuildVersion`) e sobe sozinho a cada build do perfil `preview`. Com `required = true`, a versão anterior deixa de abrir sem atualizar.

## Comandos

```powershell
npx expo install <pacote>   # sempre, em vez de npm install
npm test                    # regras da fila de status sem internet
npx tsc --noEmit            # tipos
npx expo-doctor             # dependências e configuração
```
