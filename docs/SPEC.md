# Ponto (nome de trabalho) — Especificação técnica

> Versão 0.3 · 10/12/2026 · Fonte: `RESUMO-PONTO.md` e migrations `001` a `004`
>
> **Chegada no ponto (29/12/2026, migration `027_chegada_no_ponto.sql`, app pelo EAS Update):** depois do pedal do Shopping Jockey, em que a chegada de um participante não foi marcada sozinha: a cerca do ponto passou de 200 m para **300 m**; o aviso de chegada diz o lugar do ponto ("Valdair chegou no ponto: Shopping jockey"), porque o título do evento era o destino e confundiu; e quem marca "No ponto" na mão manda só a distância até o pino, para diagnóstico (`note_arrival_check`, tabela `arrival_checks`). Destino do pedal registrado como P27.

> **Nome e ícone (27/12/2026, app 0.3.1):** o app passa a se chamar **GIRO LR** (nome embaixo do ícone, textos, permissões e página de convite). Ícone: um G que dá a volta como uma seta, verde neon `#8DFF1A` sobre preto `#0A0A0A` (arquivos em `app/assets/`). Ficam como estão, de propósito: o pacote `br.com.ponto.app`, o esquema `ponto://`, o slug do Expo e os nomes dos projetos no Supabase, Firebase e Google Cloud, que o usuário não vê; trocar o pacote obrigaria todos a reinstalar. As cores do app continuam as do Ponto (coral). Falta: o nome no e-mail do Supabase Auth e na tela de consentimento do Google, e a consulta da marca "GIRO" no INPI (classes 9 e 42), por causa da marca de capacetes Giro.
>
> **Lembrar o convite (24/12/2026, migration 025, R-27):** no painel do evento, o organizador e o dono e os admins do grupo mandam de novo o convite para quem ainda não respondeu, uma pessoa ("Lembrar") ou todas ("Lembrar todos"). Chega o mesmo push do convite, com Vou / Talvez / Não vou, e o título "{quem} está esperando sua resposta". Pausa de 1 h entre convite e lembretes; até 3 por pessoa. Publicado pelo EAS Update na 0.3.0.
>
> **Login com Google (18/12/2026, app 0.3.0, Android):** botão "Entrar com Google" na tela de entrada, "Conectar Google" e "Criar senha" no Perfil, e a foto do Google para quem não tem foto. Publicado para todos (versão 5). Detalhes em 10.1.
>
> **Administração do app (18/12/2026, P23, para versão futura):** tela escondida no Perfil, só para quem está em `app_admins`, com números agregados de uso, avisos, versões e erros, sem dados de pessoas. Os campos de medida já são gravados desde a 0.3.0 (migration 024); falta a tela.
>
> **Indicações com link de afiliado (17/12/2026, P22, pesquisa para versão futura):** as lojas permitem; o Mercado Livre parece não aceitar divulgação em grupos fechados (confirmar com o suporte); afiliado é publicidade para o CONAR; e, se o Ponto ganhar dinheiro, a previsão do tempo precisa de plano pago ou de outra fonte.
>
> **Previsão do tempo no painel (17/12/2026, migration `023_previsao_do_tempo.sql`):** a parte 1 da P21. Em evento com pino, o painel mostra o tempo hora a hora do início ao término previsto, com avisos de trovoada, chuva, vento, calor, frio e UV, pela Edge Function `forecast` (Open-Meteo, com cache de 1 h no servidor).
>
> **Sugestão para grupos de surf (17/12/2026, P21, não decidida):** previsão das ondas, do vento, da maré e do tempo no evento, previsão de 7 dias dos picos do grupo e aviso ao organizador quando a previsão piora.
>
> **Saída do grupo (17/12/2026, migration `022_saida_do_grupo.sql`):** depois de "No ponto", o celular vigia 1 km em volta do ponto; quando o organizador ou um admin sai, ou metade de quem chegou, quem ainda não chegou é avisado, e quem chega depois vê "O grupo saiu há 10 min" (R-26, 9.1.4).
>
> **Fim do evento (14/12/2026, migration `021_fim_do_evento.sql`):** a duração virou previsão, e o evento encerra quando todos finalizam, quando alguém encerra ou no prazo máximo (R-17 e P11).
>
> **Mudanças desde a 0.2:** amigos, grupos compartilhados e convite de evento por grupo ou por amigos entram no MVP (migration `004_amigos_e_grupos.sql`, decisão P13). Novas seções 4.4, 4.5 e 7.1.1 a 7.1.3; seções 2, 3, 5, 6, 9, 10 e 12 atualizadas.
>
> **Mudanças da 0.2:** as seções 5, 7, 8 e 10 descrevem o banco depois das migrations `001` a `003`. As dúvidas P1 a P7 e P9 a P12 foram decididas (seção 14). Falta só a P8.

---

## 1. Objetivo

App mobile (iOS e Android) que mostra, em tempo real, em que etapa cada participante de um compromisso em grupo está (se preparando, a caminho, no ponto ou desistiu) nos minutos antes do encontro. Quem não responde dentro do prazo é marcado como ausente automaticamente.

**Métrica de sucesso do MVP:** em um grupo real de pedal, ao menos 70% dos confirmados atualizam o status pela notificação, sem abrir o WhatsApp, em 4 encontros seguidos.

## 2. Escopo

### 2.1 MVP (fase 1), coberto por esta spec
- Login com Google e com e-mail/senha, vínculo de identidades e perfil automático.
- Criar, editar e cancelar evento avulso (sem recorrência).
- Convite por link e RSVP (Confirmado, Talvez, Recusado).
- Amigos (pedido e aceite; por sugestão, link de amizade ou e-mail) e grupos compartilhados.
- Convidar para o evento escolhendo um grupo e/ou amigos, além do link.
- Push de prontidão com botões de ação rápida.
- Status de prontidão e "Finalizei" opcional com km informado.
- Painel do evento em tempo real com resumo.
- Timeout automático com as políticas `mark_absent` e `remove_from_count`.
- Página web de fallback do convite.
- Exclusão de conta (LGPD).

### 2.2 Fora do MVP
Eventos repetidos (recorrência), mapa integrado, histórico de eventos (fase 2). ETA, estatísticas de pontualidade e Strava (fase 3; resumo do pedal pelo Strava ou .fit, P26). Login por telefone/SMS. QR code de emergência (P15). Itens do grupo, "Eu levo" (parte 3 da P16). Previsão do tempo e das ondas para grupos de surf (P21; o tempo no painel já foi feito). Indicações de produtos com link de afiliado no grupo (P22). Tela de administração com números de uso (P23).

> As tabelas `external_connections` e `external_connection_tokens` (Strava) já existem no schema, mas não aparecem na interface no MVP.

## 3. Glossário

| Termo | Significado |
|---|---|
| Organizador | Quem criou o evento. Entra como participante confirmado. |
| Participante | Qualquer pessoa com linha em `event_participants` (organizador, convidado ou quem entrou pelo link). |
| Convidado | Participante que o organizador chamou (por grupo ou amigo) e ainda não respondeu: `rsvp = invited`. |
| Amigo | Pessoa com amizade aceita pelos dois lados (`friendships.state = accepted`). |
| Grupo | Conjunto salvo de pessoas, visto por todos os membros. Papéis: dono (`owner`), administrador (`admin`) e membro (`member`). |
| `alert_at` | `starts_at - alert_lead_minutes`. Momento do push de prontidão. Gravado na tabela e recalculado por trigger. |
| `timeout_at` | `alert_at + response_timeout_minutes`. Prazo para responder ao alerta. Gravado na tabela e recalculado por trigger. |
| Duração prevista | `duration_minutes`, definida pelo organizador (padrão 6 h, de 30 min a 24 h). É só uma previsão: não encerra o evento. Exemplo: Rota do Barigui, 8 h. |
| Término previsto | `expected_end_at = starts_at + duration_minutes`, recalculado por trigger. Nessa hora, quem ainda está na rua recebe "Já finalizou?" (9.1.3). |
| `ends_at` | Prazo máximo: 6 h depois do término previsto. Gravado na tabela e recalculado por trigger. |
| Na rua | Confirmado em `preparing`, `on_the_way` ou `arrived`, sem ter marcado "Parei no caminho". Segura o encerramento. "Não vou" e quem nunca respondeu não seguram. |
| Parou no caminho | `stopped_at` preenchido: a pessoa saiu, teve um problema e encerrou a própria participação. |
| Sem confirmação | Quem ainda estava na rua quando o evento encerrou. É calculado no app; o banco guarda o último status. |
| Evento encerrado | O que vier primeiro: todos terminaram, alguém encerrou ou chegou `ends_at` (R-17). O worker grava `status = finished` e `finished_at`. |
| Janela de prontidão | De `alert_at` até o evento encerrar. Quem já tem um status pode alterá-lo mesmo antes de `alert_at` (por exemplo, se o horário for adiado). |

## 4. Estados e transições

### 4.1 RSVP
`invited` → `confirmed` | `maybe` | `declined`. Entre esses três a troca é livre até `starts_at`. O usuário nunca escolhe `invited`. Quem foi convidado pelo organizador (`invite_to_event`) fica em `invited` até responder; quem entra pelo link passa por `invited` só por um instante, dentro de `join_event`. Convidado não recebe o alerta de prontidão.

### 4.2 Prontidão (apenas participantes `confirmed`)

`readiness` fica nulo até o alerta.

```
                ┌──────────── (usuário) ─────────────┐
(nulo) ──► pending ──► preparing ──► on_the_way ──► arrived ──► finished
  (alerta)    │            │              │            │
              │            └──────────────┴────────────┴──► cannot_go
              │
              └──(servidor, em timeout_at)──► no_response ──(usuário)──► qualquer status do usuário
```

Regras:
- **R-ST1** `pending` e `no_response` só são gravados pelo sistema. O usuário nunca escolhe esses dois.
- **R-ST2** O usuário pode ir para qualquer status de usuário (`preparing`, `on_the_way`, `arrived`, `cannot_go`), inclusive voltar uma etapa, para corrigir um toque errado.
- **R-ST3** `finished` só vale a partir de `on_the_way`, `arrived`, do próprio `finished` ou, depois do início, de `preparing` (quem esqueceu de marcar que saiu). Grava `finished_at = now()` e, se informado, `distance_km` (0 < km ≤ 500, arredondado para uma casa decimal). Reenviar `finished` com km corrige a distância. Sair de `finished` apaga `finished_at` e `distance_km`.
- **R-ST4** Quem está em `no_response` e responde depois sai do estado ausente normalmente (origem `user`).
- **R-ST5** Toda mudança de RSVP ou de prontidão grava uma linha em `event_status_log` (seção 5). Essa tabela só aceita inserção.
- **R-ST6** "Parei no caminho" não é um valor de `readiness`, e sim uma marca (`stopped_at`, com recado opcional em `stop_note`), porque os apps antigos quebrariam ao ler um status desconhecido. Vale a partir de `on_the_way`, `arrived` ou, depois do início, de `preparing`. Escolher qualquer status na mão desfaz a marca; a marcação automática (P19) não desfaz nem finaliza quem parou.

### 4.3 Status do evento
```
scheduled ──(organizador, antes de encerrar)──► cancelled
    │
    └──(depois de starts_at: todos terminaram, alguém encerrou ou chegou ends_at)──► finished
```

- `cancelled` grava `cancelled_at`; `finished` grava `finished_at` e, se alguém encerrou, `finished_by`.
- O worker encerra sozinho (`run_event_closing`, a cada minuto). Se ele atrasar, o evento já conta como encerrado a partir de `ends_at`.
- O enum `event_status` também tem `in_progress`, que veio da `001`, mas uma restrição na tabela não aceita esse valor.
- Depois de encerrado: ninguém muda RSVP nem manda aviso, e o painel fica só para leitura. A exceção é quem ficou "Sem confirmação", que ainda pode marcar "Finalizei" ou "Parei no caminho" por 24 h.

### 4.4 Amizade
```
(nada) ──pedido──► pending ──aceite──► accepted
                      │
                      └──recusa ou cancelamento──► (apagada)
(nada) ──link de amizade──► accepted
```
- Uma linha por par de pessoas, valendo para os dois lados.
- Se as duas pessoas pedirem uma à outra, a amizade é aceita na hora.
- Quem abre o link de amizade de alguém vira amigo na hora, sem pedido: quem compartilhou o link já concordou. O dono pode trocar o código, e os links já enviados deixam de valer.
- Recusar, cancelar o pedido ou desfazer a amizade apaga a linha. Desfazer não tira a pessoa de grupos nem de eventos.

### 4.5 Membro de grupo
```
(nada) ──convite de owner/admin──► invited ──aceite──► active
                                      └──recusa──► (apagado)
(nada) ──link do grupo──► active
```
- Só se convida quem é amigo de quem convida. Pelo link do grupo entra qualquer pessoa com o link.
- Máximo de 200 pessoas por grupo, contando convidados.

## 5. Modelo de dados

Todo horário em `timestamptz` (UTC). Todo id em `uuid`, exceto `event_status_log.id` (`bigint`).

| Tabela | Campos principais | Observações |
|---|---|---|
| `profiles` | `id`, `display_name`, `avatar_url`, `timezone` (padrão `America/Sao_Paulo`), `created_at`, `updated_at`, `deleted_at` | Criado por trigger em `auth.users` no primeiro login, com nome e foto do Google se houver. **Não tem FK para `auth.users`**: o perfil sobrevive, anonimizado, à exclusão da conta. `timezone` precisa existir em `pg_timezone_names`. Nome com 1 a 60 caracteres. |
| `friendships` | `requester_id`, `addressee_id`, `state` (`pending` \| `accepted`), `created_at`, `accepted_at` | Uma linha por par (índice único em `least`/`greatest` dos dois ids). |
| `friend_codes` | `user_id`, `code` (12 caracteres base62), `created_at` | Código do link de amizade. Criado na primeira vez que a pessoa pede o link. Ninguém lê pelo cliente. |
| `groups` | `id`, `owner_id`, `name` (1 a 60 caracteres), `photo_path` (caminho no bucket `fotos`, migration 019), `created_at`, `updated_at` | `owner_id` acompanha o membro com `role = owner`. |
| `group_members` | `group_id`, `user_id`, `role` (`owner` \| `admin` \| `member`), `status` (`invited` \| `active`), `invited_by?`, `invited_at`, `joined_at?` | PK `(group_id, user_id)`. Um `owner` por grupo. `joined_at` nulo enquanto convidado. |
| `group_invite_codes` | `group_id`, `code` (22 caracteres base62), `created_at` | Código do link do grupo. Ninguém lê pelo cliente; owner e admin pegam por função. |
| `external_connections`, `external_connection_tokens` | — | Strava. Sem uso no MVP. |
| `device_tokens` | `id`, `user_id`, `token` (único), `platform` (`ios` \| `android`), `active`, `last_seen`, `created_at` | Tokens do Expo Push. Escrita só por `register_push_token` e `unregister_push_token`. |
| `events` | `id`, `organizer_id`, `group_id?`, `title`, `description?`, `starts_at`, `location_name?`, `latitude?`, `longitude?`, `alert_lead_minutes` (30), `response_timeout_minutes` (15), `timeout_policy` (`mark_absent` \| `remove_from_count`), `duration_minutes` (360), `end_mode` (sem efeito desde a 021; fica por causa dos apps antigos), `alert_at`, `timeout_at`, `expected_end_at`, `ends_at`, `status` (`scheduled` \| `cancelled` \| `finished`), `cancelled_at`, `finished_at`, `finished_by?` (nulo: encerrou sozinho), `finish_asked_for?` (previsão em que o "Já finalizou?" já saiu), `group_departed_at?` e `group_departed_by?` (saída do grupo, R-26; `by` nulo: pela regra da metade; sem FK, como `finished_by`), `invite_code`, `created_at`, `updated_at` | `invite_code`: 22 caracteres base62 (cerca de 131 bits), gerado por `gen_invite_code()`. |
| `event_participants` | `event_id`, `user_id`, `rsvp`, `readiness?`, `readiness_source`, `readiness_updated_at`, `arrived_at`, `finished_at`, `distance_km` (`numeric(4,1)`), `stopped_at?`, `stop_note?` (até 140 caracteres), `confirmed_by?` (quem encerrou e disse que a pessoa chegou bem), `left_point_at?` (saiu da cerca de 1 km do ponto, R-26), `joined_via` (`organizer` \| `link` \| `invite`), `created_at` | PK `(event_id, user_id)`. `readiness` é nulo até o alerta. `confirmed_by` e `events.finished_by` não têm FK de propósito: uma segunda ligação com `profiles` tornaria ambíguo o join que o app faz. Excluir a conta apaga o `stop_note`. |
| `event_status_log` | `id`, `event_id`, `user_id`, `kind` (`rsvp` \| `readiness`), `from_rsvp`, `to_rsvp`, `from_status`, `to_status`, `source` (`user` \| `timeout` \| `system`), `created_at` | Só inserção: um trigger recusa UPDATE (`ERR_IMMUTABLE`). Linhas `rsvp` preenchem só os campos de RSVP; linhas `readiness`, só os de status. |
| `event_jobs` | `event_id`, `kind` (`alert` \| `timeout`), `run_at`, `state` (`pending` \| `running` \| `done` \| `cancelled` \| `failed`), `attempts`, `last_error`, `locked_at`, `executed_at` | PK `(event_id, kind)`: uma linha por tipo de job. Reagendar muda a linha em vez de criar outra. |
| `push_deliveries` | `id`, `event_id?`, `group_id?`, `user_id` (destinatário), `kind` (`readiness` \| `event_cancelled` \| `event_rescheduled` \| `late_departure` \| `event_invite` \| `friend_request` \| `group_invite`), `dedupe_key`, `subject_user_id?`, `state` (`queued` \| `sending` \| `sent` \| `failed` \| `skipped`), `attempts`, `not_before`, `locked_at`, `tickets` (jsonb), `last_error`, `created_at`, `sent_at`, `receipts_checked_at` | Fila e registro de pushes. Único em `(event_id, user_id, kind, dedupe_key)` com `nulls not distinct`, o que impede push duplicado também sem evento. `event_id` é nulo em `friend_request` e `group_invite`. `dedupe_key`: `alert`, `cancel`, `invite`, `remind:<epoch>` (lembrete do convite, R-27), o epoch do novo horário, `late:<user_id>`, `friend:<user_id>` ou `group:<group_id>`. `subject_user_id`: de quem o push fala (quem saiu atrasado, quem convidou ou quem pediu amizade). |
| `packing_templates`, `event_required_items`, `event_required_checks`, `event_packing_items` (migration 020) | Listas modelo da pessoa; obrigatórios do evento; o que cada um marcou dos obrigatórios; itens pessoais no evento | Ver P16. Excluir a conta apaga as listas e as marcações da pessoa. |

### 5.1 Restrições
- `alert_lead_minutes` entre 5 e 180. `response_timeout_minutes` entre 5 e `alert_lead_minutes`, para o timeout cair antes do início.
- `starts_at` ao criar, ou ao mudar o horário: pelo menos 10 minutos no futuro (checado nas funções).
- `duration_minutes` entre 30 e 1440 (30 min a 24 h). Ao mudar a duração, o novo `ends_at` precisa estar no futuro.
- Título com 1 a 80 caracteres; descrição com até 1000.
- `latitude` e `longitude`: as duas preenchidas ou as duas nulas, dentro das faixas válidas.
- As restrições de `events` e de `profiles.display_name` foram criadas como `NOT VALID`: valem para linhas novas e alteradas, não para as antigas.

## 6. Regras de negócio

| ID | Regra |
|---|---|
| R-01 | Ao criar o evento, o organizador entra com `rsvp = confirmed` e `joined_via = organizer` (trigger `events_add_organizer`). |
| R-02 | O usuário só altera o próprio RSVP e a própria prontidão, sempre pelas funções `set_rsvp`, `join_event` e `set_readiness`. Escrita direta nas tabelas é bloqueada por permissão e por RLS. |
| R-03 | Só o organizador edita ou cancela o evento. |
| R-04 | Criar um evento gera dois jobs: `alert` em `alert_at` e `timeout` em `timeout_at` (trigger `events_schedule_jobs`). |
| R-05 | Se `alert_at` ou `timeout_at` mudarem, o job correspondente volta para `pending` com o novo `run_at` (por trigger, na mesma transação). Rodar o alerta de novo é seguro: só alcança quem ainda tem `readiness` nulo, e o push tem `dedupe_key = 'alert'`, então quem já recebeu não recebe outra vez. Job em execução mantém o estado; ao terminar, `finish_job` vê o `run_at` no futuro e o devolve para `pending`. |
| R-06 | Se `alert_at` já passou na criação ou na edição, o alerta é enviado na próxima execução do worker. |
| R-07 | No alerta, todo participante `confirmed` com `readiness` nulo passa para `pending` (origem `system`) e recebe o push. |
| R-08 | Quem confirma a partir de `alert_at` e antes de `starts_at` entra direto em `pending` e recebe o push na próxima execução do worker. Vale o mesmo `timeout_at` do evento; se ele já passou, a pessoa fica em `pending` sem timeout. |
| R-09 | No timeout, todo participante `confirmed` em `pending` passa para `no_response` (origem `timeout`). Quem já respondeu não é afetado. Quem nunca recebeu o alerta (`readiness` nulo) também não. |
| R-10 | `apply_timeout(event_id)` e `run_alert(event_id)` são idempotentes: chamar duas vezes não gera histórico duplicado nem muda outros status. |
| R-11 | `mark_absent`: `no_response` continua no total ("5 de 8 a caminho, 2 sem resposta"). `remove_from_count`: `no_response` sai do total ("5 de 6 a caminho") e aparece numa seção separada, "Fora da contagem". Quem responde depois do timeout volta para a contagem. |
| R-12 | Cancelar o evento cancela os jobs `pending` e `failed`, descarta os pushes ainda na fila e envia um push de cancelamento a quem confirmou, marcou "talvez" ou ainda não respondeu o convite (exceto o organizador). |
| R-13 | Quem não toca em "Finalizei" continua no último status, mesmo depois de o evento encerrar: o painel mostra "Sem confirmação". Só muda se quem encerra disser que a pessoa chegou bem (R-17). |
| R-14 | `maybe` não recebe o alerta de prontidão e aparece no painel em seção própria. |
| R-15 | Horários aparecem no fuso do perfil de quem está vendo. O horário do evento é guardado em UTC. |
| R-16 | Mudar `starts_at` envia o push "mudança de horário" a confirmados, "talvez" e convidados sem resposta (exceto o organizador). Se o horário mudar de novo antes do envio, só o aviso mais recente vai. |
| R-17 | **Fim do evento.** Encerra no que vier primeiro: (1) ninguém mais está na rua: 30 min depois da última marcação de "Finalizei" ou "Parei no caminho", para dar tempo de corrigir; (2) o organizador ou, em evento de grupo, o dono e os admins do grupo que estão no evento tocam em "Encerrar evento" (só depois de `starts_at`); (3) `ends_at`, 6 h depois do término previsto. **Encerrar não finaliza ninguém:** quem ainda estava na rua fica "Sem confirmação". Quem encerra pode ligar a chave de cada pessoa que sabe que chegou bem; ela passa a `finished` (origem `system`) e aparece como "confirmado por {nome}". Durante o evento, o organizador pode adiar a previsão. |
| R-18 | **Saí atrasado.** Depois de `timeout_at` e até o evento encerrar, qualquer participante (confirmado, talvez, recusado ou sem resposta) pode avisar que saiu para encontrar o grupo: o botão "Saí atrasado" (`depart_late`) confirma a pessoa, marca "A caminho" e gera um push para os outros confirmados, exceto quem marcou "Não vou" (seção 9.1.1). O mesmo aviso sai quando quem respondeu depois do prazo marca "A caminho" pela sheet de status. No máximo um aviso por pessoa por evento. O aviso é descartado se o evento for cancelado ou encerrar antes do envio. |
| R-19 | **Convidar para o evento.** Só o organizador, antes de `starts_at`. Pode escolher um grupo de que é membro ativo (entram todos os membros ativos) e/ou pessoas avulsas, que precisam ser amigas dele ou membros do grupo escolhido. Cada convidado entra com `rsvp = invited` e `joined_via = invite` e recebe um push. Quem já participa (inclusive quem recusou) é ignorado. O primeiro grupo usado fica em `events.group_id`. O link de convite continua valendo para quem não está na lista. |
| R-20 | O push de convite é descartado se a pessoa responder antes do envio, se o evento for cancelado ou se começar. |
| R-21 | **Pedido de amizade.** No máximo 50 pedidos pendentes enviados por pessoa. Um push por par, mesmo se o pedido for cancelado e feito de novo. O push é descartado se o pedido for respondido antes do envio. |
| R-22 | **Papéis no grupo.** Owner: renomeia, apaga o grupo, define admins e passa a posse (vira admin). Admin: convida amigos, gera e troca o link do grupo, renomeia, troca a foto e remove membros comuns. Membro: usa o grupo para convidar a eventos que organiza e pode sair. O owner só sai depois de passar a posse ou apagar o grupo. |
| R-23 | Apagar um grupo não apaga os eventos dele: `events.group_id` fica nulo. |
| R-24 | **Parei no caminho.** Quem saiu e teve um problema encerra a própria participação, com recado opcional, e deixa de segurar o fim do evento. Os outros confirmados (menos quem marcou "Não vou") recebem um push, uma vez por pessoa (9.1.3). A volta para casa não vira "Finalizei" sozinha. |
| R-25 | **Marcar depois do fim.** Por 24 h depois de encerrado, quem ficou "Sem confirmação" ainda marca "Finalizei" ou "Parei no caminho": pelo botão, pela localização ou pelo que estava guardado sem internet. Quem foi confirmado por outra pessoa pode trocar pela própria marcação. Não gera push. |
| R-26 | **Saída do grupo do ponto (migration 022).** Depois de "No ponto", com a marcação automática ligada e o evento com pino, o celular vigia uma cerca de **1 km** em volta do ponto e, ao sair dela, chama `mark_left_point` (só a saída vai ao servidor, nunca a posição). O grupo conta como saído no que vier primeiro: (1) o organizador ou o dono/admin do grupo que está no evento, **confirmado** e que chegou no ponto, sai da cerca; (2) ele toca em "Grupo saiu" (a partir de `alert_at`); (3) sem eles, pelo menos metade de quem chegou saiu, com mínimo de 2. Depois disso **a saída dos outros não é mais registrada** e o app para de vigiar. Na hora, os confirmados que **ainda não chegaram** (`pending`, `preparing`, `on_the_way`, `no_response`, sem "Parei no caminho") recebem `group_departed` (9.1.4); quem chega no ponto depois recebe `group_departed_late`, "O grupo saiu há 10 min". A saída não muda o status de ninguém. Evento cancelado ou encerrado não registra saída e descarta os avisos na fila. Desfazer uma saída marcada por engano fica para depois. |
| R-27 | **Lembrar o convite (migration 025).** Quem ainda não respondeu (`rsvp = invited`) pode ser lembrado pelo organizador e, em evento de grupo, pelo dono e pelos admins do grupo (os mesmos de `can_decide_polls`), uma pessoa ou todas de uma vez, só antes do início e com o evento não cancelado. O lembrete é o mesmo push `event_invite`, com os botões Vou, Talvez e Não vou, e título "{quem lembrou} está esperando sua resposta". Limites: 1 h desde o convite ou o último lembrete, e no máximo 3 lembretes por pessoa por evento. Quem responde antes do envio não recebe (a fila já descarta). |
| R-28 | **Aviso de respostas ao convite (migration 026).** Quando alguém responde Vou, Talvez ou Não vou (pelo app, pelo link ou pelos botões da notificação), recebem um push o organizador e, em evento de grupo, o dono e os admins do grupo que estão no evento (`can_decide_polls`), menos quem respondeu. Respostas em sequência viram um push só: o primeiro espera 2 min e as seguintes entram nele (a última resposta de cada pessoa vale). Só até o início do evento. Não sai para quem desligou "Respostas aos meus eventos" no Perfil (`profiles.notify_rsvp_updates`, ligada por padrão) nem para quem silenciou o evento no sino do painel. Mudanças feitas pelo sistema, como na exclusão de conta, não avisam. |

## 7. API (funções Postgres chamadas por RPC no Supabase)

Todas são `security definer` com `search_path` fixo. As funções do app checam o usuário (`auth.uid()`) e recusam conta excluída. Os erros usam SQLSTATE `P0001` e mensagem `ERR_<CODIGO>`.

Erros comuns a todas as funções do app: `ERR_NOT_AUTHENTICATED`, `ERR_ACCOUNT_DELETED`.

### 7.1 Funções do app

| Função | Quem chama | O que faz | Erros |
|---|---|---|---|
| `create_event(p_title, p_starts_at, p_location_name?, p_latitude?, p_longitude?, p_alert_lead_minutes = 30, p_response_timeout_minutes = 15, p_timeout_policy = 'mark_absent', p_description?, p_duration_minutes = 360, p_end_mode = 'auto')` → `events` | `authenticated` | Cria o evento; os triggers incluem o organizador e os 2 jobs. | `ERR_INVALID_TITLE`, `ERR_INVALID_TIME`, `ERR_INVALID_WINDOW`, `ERR_INVALID_LOCATION`, `ERR_INVALID_DURATION` |
| `update_event(p_event, p_patch jsonb)` → `events` | organizador | `p_patch` traz só os campos a mudar: `title`, `description`, `starts_at`, `location_name`, `latitude`, `longitude`, `alert_lead_minutes`, `response_timeout_minutes`, `timeout_policy`, `duration_minutes` (`end_mode` é aceito e ignorado). `null` explícito limpa `description`, `location_name`, `latitude` e `longitude`. Depois de `starts_at`, só `duration_minutes` pode mudar (adiar a previsão). Reagenda os jobs (R-05) e avisa mudança de horário (R-16). | `ERR_INVALID_FIELD`, `ERR_NOT_ORGANIZER`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_ENDED`, `ERR_EVENT_PAST`, mais os de `create_event` |
| `cancel_event(p_event)` | organizador | R-12. Idempotente. Não cancela evento encerrado. | `ERR_NOT_ORGANIZER`, `ERR_EVENT_ENDED` |
| `finish_event(p_event, p_arrived uuid[] = '{}')` | organizador; dono ou admin do grupo que está no evento | R-17. `p_arrived`: de quem ele sabe que chegou bem. Idempotente. | `ERR_NOT_ORGANIZER`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_NOT_STARTED` |
| `stop_participation(p_event, p_note?)` | participante | "Parei no caminho" (R-24). Chamar de novo só troca o recado. | `ERR_NOT_PARTICIPANT`, `ERR_NOT_CONFIRMED`, `ERR_EVENT_CANCELLED`, `ERR_WINDOW_CLOSED`, `ERR_INVALID_TRANSITION`, `ERR_INVALID_INPUT` (recado com mais de 140) |
| `get_invite(p_invite_code)` → linha | `anon` e `authenticated` | Título, descrição, horário, local, nome e foto do organizador, `is_cancelled`, `is_past` (já começou), `is_ended`, `ends_at` (quando encerrou ou o prazo máximo), `end_mode` (sem efeito) e `duration_minutes`. Não expõe os participantes. `event_id` e `my_rsvp` só vêm preenchidos para quem já participa. | `ERR_INVITE_NOT_FOUND` |
| `join_event(p_invite_code, p_rsvp = 'confirmed')` → `uuid` | `authenticated` | Cria a participação (`joined_via = link`) se não existir e aplica o RSVP. Devolve o `event_id`. | `ERR_INVALID_RSVP`, `ERR_INVITE_NOT_FOUND`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_PAST` |
| `set_rsvp(p_event, p_rsvp)` | participante | Altera o RSVP, grava o histórico e aplica R-08. | `ERR_INVALID_RSVP`, `ERR_NOT_PARTICIPANT`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_PAST` |
| `set_readiness(p_event, p_status, p_distance_km?)` | participante | Altera a prontidão (seção 4.2), grava o histórico, desfaz "Parei no caminho" e aplica R-18. Depois do fim, segue a R-25. | `ERR_INVALID_TRANSITION`, `ERR_NOT_PARTICIPANT`, `ERR_NOT_CONFIRMED`, `ERR_EVENT_CANCELLED`, `ERR_WINDOW_CLOSED`, `ERR_INVALID_DISTANCE` |
| `depart_late(p_event)` | participante | Botão "Saí atrasado" (R-18): confirma a pessoa se preciso (sem push de prontidão), marca "A caminho" e avisa os confirmados. | `ERR_NOT_PARTICIPANT`, `ERR_EVENT_CANCELLED`, `ERR_WINDOW_CLOSED`, `ERR_TOO_EARLY` (antes de `timeout_at`: usar `set_readiness`), `ERR_INVALID_TRANSITION` (já está no ponto ou finalizou) |
| `mark_left_point(p_event)` → `boolean` | participante | Saiu da cerca de 1 km do ponto (R-26). Grava `left_point_at`, vê se o grupo saiu e avisa quem não chegou. Devolve `false`, sem erro, se o grupo já saiu ou se a pessoa não está "No ponto". | `ERR_NOT_PARTICIPANT`, `ERR_EVENT_CANCELLED`, `ERR_WINDOW_CLOSED` |
| `mark_group_departed(p_event)` | organizador; dono ou admin do grupo que está no evento, confirmado | Botão "Grupo saiu" (R-26), para quando o GPS não pega. Se o grupo já saiu, não faz nada. | `ERR_NOT_ORGANIZER`, `ERR_EVENT_CANCELLED`, `ERR_WINDOW_CLOSED`, `ERR_TOO_EARLY` (antes de `alert_at`) |
| `set_event_hidden(p_event, p_hidden = true)` | participante | Tira o evento da minha lista (ou devolve). Não apaga nada nem muda o histórico dos outros (migration 011). | `ERR_NOT_PARTICIPANT` |
| `register_push_token(p_token, p_platform)` | `authenticated` | Upsert do token. Se o aparelho trocar de conta, o token passa para o novo usuário. | `ERR_INVALID_TOKEN` |
| `unregister_push_token(p_token)` | `authenticated` | Desativa o token. Chamar ao sair da conta. | — |
| `delete_my_account()` | `authenticated` | Seção 10.3 | — |
| `invite_to_event(p_event, p_users uuid[] = '{}', p_group?)` → `int` | organizador | R-19. Devolve quantos foram convidados. | `ERR_NOT_ORGANIZER`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_PAST`, `ERR_GROUP_NOT_FOUND`, `ERR_NOT_FRIEND`, `ERR_TOO_MANY` (mais de 200 avulsos) |
| `remind_invite(p_event, p_user?)` → `int` | organizador, dono e admins do grupo | R-27. Sem `p_user`, lembra todos que não responderam; quem está no intervalo de 1 h ou já teve 3 lembretes é pulado. Devolve quantos lembretes entraram na fila. | `ERR_NOT_ALLOWED`, `ERR_EVENT_CANCELLED`, `ERR_EVENT_PAST`, `ERR_NOT_INVITED` |
| `invite_reminders(p_event)` → linhas | organizador, dono e admins do grupo (os outros recebem vazio) | De quem não respondeu: `user_id`, `last_sent_at` (convite ou último lembrete), `reminders` e `next_at` (quando dá para lembrar de novo; nulo depois do 3º). | — |
| `note_arrival_check(p_event, p_meters, p_accuracy, p_auto_on, p_background, p_had_fence)` → `void` | participante "No ponto" | Migration 027, diagnóstico. O app chama quando a pessoa marca "No ponto" na mão: distância até o pino em metros (arredondada para 10 m, nunca a posição), precisão do GPS, se a marcação automática estava ligada, se havia permissão "o tempo todo" e se a cerca existia no celular. Uma linha por pessoa e evento em `arrival_checks`, sem leitura pelo app (RLS sem políticas). Sem estar "No ponto", não grava. | `ERR_NOT_ALLOWED` |

#### 7.1.1 Amigos

| Função | Quem chama | O que faz | Erros |
|---|---|---|---|
| `send_friend_request(p_user)` → `friendship_state` | `authenticated` | Envia o pedido (R-21). Se a outra pessoa já tinha pedido, aceita na hora. Devolve `pending` ou `accepted`. | `ERR_INVALID_USER` (a si mesmo), `ERR_USER_NOT_FOUND`, `ERR_TOO_MANY_REQUESTS` |
| `respond_friend_request(p_user, p_accept)` | quem recebeu | Aceita ou recusa (recusar apaga o pedido). | `ERR_REQUEST_NOT_FOUND` |
| `remove_friend(p_user)` | `authenticated` | Desfaz a amizade, cancela o pedido enviado ou recusa o recebido. Idempotente. | — |
| `list_friends()` → linhas | `authenticated` | `user_id`, `display_name`, `avatar_url`, `state` (`friend` \| `incoming` \| `outgoing`), `since`. | — |
| `list_friend_suggestions(p_limit = 30)` → linhas | `authenticated` | Quem confirmou ou marcou "talvez" em eventos não cancelados em que eu também estava, sem amizade nem pedido entre nós. Mais recentes primeiro (máximo 100). | — |
| `find_user_by_email(p_email)` → linhas | `authenticated` | E-mail exato e confirmado, sem diferenciar maiúsculas. Devolve `user_id`, nome, foto e `friendship` (`friend` \| `incoming` \| `outgoing` \| nulo). Não acha a si mesmo nem conta excluída. | `ERR_INVALID_EMAIL` |
| `get_my_friend_code()` → `text` | `authenticated` | Código do meu link de amizade (12 caracteres), criado na primeira chamada. | — |
| `reset_friend_code()` → `text` | `authenticated` | Troca o código; links já enviados deixam de valer. | — |
| `get_friend_invite(p_code)` → linha | `anon` e `authenticated` | Nome e foto do dono do link, `is_me` e `is_friend`. Não devolve o id. | `ERR_FRIEND_CODE_NOT_FOUND` |
| `add_friend_by_code(p_code)` → `uuid` | `authenticated` | Vira amigo do dono do link na hora (seção 4.4). Devolve o id dele. | `ERR_FRIEND_CODE_NOT_FOUND`, `ERR_INVALID_USER` (o próprio link) |

#### 7.1.2 Grupos

Quem não é membro ativo recebe `ERR_GROUP_NOT_FOUND`, para não revelar que o grupo existe.

| Função | Quem chama | O que faz | Erros |
|---|---|---|---|
| `create_group(p_name, p_members uuid[] = '{}')` → `groups` | `authenticated` | Cria o grupo com quem criou como owner e convida os amigos de `p_members`. | `ERR_INVALID_NAME`, `ERR_NOT_FRIEND`, `ERR_TOO_MANY`, `ERR_GROUP_FULL` |
| `rename_group(p_group, p_name)` | owner, admin | Renomeia. | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_ADMIN`, `ERR_INVALID_NAME` |
| `delete_group(p_group)` | owner | Apaga o grupo (R-23). | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_OWNER` |
| `invite_to_group(p_group, p_users uuid[])` → `int` | owner, admin | Convida amigos de quem chama (seção 4.5). Quem já está no grupo é ignorado. Devolve quantos foram convidados. | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_ADMIN`, `ERR_NOT_FRIEND`, `ERR_TOO_MANY`, `ERR_GROUP_FULL` |
| `respond_group_invite(p_group, p_accept)` | convidado | Aceita (vira membro ativo) ou recusa (apaga o convite). | `ERR_GROUP_NOT_FOUND` |
| `leave_group(p_group)` | membro | Sai do grupo (ou recusa o convite). Se for o dono, a posse passa para o admin mais antigo, senão para o membro mais antigo; sem ninguém ativo, o grupo é apagado (migration 010). Devolve `left`, `handed_over` ou `deleted`. Idempotente. | — |
| `remove_group_member(p_group, p_user)` | owner, admin | Owner remove qualquer um; admin, só membros comuns e convites. | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_ADMIN`, `ERR_INVALID_USER` (a si mesmo: usar `leave_group`) |
| `set_group_photo(p_group, p_path)` | owner, admin | Troca a foto do grupo; nulo remove. O caminho precisa ser da pasta do próprio grupo (10.2). | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_ADMIN`, `ERR_INVALID_INPUT` |
| `set_group_role(p_group, p_user, p_role)` | owner | `admin` ou `member` muda o papel; `owner` passa a posse e quem chamou vira admin. O alvo precisa ser membro ativo. | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_OWNER`, `ERR_INVALID_ROLE`, `ERR_INVALID_USER` |
| `get_group_invite_link(p_group)` → `text` | owner, admin | Código do link do grupo, criado na primeira chamada. | `ERR_GROUP_NOT_FOUND`, `ERR_NOT_GROUP_ADMIN` |
| `reset_group_invite_link(p_group)` → `text` | owner, admin | Troca o código; links já enviados deixam de valer. | os mesmos |
| `get_group_invite(p_code)` → linha | `anon` e `authenticated` | Nome e foto do grupo (`group_photo_path`), nome e foto do owner, quantos membros ativos e `is_member`. Não lista os membros. | `ERR_GROUP_INVITE_NOT_FOUND` |
| `join_group(p_code)` → `uuid` | `authenticated` | Entra como membro ativo (ou aceita o convite pendente). Devolve o id do grupo. | `ERR_GROUP_INVITE_NOT_FOUND`, `ERR_GROUP_FULL` |

#### 7.1.3 Leitura de grupos
O app lê `groups` e `group_members` com join em `profiles` via PostgREST, filtrado por RLS (seção 10.2).

### 7.2 Funções do worker (só `service_role`)

| Função | O que faz |
|---|---|
| `claim_due_jobs(p_limit = 50)` → `event_jobs[]` | Devolve à fila os jobs `running` travados há mais de 5 minutos (ou marca `failed`, se já tiverem 5 tentativas). Depois pega os jobs `pending` vencidos com `FOR UPDATE SKIP LOCKED`, marca como `running` e soma 1 em `attempts`. |
| `run_alert(p_event)` → `int` | R-07: põe em `pending` e enfileira o push. Devolve quantos participantes mudaram. Não faz nada se o evento estiver cancelado. |
| `apply_timeout(p_event)` → `int` | R-09. Não faz nada antes de `timeout_at` nem se o evento estiver cancelado. |
| `finish_job(p_event, p_kind, p_error?)` | Sem erro: `done` (ou `pending`, se o job foi reagendado durante a execução). Com erro: volta para `pending` com `run_at = now() + 2^attempts min`; depois de 5 tentativas, `failed`. |
| `run_event_closing()` → `int` | R-17: encerra os eventos que terminaram e, no término previsto, enfileira "Já finalizou?" para quem está na rua, uma vez por previsão. Devolve quantos eventos mudaram. |
| `claim_push_batch(p_limit = 100)` → linhas | Descarta pushes vencidos (prontidão ou convite depois do início ou de evento cancelado; "saiu atrasado", "Já finalizou?" e "parou no caminho" de evento cancelado; qualquer um depois de o evento encerrar), já respondidos (convite de evento, pedido de amizade, convite de grupo, "Já finalizou?" de quem já terminou e "parou no caminho" de quem voltou atrás) e de quem não tem aparelho ativo. Depois pega os da fila e devolve `delivery_id`, `event_id` (nulo nos pushes sociais), `user_id`, `kind`, `event_title`, `starts_at`, `timeout_at`, `timezone`, `tokens[]`, `subject_name` (quem saiu, quem convidou ou quem pediu amizade), `group_id` e `group_name`. |
| `complete_push(p_delivery, p_tickets, p_error?)` | Sem erro: `sent` com os tickets (`[{ token, ticket_id }]`). Com erro: volta para a fila depois de `2^attempts` min; depois de 5 tentativas, `failed`. |

### 7.3 Leitura
- O painel lê `event_participants` com join em `profiles` (nome e foto) via PostgREST, filtrado por RLS.
- O resumo é calculado no cliente a partir da lista. Se a lista ficar grande, crie a view `event_summary`.
- A tela Início lê `events` com join em `event_participants`, filtrado por RLS.

### 7.4 Realtime
- `event_participants` e `events` estão na publicação `supabase_realtime`.
- O app assina `postgres_changes` em `event_participants` com o filtro `event_id=eq.<id>` e em `events` com `id=eq.<id>`.
- Ao reconectar, recarrega a lista inteira, sem depender só dos eventos recebidos.

## 8. Jobs: alerta, timeout e envio de push

**Arquitetura:** `pg_cron` executa a cada minuto e chama, via `pg_net`, a Edge Function `dispatch-jobs`, que usa a chave `service_role` (migration `006`, função `private.call_edge_function`). A chamada leva o cabeçalho `x-cron-secret`; a função compara com o segredo `CRON_SECRET` e responde 401 se não bater. A URL do projeto e o segredo ficam no Vault (`ponto_project_url`, `ponto_cron_secret`), gravados por `supabase/scripts/configurar-cron.ps1`. As funções são publicadas com `--no-verify-jwt`.

Fluxo da `dispatch-jobs`:
1. `claim_due_jobs(50)`.
2. Para cada job:
   - **alert:** `run_alert(event_id)`;
   - **timeout:** `apply_timeout(event_id)`;
   - depois, `finish_job(event_id, kind, erro_ou_null)`.
3. `run_poll_tasks()` (votações, P17) e `run_event_closing()` (R-17). Um erro em um deles vai para o log e não impede os pushes.
4. `claim_push_batch(100)`: monta as mensagens (seção 9) no fuso de cada destinatário, envia pelo Expo Push API em lotes de até 100 e chama `complete_push` para cada entrega.
5. Repete o passo 4 enquanto vierem entregas, até um limite de tempo por execução.

O alerta e o timeout só mexem no banco. O envio fica todo na fila `push_deliveries`, com suas próprias tentativas. Por isso uma falha no Expo não faz o alerta rodar de novo.

**Atraso máximo esperado:** cerca de 60 s, por causa do cron de 1 minuto. Isso vale também para o push de quem confirma depois do alerta (R-08). Se for pouco preciso, avaliar agendamento por segundos depois.

**Push duplicado:** se o worker cair entre enviar e chamar `complete_push`, a entrega volta para a fila depois de 5 minutos e pode ser reenviada. Risco aceito.

**Recibos de push:** um segundo cron, a cada 15 minutos, lê as entregas `sent` com `receipts_checked_at` nulo, consulta os recibos do Expo, grava `receipts_checked_at` e marca `device_tokens.active = false` para os tokens com `DeviceNotRegistered`. Faz isso por escrita direta com `service_role`.

## 9. Notificações

### 9.1 Push de prontidão
- **Título:** `{título do evento} às {HH:mm}`
- **Corpo:** `Como você está? Responda até {HH:mm do timeout}.`
- **Categoria:** `readiness`, com 3 ações: **Me preparando**, **A caminho**, **Não vou**. O Android mostra no máximo 3 botões; **No ponto** fica no app, que abre ao tocar no corpo da notificação.
- **Dados:** `{ event_id, kind: "readiness" }`
- **Android:** canal `readiness` com importância alta, e envio com `priority: high`. O push vai só com dados (título e corpo dentro de `data`), e o app monta a notificação local com a categoria. Um push com título seria desenhado pelo sistema com o app fechado, sem os botões.
- **iOS:** `interruptionLevel: time-sensitive`, que exige a capacidade *Time Sensitive Notifications* no App ID.

Para quem confirmou depois do timeout (R-08), o corpo não cita o prazo: `Como você está?`.

### 9.1.1 Push "saiu atrasado" (R-18)
Quando alguém toca em "Saí atrasado", ou quando quem respondeu depois do prazo marca "A caminho", os outros confirmados recebem um aviso. Assim o grupo combina se encontra a pessoa no caminho ou espera em algum lugar. Vale até o evento encerrar (R-17), mesmo com o pedal já em andamento.
- **Título:** `{nome} saiu atrasado`
- **Corpo:** `{título do evento}: {nome} está a caminho. Combinem onde se encontrar.`
- **Dados:** `{ event_id, kind: "late_departure", user_id: <quem saiu> }`. O toque abre o painel do evento.
- Sem botões de ação. Prioridade normal (sem *time-sensitive*).

### 9.1.2 Aviso do grupo (`status_update`, migration 009)
Quando alguém marca o próprio status (Me preparando, A caminho, No ponto ou Não vou), os outros confirmados e "talvez" do evento recebem um aviso, para não precisarem ficar olhando o painel. Quem marcou "Não vou" não recebe.
- **Título:** `{nome} está se preparando` / `está a caminho` / `chegou no ponto` / `não vai mais`. Desde a 027, a chegada diz o lugar do ponto quando o evento tem: `{nome} chegou no ponto: {location_name}` (o título do evento continua no corpo).
- **Corpo:** `{título do evento} · 1 no ponto, 3 a caminho, 2 se preparando` (resumo dos confirmados na hora do envio; omite os zeros).
- **Dados:** `{ event_id, kind: "status_update" }`. O toque abre o painel do evento.
- **Sem spam:** cada pessoa gera no máximo um aviso por status por evento. No envio, descarta o aviso se a pessoa já mudou de status de novo, se existe um mais novo do mesmo evento para quem recebe (vai só o mais novo, com o resumo atual) ou se é o "A caminho" de quem já gerou o "saiu atrasado" (9.1.1).
- **Android:** vai só com dados; o app mostra no canal `group` ("Avisos do grupo", importância padrão) com o identificador `grupo-{event_id}`. Cada aviso novo substitui o anterior do mesmo evento, em vez de empilhar.
- **Quem não quer receber:** a chave "Avisos do grupo" no Perfil (`profiles.notify_group_updates`, ligada por padrão) vale para todos os eventos; o sino no painel (`set_event_muted`, coluna `event_participants.muted`) silencia um evento só. Os dois são conferidos de novo no envio.
- Só mudanças feitas pela própria pessoa (`readiness_source = user`) geram aviso; o timeout (`no_response`) não.

### 9.1.3 Fim do evento (migration 021)
**"Já finalizou?"** (`finish_check`): no término previsto, só para quem ainda está na rua. Se a previsão for adiada, pergunta de novo no novo horário.
- **Título:** `Já finalizou?`
- **Corpo:** `{título do evento}: passou do horário previsto. Avise o grupo se você já voltou.`
- **Botões:** **Finalizei** (grava sem abrir o app, com a fila offline) e **Ainda não** (só tira o aviso). Por causa deles, no Android vai só com dados (9.1).

**"Parou no caminho"** (`participant_stopped`, R-24): para os outros confirmados, menos quem marcou "Não vou". Prioridade alta.
- **Título:** `{nome} parou no caminho`
- **Corpo:** `{título do evento}: "{recado}"` ou, sem recado, `{título do evento}: não vai continuar.`

Nos dois, o toque abre o painel.

### 9.1.4 Saída do grupo (migration 022, R-26)
**"O grupo saiu"** (`group_departed`): na hora da saída, para os confirmados que ainda não chegaram. Prioridade alta e *time-sensitive* no iOS. É descartado se a pessoa chegar, desistir ou parar antes do envio (quem chegou recebe o próximo).
- **Título:** `{nome} saiu do ponto com o grupo` (líder) ou `O grupo saiu do ponto` (regra da metade)
- **Corpo:** `{título do evento}: o grupo saiu às {HH:mm}. Combine onde encontrar no caminho.`

**"Chegou depois"** (`group_departed_late`): para quem marca "No ponto" (na mão ou pela cerca) depois da saída. Uma vez por pessoa. Prioridade alta.
- **Título:** `O grupo saiu há {tempo}`, calculado no envio: `agora há pouco`, `há 10 min`, `há 1 h 5 min`
- **Corpo:** `{título do evento}: saiu do ponto às {HH:mm}. Combine onde encontrar no caminho.`

Sem botões; o toque abre o painel, que mostra a faixa "O grupo saiu do ponto às {HH:mm}".

### 9.2 Tratamento da ação
- A ação chama `set_readiness` com a sessão guardada no aparelho (SecureStore) e renova o token se precisar.
- Se falhar (sem rede ou sessão expirada), o app abre direto no painel do evento com a sheet de status aberta.
- **Plano B** (se a prova de conceito mostrar que ações com o app fechado não funcionam bem no iOS): ações com `opensAppToForeground: true`, ou só o toque na notificação, abrindo o painel.

### 9.3 Outros pushes do MVP
**Lembrete do convite (R-27, migration 025):** quem lidera o evento manda de novo o `event_invite` para quem não respondeu, com `payload` `{"reminder": true}`; `claim_push_batch` repassa o `reminder` e o worker troca só o título. Como é o mesmo tipo de push, a fila já descarta o lembrete de quem respondeu antes do envio ou de evento que começou ou foi cancelado, e os botões funcionam em qualquer versão do app.

Cancelamento do evento (R-12, `event_cancelled`) e mudança de horário (R-16, `event_rescheduled`), os dois para confirmados, "talvez" e convidados sem resposta. "Saiu atrasado" (R-18, `late_departure`), só para confirmados. Aviso do grupo (`status_update`, 9.1.2), para confirmados e "talvez". Saída do grupo (`group_departed` e `group_departed_late`, 9.1.4), só para confirmados que não chegaram.

Prioridade normal. Destes, só o convite (`event_invite`) tem botões: **Vou**, **Talvez** e **Não vou** (categoria `invite`, canal Android `invites`), que gravam o RSVP sem abrir o app; no Android ele vai só com dados, como o de prontidão (9.1). Textos montados em `supabase/functions/_shared/mensagens.ts`, no fuso de quem recebe:

| `kind` | Título | Corpo | Dados (o toque abre) |
|---|---|---|---|
| `event_cancelled` | `{título do evento} foi cancelado` | `O encontro de {dia} às {HH:mm} não vai mais acontecer.` | `{ event_id, kind }`: painel do evento (T8) |
| `event_rescheduled` | `{título do evento}: novo horário` | `Agora é {dia} às {HH:mm}.` | `{ event_id, kind }`: painel do evento (T8) |
| `event_invite` | `{quem convidou} convidou você` | `{título do evento}, {dia} às {HH:mm}. Você vai?` | `{ event_id, kind }`: painel do evento, com a resposta ao convite (T7/T8) |
| `event_invite` (lembrete, R-27) | `{quem lembrou} está esperando sua resposta` | igual ao convite | igual ao convite; `dedupe_key` `remind:<epoch>` e `payload` `{"reminder": true}` |
| `rsvp_update` (R-28) | uma resposta: `{nome} vai` / `talvez vá` / `não vai`; várias: `{título}: {n} respostas` | uma: `{título} · 3 vão, 1 talvez, 1 não vai, 2 sem resposta`; várias: `Ana e Bruno vão; Caio não vai. Agora: …` | `{ kind, event_id }`: painel do evento. Canal Android `group`. |
| `friend_request` | `{nome} quer ser seu amigo` | `Aceite para convidar um ao outro para os encontros.` | `{ kind }`: aba Pedidos da tela Amigos (T12) |
| `group_invite` | `{quem convidou} chamou você para um grupo` | `{nome do grupo}` | `{ kind, group_id }`: tela do grupo (T13) |
| `emergency_view` | `{quem abriu} abriu seus dados de emergência` | `{título}` | `{ kind, event_id }`: Perfil → Dados de emergência. Um por quem abriu, por evento; vale até 2 h depois do fim. |
| `required_added` | `Novo item obrigatório: {itens}` | `{título} · já está na sua lista do que levar` | `{ kind, event_id }`: lista do evento (P16) |

## 10. Autenticação, contas e privacidade

### 10.1 Login
- Supabase Auth com Google (nativo no Android e no iOS) e e-mail/senha com confirmação de e-mail e recuperação de senha.
- **Feito (dez/2026):** e-mail e senha, confirmação e "Esqueci a senha". **Google no Android feito na 0.3.0 (18/12/2026)**; falta o iOS.
- **Google no Android (0.3.0).** Login nativo: a janela de contas do próprio celular, sem navegador. Biblioteca `@react-native-google-signin/google-signin`; o celular entrega um ID token e o app chama `signInWithIdToken({ provider: 'google' })` (`src/google.ts`). O app sempre mostra a escolha de conta, mesmo se a pessoa já entrou antes, e esquece a conta Google ao sair do Ponto ou excluir a conta. O botão só aparece no Android.
  - **Tela de entrar (T1/T2):** campos, botão **Entrar**, link **Esqueci minha senha**, botão **Entrar com Google** (com o "G" colorido) e **Criar conta**. Criando conta, o botão vira "Criar conta com Google"; na recuperação de senha, some.
  - **Perfil:** "Conectar Google" liga uma conta Google à conta aberta (`linkIdentity`, precisa de "Allow manual linking" ligado no Supabase). Se a conta Google já for de outra conta do Ponto, avisa "Essa conta Google já está ligada a outra conta do Ponto". Quem entrou só com o Google não tem senha: o botão vira "Criar senha", que abre `nova-senha` sem pedir a senha atual e marca `tem_senha` nos metadados do usuário.
  - **Mesmo e-mail:** quem já tinha conta com e-mail e senha e entra com o Google do mesmo e-mail cai na conta de sempre (vínculo automático do Supabase, com e-mail verificado nas duas).
  - **Foto:** conta nova criada com o Google já vem com a foto (gatilho `handle_new_user`, que lê `avatar_url` ou `picture`). Quem já tinha conta fica com a foto do Google ao entrar com ele ou ao conectar, **só se o perfil estiver sem foto**; uma foto escolhida no Ponto nunca é trocada. Se a pessoa apagar a foto e entrar de novo com o Google, a do Google volta.
  - **Erros:** cancelar não mostra nada. Sem Google Play Services: "Este celular não tem o Google Play Services atualizado". Configuração errada (DEVELOPER_ERROR, código 10, Client ID ou SHA-1): "O login com Google não está configurado neste app". Nos dois casos, a pessoa entra com e-mail e senha.
  - **Configuração:** projeto `br-com-ponto-app` no Google Cloud/Firebase. Dois Client IDs OAuth: o **Web** (vai no app, em `GOOGLE_WEB_CLIENT_ID`, e no Supabase em Authentication → Providers → Google, com o secret) e o **Android** (pacote `br.com.ponto.app` e o SHA-1 da chave de assinatura do EAS). O Client ID não é segredo. Enquanto a tela de consentimento estiver em **Teste**, só entram as contas cadastradas em "Usuários de teste"; para abrir a todos, publicar a tela de consentimento (só pede nome, e-mail e foto, sem revisão do Google).
  - **Para a Play Store:** a loja assina o app com outra chave; será preciso um segundo Client ID Android com o SHA-1 da assinatura da Play (Play Console → Integridade do app).
  - **iOS (a fazer):** a App Store exige "Sign in with Apple" quando o app oferece login com Google.
- **Links do e-mail:** voltam para o app em `ponto://entrar` (o **Site URL** em Authentication → URL Configuration). O app usa PKCE: o link traz um código que só loga no celular em que foi pedido, nunca a sessão pronta. Em outro aparelho, a confirmação vale e a pessoa entra com a senha; a recuperação precisa ser pedida de novo. A recuperação volta com `?recuperar=1` e abre `nova-senha`, que só abre por esse caminho.
- Vínculo manual de identidades no Perfil ("Conectar Google" e "Criar senha"), feito na 0.3.0.
- **Vínculo automático** só para e-mails verificados nas duas identidades. Esse é o comportamento padrão do Supabase; confirme que a confirmação de e-mail está obrigatória.

### 10.2 Permissões e RLS
| Tabela | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `profiles` | o próprio perfil e os de quem divide um evento ou um grupo comigo, ou tem amizade ou pedido de amizade comigo | UPDATE só do próprio perfil e só nas colunas `display_name`, `avatar_url` e `timezone` |
| `friendships` | as linhas em que sou uma das duas pessoas | só pelas funções |
| `groups` | membros ativos e convidados | só pelas funções |
| `group_members` | a própria linha; todas as linhas do grupo para membros ativos | só pelas funções |
| `storage.objects`, bucket `fotos` (migration 019) | leitura pela URL pública, com nome sorteado (o convite mostra a foto sem login); listar, só a própria pasta | gravar e apagar: em `pessoas/<id>/`, só a própria pessoa; em `grupos/<id>/`, owner e admin. Só JPEG, até 1 MB |
| Listas do que levar (migration 020) | `packing_templates`, `event_packing_items` e `event_required_checks`: só a própria pessoa. `event_required_items`: quem está no evento; o convite (`get_invite`) também mostra. Escrita só por função (`save_packing_template`, `delete_packing_template`, `set_required_items`, `add_packing_items`, `remove_packing_items`, `set_packing_checked`) |
| `friend_codes`, `group_invite_codes` | ninguém pelo cliente | só pelas funções |
| `events` | organizador e participantes | só pelas funções |
| `event_participants` | participantes do mesmo evento | só pelas funções |
| `event_status_log` | participantes do mesmo evento | só pelas funções; UPDATE bloqueado por trigger para todos |
| `emergency_info` | só o dono | só pelas funções (`set_emergency_info`, `delete_emergency_info`) |
| `emergency_access_log` | só o dono dos dados | só pelas funções |
| `event_jobs`, `push_deliveries`, `device_tokens`, `external_connection_tokens` | ninguém pelo cliente (só `service_role`) | só `service_role` (`device_tokens`: pelas funções) |

Detalhes:
- `anon` e `authenticated` não têm INSERT, UPDATE, DELETE nem TRUNCATE nessas tabelas: o bloqueio não depende só da RLS.
- No Supabase, toda função nova em `public` nasce executável por `anon` e `authenticated`. A `003` revoga isso e libera uma a uma. **Toda migration futura que criar função precisa fazer o mesmo.**
- Funções internas ficam no schema `private`, que o PostgREST não expõe.

### 10.2.1 Dados de emergência (migration 012)
Cada pessoa pode guardar até 3 contatos (nome, telefone, parentesco) e, se quiser, dados de saúde: tipo sanguíneo, alergias, remédios de uso contínuo, plano de saúde e observações. Dado de saúde é sensível (LGPD art. 11): tudo é opcional e a pessoa escolhe com quem compartilha (`share_with`):
- `confirmed` (padrão): quem confirmou presença no mesmo evento, e o organizador;
- `organizer`: só o organizador do evento;
- `nobody`: ninguém.

Outra pessoa só lê pelo `get_emergency_info(p_event, p_user)`, que exige: evento não cancelado; do `alert_at` até 2 h depois do fim (`finished_at`, ou `ends_at` enquanto o evento não encerrar); a pessoa confirmada no evento; e quem pede atendendo à escolha dela. Fora disso: `ERR_EMERGENCY_UNAVAILABLE`, sem dizer se a pessoa tem dados. Cada abertura fica em `emergency_access_log` (a pessoa vê em "Quem abriu") e gera um push `emergency_view` por quem abriu, por evento. `list_emergency_available(p_event)` diz quem eu posso abrir agora, sem registrar. Excluir a conta apaga os dados e o registro.

### 10.3 Exclusão de conta (LGPD)
Em duas etapas, pela Edge Function `delete-account`:
1. Chama `delete_my_account()` com o JWT do usuário. A função:
   - cancela os eventos que a pessoa organiza e que ainda não começaram (com push de cancelamento);
   - marca "Recusado" nos eventos futuros de outras pessoas;
   - passa a posse dos grupos que ela é dona para o admin mais antigo (senão, para o membro mais antigo; sem ninguém, apaga o grupo) e a tira de todos os grupos;
   - apaga amizades, pedidos de amizade e o código de amizade;
   - apaga os dados de emergência e o registro de quem os abriu (trigger da 012);
   - descarta os pushes na fila para ela e sobre ela;
   - apaga os tokens de push e as conexões externas;
   - troca o nome por "Participante removido", apaga a foto e grava `deleted_at`.
2. Apaga do Storage a foto da pessoa e a dos grupos que foram apagados junto.
3. Se der certo, chama `auth.admin.deleteUser(uid)` com a chave `service_role`.

O histórico de status e as participações passadas são mantidos, ligados ao perfil anonimizado. Como o JWT continua válido até expirar, as funções do app recusam conta com `deleted_at` (`ERR_ACCOUNT_DELETED`).

## 11. Convite e deep links

- URL: `https://convite.<dominio>/e/<invite_code>`. Os links de amizade (`/a/<code>`) e de grupo (`/g/<code>`) seguem o mesmo esquema, com `get_friend_invite` e `get_group_invite` no lugar de `get_invite`.
- **App instalado:** Universal Links (iOS) e App Links (Android) abrem a tela de convite no app. Isso exige os arquivos `apple-app-site-association` e `assetlinks.json` no subdomínio.
- **App não instalado:** página web estática (pode ser um Next.js simples ou HTML na Vercel/Netlify) que chama `get_invite` e mostra:
  - os dados do evento (ou o aviso de cancelado/encerrado);
  - botões para as lojas;
  - "Responder pela web": login (Google ou e-mail) e depois `join_event`. *(Depende da P8.)*
- **Pré-visualização no WhatsApp:** tags Open Graph com título e horário, geradas no servidor com `get_invite` e a chave `anon`.
- **Pedido da notificação:** o app pede permissão só depois do primeiro RSVP confirmado, com uma explicação antes do pedido do sistema.

> **Provisório, até existir o domínio:** o link é `https://<projeto>.supabase.co/functions/v1/convite/e/<invite_code>` (Edge Function `convite`). No Android ela redireciona com um `intent:` do Chrome para `ponto://convite/<invite_code>`, que abre a tela T7 no app; sem o app, mostra um texto. O link do grupo segue igual: `.../convite/g/<code>` abre `ponto://grupo/<code>` (T14), e o de amizade `.../convite/a/<code>` (12 caracteres) abre `ponto://amigo/<code>`. Na aba Amigos ficam as sugestões (`list_friend_suggestions`) e "Compartilhar meu link de amizade". Dono e admin compartilham pelo ícone no grupo (aba Pessoas) ou logo depois de criar o grupo. O Supabase não serve HTML nesse domínio, então não há página nem prévia no WhatsApp. Com o domínio, basta definir `EXPO_PUBLIC_CONVITE_URL` no app.

> A `003` gerou novos códigos para todos os eventos existentes. Links de convite enviados antes dela não funcionam mais.

## 12. Telas do app

| # | Tela | Conteúdo e ações principais |
|---|---|---|
| T1 | Boas-vindas / Login | Uma tela só (`entrar`), na ordem: e-mail e senha, "Entrar", "Esqueci minha senha", "Entrar com Google" (Android, com o logo) e "Criar conta" (10.1). |
| T2 | E-mail | Entrar, criar conta (com "Criar conta com Google"), esqueci minha senha. "Nova senha" (`nova-senha`): pelo link do e-mail ou pelo Perfil, que pede a senha atual. Trocar a senha desconecta os outros aparelhos. |
| T3 | Completar perfil | Nome, foto (opcional) e fuso (detectado). Aparece só se faltar nome. (Ainda sem tela própria: nome e foto ficam no Perfil.) |
| T4 | Início | Convites pendentes (eventos, grupos e pedidos de amizade), próximos eventos (com o próprio RSVP e status), eventos passados recentes e o botão "Criar evento". Nos passados, o selo mostra como a pessoa terminou, inclusive "Sem confirmação". Deslizar o cartão para a direita edita (organizador, antes do início); para a esquerda, exclui da lista: antes do início, o organizador cancela o evento e o convidado responde "Não vou"; depois, só esconde. O toque longo mostra as mesmas opções. |
| T5 | Criar / editar evento | Título, data e hora, ponto de encontro (nome e link do mapa, ou um pino), antecedência do alerta, prazo para responder, duração prevista (padrão 6 h) e política de timeout (padrão: só sinalizar). Durante o pedal, só a duração pode mudar. |
| T6 | Convidar | Escolher um grupo e/ou amigos (com busca), mais o link, o botão de compartilhar (WhatsApp em destaque) e copiar link. Aparece depois de criar o evento e no painel para o organizador, até o início. |
| T7 | Convite recebido | Dados do evento e os botões Confirmado, Talvez e Recusado. |
| T8 | Painel do evento | Cabeçalho (título, horário, contagem regressiva, local com botões de Google Maps e Waze), resumo, lista por status em tempo real (avatar, nome, status, há quanto tempo) e seções "Talvez" e "Fora da contagem". Sino no cabeçalho para silenciar os avisos do grupo deste evento (9.1.2). Em evento com pino, card "Previsão do tempo" do início ao término previsto (P21, migration 023). Depois do prazo, botão "Saí atrasado" para quem ainda não está a caminho. Saída do grupo (R-26): faixa "O grupo saiu do ponto às {HH:mm} · há {tempo}", com quem saiu e, para quem ainda não chegou, "Combine com o grupo onde encontrar no caminho"; e, a partir do alerta e até o grupo sair, botão "Grupo saiu" em Organização (organizador, dono e admins do grupo, confirmados). Para quem está na rua: "Finalizei" e "Parei no caminho" (com recado). Depois do início, "Adiar a previsão em 1 h" (organizador) e "Encerrar evento" (organizador, dono e admins do grupo), que abre a lista de quem ainda não finalizou, com uma chave para cada pessoa que chegou bem. Encerrado: "Encerrado às {HH:mm} por {nome}", o resumo (finalizaram, pararam, sem confirmação), a lista e, para quem ficou "Sem confirmação", "E você, finalizou?" por 24 h. Em "Ainda não responderam", quem pode lembrar (R-27) vê "Lembrar" em cada pessoa e "Lembrar todos" com 2 ou mais, e em cada uma "Convidado há…" ou "Lembrado há…" e quando dá para lembrar de novo. |
| T9 | Sheet de status | Os 4 status grandes e "Finalizei" (com campo de km opcional) quando permitido. |
| T10 | Configurações | Perfil (foto da galeria ou da câmera, cortada em quadrado e reduzida para 512 px; nome; "X amigos · Y grupos", que abre a aba correspondente de Pessoas), trocar senha, contas vinculadas, notificações (teste de push, chave "Avisos do grupo"), dados de emergência (`emergencia/`: contatos, saúde, quem pode ver e quem abriu), excluir conta e sair. Tema: cor de destaque Verde (padrão), Azul, Laranja, Rosa ou Roxo, com versão para o tema claro e o escuro; troca na hora e fica só no celular (SecureStore), sem mudar o ícone do app nem as cores dos status. No painel (T8), a seção "Emergência" lista quem eu posso abrir agora e abre `emergencia/ver` depois de confirmar, com botões de ligar (SAMU 192, Bombeiros 193 e os contatos). |
| T11 | Permissão de notificação | Explicação antes do pedido do sistema. |
| T12 | Amigos | Abas "Amigos" e "Pedidos" (recebidos, com aceitar e recusar, e enviados, com cancelar). "Adicionar": sugestões de quem esteve comigo, buscar por e-mail e compartilhar meu link de amizade. |
| T13 | Grupos | Lista dos meus grupos e convites. No grupo (`grupos/[id]`): membros com papéis, "Convidar amigos", link do grupo e "Trocar link" (owner e admin), renomear, foto do grupo (owner e admin), sair, e ações de owner e admin conforme R-22. Tocar num membro abre uma folha de opções (tornar ou tirar admin, passar a posse, remover). Quem só foi convidado vê Entrar e Recusar. O push `group_invite` abre esta tela. |
| T14 | Link recebido | Link de amizade ("Adicionar {nome}") ou de grupo ("Entrar em {grupo}"), com a página web de fallback como no convite de evento. |
| T15 | O que levar | Lista do evento (`lista/[evento]`): obrigatórios e meus itens, com marcar, acrescentar, usar uma lista e guardar como modelo. "Minhas listas" (`listas`) fica no Perfil. Ver P16. |

Referência visual: o protótipo HTML do painel.

## 13. Requisitos não funcionais

| Área | Requisito |
|---|---|
| Pontualidade | Push de prontidão recebido até 90 s depois de `alert_at` em 95% dos casos (medido pelos recibos e por log). |
| Tempo real | Mudança de status aparece no painel dos outros em até 2 s com rede boa. |
| Offline | **Feito (dez/2026), em `src/fila.ts`.** Todo status (toque no painel, botão da notificação, "Saí atrasado", chegada e fim automáticos) é gravado no celular antes de ser enviado. Sem rede, o painel avisa que está guardado. Novas tentativas: ao abrir e ao voltar para o app, a cada 20 s com ele aberto, e com ele fechado quando chega um push ou uma cerca é cruzada. Por evento vale o último toque; "Finalizei" mantém o passo anterior (R-ST3). "Finalizei" e "Parei no caminho" são aceitos até 24 h depois do fim (R-25). Se o servidor recusar, a pessoa recebe um aviso. O horário gravado é o da chegada ao servidor. O app abre logado sem rede e mostra até 3 eventos guardados (início em até 48 h). RSVP e votos ainda exigem rede. |
| Idioma | pt-BR no MVP, com textos em arquivo de tradução para permitir outros idiomas depois. Os códigos `ERR_*` são traduzidos no app. |
| Acessibilidade | Status nunca indicado só por cor (sempre ícone + texto), alvos de toque ≥ 44 pt e suporte a fonte grande. |
| Observabilidade | Logs estruturados na Edge Function (job, evento, quantos destinatários, erros) e Sentry no app (dez/2026, plano gratuito, `src/erros.ts`). Vai só o erro, o modelo do aparelho e a versão do app; sem nome, e-mail, lugar, toques, gravação de tela ou medição de uso (`src/errosRegras.ts`). A política de privacidade precisa citar o Sentry. |
| Nome | O nome exibido aparece só no `app.json` e no arquivo de textos. O bundle ID é neutro. |

## 14. Dúvidas

### 14.1 Decididas
| # | Dúvida | Decisão |
|---|---|---|
| P1 | Onde estão as migrations? | `001` e `002` existem; a `003` alinha o banco a esta spec. |
| P2 | Cancelamento de evento | `events.status` com `scheduled`, `cancelled` (mais `cancelled_at`) e `finished` (mais `finished_at`). |
| P3 | Tokens de push | `device_tokens` já existia. `push_deliveries` foi criada na `003`. |
| P4 | Voltar status | Permitido. |
| P5 | Prazo maior que a antecedência | Não permitido (`timeout ≤ antecedência`). |
| P6 | Confirmar depois do alerta | Push na hora e o mesmo `timeout_at`; se ele já passou, fica em `pending` sem timeout. |
| P7 | "Talvez" e o alerta | Não recebe; aparece no painel. |
| P9 | Histórico depois da exclusão | Mantido, ligado ao perfil anonimizado. |
| P10 | Quem vê o painel | Qualquer participante, inclusive quem recusou. |
| P11 | Fim do evento | **Revista em 14/12/2026 (migration 021).** Antes, o evento encerrava no fim da duração estimada, e quem voltava depois ficava para sempre "No ponto". Agora a duração é só previsão e o evento encerra quando todos terminam, quando o organizador ou um admin do grupo encerra, ou 6 h depois do previsto (R-17). Encerrar não finaliza ninguém, porque isso daria por chegado quem talvez não chegou: fica "Sem confirmação", a não ser que quem encerra diga que a pessoa chegou bem. Quem teve um problema marca "Parei no caminho". A escolha entre encerramento automático e manual deixou de existir (a tela de criar nunca a ofereceu). |
| P12 | `remove_from_count` | Quem responde depois do timeout volta para a contagem. |
| P14 | Alerta com mais antecedência (pedal com o ponto a 1 h de casa) | O app oferece 15 min, 30 min, 1 h, 1 h 30, 2 h e 3 h (o banco aceita de 5 a 180 min). O prazo de resposta acompanha: até 1 h de antecedência, 15 min; até 2 h, 30 min; 3 h, 45 min. Um segundo aviso "hora de sair" fica para depois, se o teste com o grupo pedir. |
| P13 | Amigos e grupos no MVP | Entram no MVP (migration `004`). Amizade com pedido e aceite, achada por sugestão, link de amizade ou e-mail. Grupo compartilhado com owner, admin e membro. Quem é chamado para o evento por grupo ou amigo fica como convidado e responde. |

### 14.2 Em aberto
- **P8 — RSVP sem app.** O convidado sem o app pode confirmar pela web (com login) ou precisa instalar? Isso define o tamanho da página web. O banco já suporta os dois caminhos.

- **P15 — QR code de emergência.** Gerar, a partir dos dados de emergência (seção 10.2.1), um QR code para usar fora do evento: imprimir e colar no capacete, na bicicleta ou na carteira, ou pôr como papel de parede da tela de bloqueio. Quem achar a pessoa desacordada escaneia com a câmera do celular, sem precisar do app. Há dois jeitos, e a escolha define privacidade e funcionamento:

  | | A) Dados no próprio QR | B) Link com código secreto |
  |---|---|---|
  | Conteúdo | Texto com nome, contatos e dados de saúde | `https://<dominio>/sos/<código>`, que abre uma página com os dados |
  | Sem internet | Funciona | Não funciona (trilhas e estradas sem sinal) |
  | Quem escaneia | Vê tudo, sempre, sem registro | Vê a página; cada abertura fica registrada e a pessoa recebe um aviso |
  | Mudou um dado | Precisa gerar e imprimir de novo | Atualiza sozinho |
  | Perdeu o adesivo | Os dados ficam expostos para sempre | Basta trocar o código, e o QR antigo deixa de funcionar |
  | Depende de | Só do app (gera o texto) | Domínio próprio e página web (seção 11) |

  Pontos a decidir:
  - Usar A, B ou os dois. Uma opção é A só com nome e contatos, sem dados de saúde, e B com tudo.
  - Quais campos entram no QR, com a pessoa marcando um por um. Por padrão, só nome e contatos, porque um QR impresso fica à vista de qualquer um.
  - Em B, se o link vale sempre ou só durante os eventos, e se pede uma confirmação ("Estou socorrendo esta pessoa") antes de mostrar os dados.
  - Por ser dado de saúde (LGPD art. 11), o aviso de consentimento precisa dizer que o QR fica fora do controle do app depois de impresso.

- **P16 — Lista do que levar e itens obrigatórios. Partes 1 e 2 feitas na migration 020 (dez/2026).** Exemplo: pedal em que a pessoa vai de carro com a bike no rack e não pode esquecer capacete, sapatilha, GPS e a chave do rack.

  1. **Minha lista (pessoal). Feito.** Só a própria pessoa vê a lista e o que marcou.
     - **Listas modelo** em Perfil → "Minhas listas" (até 20, com até 60 itens). O app traz três modelos prontos para editar: Pedal de estrada, Trilha de bike e Bike no carro (`src/listaRegras.ts`).
     - **No evento:** o painel mostra "3 de 7 separados" e abre a tela "O que levar" (`lista/[evento]`). Lá a pessoa usa uma ou mais listas, acrescenta itens só daquele evento (vários de uma vez, com vírgula), marca, tira e pode guardar o resultado como lista modelo. A marcação vale só para aquele evento.
     - **Sem internet:** as 3 últimas listas abertas ficam no celular. Marcar funciona sem rede e vai depois; vale o último toque. Acrescentar e tirar exigem rede.
     - **Push de prontidão:** leva o andamento, por exemplo "Lista: 3 de 7. Falta o obrigatório: Capacete.", calculado na hora do envio. O toque abre o painel, onde estão os status e a lista.
     - **Ao marcar "A caminho"** (ou "Saí atrasado") com item faltando, o app avisa e oferece "Ver lista". Nunca impede de sair. O botão da notificação não abre o app, então não avisa: por isso o texto do push já diz o que falta.
  2. **Itens obrigatórios (definidos pelo organizador). Feito.** O app não confere se a pessoa levou: é um compromisso declarado, e o servidor não bloqueia a confirmação.
     - Seção "Itens obrigatórios" no Novo evento e na edição (até 20), com sugestões de um toque: o que o organizador já pediu em outros eventos e os mais comuns.
     - O convite (push, link e painel) diz o que é obrigatório. Ao tocar em "Vou", a pessoa vê a lista e confirma com "Vou levar, confirmar".
     - No push de convite desses eventos, o botão "Vou" abre o app (categoria `invite_required`). Quem está com uma versão antiga do app confirma direto, mas lê os itens no texto do push.
     - Os obrigatórios entram sozinhos na lista de cada um e não podem ser tirados. Se a pessoa já tinha o item, ele vira obrigatório e mantém a marcação.
     - Item novo depois da confirmação: quem está como confirmado ou "Talvez" recebe "Novo item obrigatório: ..." e continua confirmado.
     - Só muda até o início do evento.
     - **Pendente: padrão do grupo.** O grupo guardaria os seus obrigatórios, já preenchidos ao criar um evento para ele. As sugestões com o que o organizador já usou cobrem boa parte disso; decidir depois do uso.
  3. **Itens do grupo ("Eu levo"). Pendente.** Coisas que basta uma pessoa levar (bomba, kit de primeiros socorros, câmara reserva, cooler). Qualquer participante adiciona ao evento, alguém toca em "Eu levo" e o nome aparece ao lado. Evita três bombas e nenhum kit. Fazer se o grupo sentir falta.

- **P17 — Votações do grupo (rota e outras decisões). Feito na migration 013.** O organizador escolhe, por evento, como cada ponto fica decidido:
  - **Definido** (como hoje), o caminho simples e o padrão: o evento sem votação;
  - **Votação**, para o grupo escolher. Ela é criada no Novo evento (seção "Decidir em grupo", junto com o evento) ou depois, no painel ("Criar votação"). Cada evento tem no máximo 3.

  **Decidido e feito:**
  - **Tipos.** A votação é genérica: Rota, Ponto de encontro, Parada ou Outra decisão (com nome livre). Votação de data e horário fica para depois: o alerta e o prazo dependem do horário, então ela exige um evento "rascunho" sem horário fixo.
  - **Criar.** 2 ou 3 opções. Na rota, cada opção pode ter link (Strava, Komoot, Wikiloc ou Google Maps), distância e subida; só o nome é obrigatório.
  - **Prazo.** O padrão é 4 h antes do início, que também é o mais tarde possível; dá para escolher 8 h, 12 h, 1 dia ou 2 dias antes. Assim cabe a votação na noite anterior a um pedal de manhã, e o resultado sai antes do alerta (que é no máximo 3 h antes). Se o evento for antecipado, o prazo acompanha.
  - **"Outra".** Quem cria a votação decide se ela aceita "Outra" (`allow_other`). Se aceitar:
    - quem vota pode escrever uma sugestão, e o texto igual a uma já existente conta como apoio a ela;
    - os outros apoiam votando na sugestão;
    - quem decide pode promovê-la a opção, e os votos vão junto (até 5 opções);
    - a sugestão que fica sem voto some.
  - **Votar.** Votam confirmados, "Talvez" e convidados; o convidado que vota passa a "Talvez". Cada pessoa tem um voto e pode trocar até o prazo. Quem passa a "Não vou" perde o voto.
  - **Resultado em tempo real** para todos, com barras e contagem.
  - **Quem decide o final:** o organizador e, em evento de grupo, o dono e os admins do grupo que estão no evento. Eles:
    - encerram antes pela contagem;
    - escolhem qualquer opção como final, mesmo depois de fechada, até o evento encerrar (palavra final);
    - apagam a votação.
  - **No prazo** (`run_poll_tasks`, chamado pelo worker a cada minuto), vence a mais votada. Empate ou nenhum voto fecha sem vencedora e avisa quem decide.
  - **Convite com votação aberta** (migration 014): o push de convite diz "Tem votação: Rota." A lista é montada na hora do envio, então vale para quem é convidado depois.
  - **Avisos:**

    | Push | Quem recebe | Quando |
    |---|---|---|
    | `poll_opened` | participantes, menos quem criou | ao criar |
    | `poll_reminder` | quem não votou | 1 h antes do prazo (ou na metade, se a votação for curta) |
    | `poll_result` | confirmados e "Talvez" | ao fechar com vencedora |
    | `poll_tie` | quem decide | empate ou nenhum voto |

    Lembrete de quem já votou, convite de votação fechada, empate já decidido e resultado trocado por uma decisão posterior não são enviados.
  - O resultado fica na votação: os campos do evento (local, descrição) não mudam.
- **P18 — Destino, rota e arquivo GPX.** O campo `location_name` é o **ponto de encontro** (onde o grupo se reúne na hora marcada). Desde dez/2026 a tela fala "Ponto de encontro", e o painel, o convite e o texto compartilhado falam "Encontro: …". Falta um lugar para o **destino ou a rota**. Proposta:
  - Campo opcional "Destino / rota" no evento: nome e link (Google Maps, Strava, Komoot, RideWithGPS).
  - Anexo **GPX** opcional (só um por evento, até ~2 MB), guardado no Supabase Storage com leitura restrita aos participantes. No painel aparecem a distância, a altimetria acumulada e um mapa simples do traçado, além de um botão "Baixar GPX" para abrir no Garmin, no Wahoo, no Strava ou em outro app. É útil no pedal: todo mundo leva a mesma rota no GPS, e quem se atrasar pode seguir o traçado.
  - Uma opção de votação de Rota pode ter um GPX próprio. Ao fechar a votação, a opção vencedora preenche o destino (e o GPX) do evento.
  - A distância do GPX pode sugerir o km do "Finalizei".
- **P19 — Chegada e fim automáticos pela localização (geofence). Feito na migration 015 (dez/2026).** Implementação: `set_readiness(p_event, p_status, p_distance_km, p_auto)` agora devolve `boolean` (true se mudou). Com `p_auto`, aceita só `arrived` (a partir de pending, preparing, on_the_way ou no_response) e `finished` (a partir de on_the_way ou arrived), sem km; fora disso não faz nada e devolve false, sem passar por cima do que a pessoa marcou. A origem fica `geofence` no participante e no histórico, e o painel mostra "· automático". O aviso do grupo (9.1.2) também sai na chegada automática. No app: chave "Chegada e fim automáticos" no Perfil, que vale para este celular; pino no Novo evento (link do mapa ou "Usar minha localização"; a escolha no mapa fica para depois, porque exige a chave do Google Maps SDK); cercas em `src/chegadaAutomatica.ts`, ligadas a partir de 24 h antes do início; conferência ao abrir o app no `_layout`; e uma notificação local quando o app marca sozinho. Como o Android avisa o estado atual ao registrar uma cerca, só conta como "saída" quem estava dentro. Ideia: o celular percebe sozinho que a pessoa chegou ao ponto de encontro e marca "No ponto"; depois, quando ela volta ao lugar de onde saiu, marca "Finalizei". Os botões e as regras de hoje continuam (R-ST2, R-ST3, R-13); isso só automatiza. **Saída do grupo (022):** depois de "No ponto", uma quarta cerca, `g`, de 1 km em volta do ponto (R-26). Ela começa "dentro" só quando a chegada veio da cerca do ponto; marcada na mão, espera o aviso inicial do Android ou a conferência ao abrir o app, para uma posição desconhecida não virar uma saída falsa que avisaria o grupo. Sair dela grava a saída como pendente no celular; o envio (`mark_left_point`) espera o "No ponto" da fila chegar ao servidor e, sem rede, tenta de novo ao abrir o app, num status novo ou na próxima cerca. Voltar para perto do ponto não finaliza nada. A cerca some quando a saída foi registrada ou quando o grupo já saiu.
  - **Como funciona (só no celular).** O app não acompanha a pessoa nem manda o GPS para o servidor. Ele registra no sistema do celular até 2 cercas virtuais (geofences) e só fala com o servidor quando uma cerca é cruzada, por exemplo `set_readiness('arrived', source = 'geofence')`. O Android vigia as cercas por conta própria, com gasto baixo de bateria.
    - **Cerca do ponto de encontro:** só existe se o evento tiver um **pino**, que é **opcional**. As colunas `latitude` e `longitude` já existem e aceitam nulo. Se o evento tiver só o texto, a chegada continua manual, como hoje, e a cerca de saída e a conferência ao abrir o app seguem funcionando para o "Finalizei". O pino pode ser marcado de três jeitos no Novo evento: botão "Usar minha localização" (o organizador já está no lugar), escolher no mapa, ou colar um link do Google Maps (o app tira as coordenadas do link). Se o evento tiver pino, os botões Google Maps e Waze do painel usam as coordenadas, o que já acontece hoje. O raio é de ~200 m. Fica ativa do alerta até o fim do evento. Entrar nela, com status `preparing` ou `on_the_way`, vira `arrived`.
    - **Cerca da saída:** ao tocar em "A caminho", o app guarda a posição atual, só no celular, com raio de ~200 m. Para valer, a pessoa precisa primeiro **sair** da cerca e ficar fora dela por um tempo mínimo (sugestão: 30 min, ou depois do início do evento). Só então **entrar** de novo nela vira `finished`, sem km (ou com o km do GPX, P18), e a pessoa recebe uma notificação local, "Finalizou? Toque para corrigir ou informar o km". As cercas são apagadas ao finalizar, ao marcar "Não vou" ou quando o evento encerra.
    - **Caso comum no pedal:** a saída e a chegada são o próprio ponto de encontro. A regra "sair, ficar fora e voltar" cobre isso: a cerca do encontro, depois de cruzada para fora com o pedal em andamento, também vale como cerca de fim.
  - **Opt-in por pessoa**, no perfil ou no evento ("Marcar chegada e fim automaticamente"). O organizador não pode obrigar.
  - **Viabilidade (Expo SDK 58, `expo-location` + `expo-task-manager`).** `startGeofencingAsync` funciona no Android em segundo plano, com limite de 100 cercas por app (no iOS, 20). Pontos que pesam:
    - Exige a permissão de localização em segundo plano ("Permitir o tempo todo"), pedida em duas etapas, além de `isAndroidBackgroundLocationEnabled` no plugin do `app.json`.
    - **Google Play:** o app que usa localização em segundo plano passa por uma revisão própria (formulário de declaração e vídeo mostrando o recurso). Isso atrasa a publicação.
    - **App fechado à força:** no Android, se a pessoa tirar o app da lista de recentes, ou se o fabricante (Xiaomi, Samsung etc.) o matar, as cercas param de disparar até o app ser aberto de novo. No iOS o sistema reabre o app. Por isso o recurso tem de ser tratado como "ajuda", nunca como garantia.
    - O aviso da cerca pode atrasar alguns minutos (modo de economia do Android), o que basta para chegada e fim.
    - Sem sinal de internet na hora, o celular guarda o evento e envia quando a conexão voltar (fila offline, seção 13).
  - **Conferência ao abrir o app (cobre o app fechado à força).** Sempre que o app vai para a frente, ele vê se a pessoa tem um evento em andamento com o recurso ligado. Se tiver, pede **uma** posição atual (basta a permissão de primeiro plano) e compara com as cercas guardadas no celular:
    - **Dentro da cerca do encontro**, com status `preparing` ou `on_the_way` e dentro da janela do evento: marca `arrived` direto, porque o risco de erro é baixo.
    - **Dentro da cerca de saída:** o app não sabe se a pessoa chegou a sair (talvez a saída não tenha sido registrada porque o app estava morto). Então só finaliza direto se tiver registro de que ela saiu. Sem esse registro, mostra uma pergunta: "Parece que você voltou. Finalizar o pedal?", com o campo de km. Se o status for `arrived` (a pessoa esteve no encontro) e já tiver passado o tempo mínimo, a pergunta já vem com "Finalizar" em destaque.
    - **Fora das duas cercas:** não faz nada.
    - O que for gravado leva `source = 'geofence'` e segue as mesmas regras do servidor (R-ST2, R-ST3).
    - Opcional: uma tarefa periódica (`expo-background-task`) faz a mesma conferência de tempos em tempos com o app em segundo plano. O Android decide quando ela roda (intervalo mínimo de ~15 min e nenhuma garantia), então isso é só um reforço.
  - **Ajustes depois do primeiro pedal de teste (13/12/2026).** O evento tinha um link do mapa colado, mas sem "Usar link", e foi salvo sem pino; e a chave estava desligada, escondida no Perfil. Mudou:
    - o link colado vira pino sozinho; se ainda não foi lido, é lido ao salvar, e o app não salva perdendo o link em silêncio;
    - **"Achar pelo nome"** procura o texto do ponto de encontro com a busca de endereços do Android (`geocodeAsync`, sem chave), na cidade da pessoa, e pede para confirmar o endereço. Um link que só traz o nome do lugar passa pelo mesmo caminho;
    - o painel mostra se a marcação automática está ligada, o que ela faz naquele evento, e permite ligar ali mesmo;
    - o raio da cerca do encontro passou de 150 m para 200 m (shoppings e parques), e depois para **300 m** (29/12/2026, migration 027: no Shopping Jockey uma chegada não foi marcada);
    - "A caminho" tocado na notificação com o app fechado espera gravar o lugar de saída.
  - **Saída automática (migration 018, dez/2026).** Quem marcou "Me preparando" e se afastou sem tocar em "A caminho" é marcado sozinho.
    - **Regra:** ao marcar "Me preparando", o celular guarda onde a pessoa está, com raio de **500 m** (maior que os outros, para não errar com o GPS ou uma ida à esquina). Sair desse raio vira `on_the_way`. O servidor só aceita essa marcação automática a partir de `preparing`, então o que a pessoa marcou na mão nunca é trocado.
    - **Desfazer:** a pessoa recebe "Marcamos que você está a caminho", com o botão **"Ainda não saí"**, que volta para "Me preparando". Depois disso o app não tenta mais naquele evento (caso de quem passou no posto ou saiu do trabalho para casa). Sem ação da pessoa, o "A caminho" fica.
    - **De onde saiu:** o lugar do preparo passa a valer como lugar de saída para o "Finalizei" automático. Um "A caminho" na mão substitui esse lugar pelo do toque.
    - **Não vale** quando a pessoa se prepara a menos de 500 m do ponto de encontro.
    - **Se a posição falhar no toque,** o app tenta de novo ao ser aberto, enquanto o status for "Me preparando".
    - **Requisitos no celular:** a chave (agora "**Marcação automática**" no Perfil), a permissão "Permitir o tempo todo" e a "Precisão da localização" do Google ligada; sem ela o Android não avisa as cercas.
  - **Resultado no encontro de 13/12/2026.** As marcações automáticas funcionaram, menos a volta de uma pessoa: o app dela só foi aberto às 13:24, o evento encerrou às 13:30 pela duração, e nenhum "Finalizei" chegou ao servidor. Com a 021, a volta marcada pelo celular é aceita até 24 h depois do fim (R-25), e o "Já finalizou?" no término previsto cobre quem está com o app morto.
  - **Pendência: fim automático quando a saída não foi vista.** (Menos grave desde a 021: a pessoa também recebe o "Já finalizou?" e, se ignorar, fica "Sem confirmação".) Hoje, se o app estava morto e não viu a pessoa sair, ao abrir em casa ele só **pergunta** "Finalizou?". Se a pessoa ignorar, não finaliza, e a pergunta não se repete naquele evento. Ideia em aberto: finalizar sozinho (só avisando) quando a pessoa esteve "No ponto". Antes de decidir, considerar quem **saiu atrasado** (R-18) e encontrou o grupo no caminho, sem passar pelo ponto:
    - Com o celular vendo as cercas, esse caso já funciona: "Saí atrasado" e "A caminho" gravam o lugar de saída; ao voltar depois de 30 min fora (e depois do início), a pessoa passa de `on_the_way` para `finished` sozinha.
    - Com o app morto, a pessoa fica em `on_the_way` sem nunca ter ficado `arrived`. A regra "esteve No ponto" não a cobriria, e ela continuaria só recebendo a pergunta. Alternativas: considerar também "saiu atrasado" ou "A caminho há mais de X horas", ou finalizar sozinho quando o evento encerrar e a pessoa estiver em `on_the_way` com a saída gravada.
  - **Servidor:** `readiness_source` ganha o valor `geofence`, para o painel mostrar "chegou (automático)". O aviso do grupo (9.1.2) funciona igual.
  - **Privacidade:** nenhuma coordenada da pessoa sai do celular, só a mudança de status. A política de privacidade e a tela de permissão precisam dizer isso.
- **P20 — Impressão digital (bloqueio do app e entrada sem senha).** **Decidido (14/12/2026): não fazer agora.** O celular já tem bloqueio próprio, o app é aberto várias vezes no mesmo encontro, muitas vezes já na rua, e a pessoa só digita a senha no primeiro acesso. Volta à pauta se alguém do grupo pedir. São dois recursos diferentes:
  1. **Bloqueio do app.** A conta continua conectada e o Ponto pede a digital para mostrar as telas. Sugestão:
     - **Configuração no Perfil:** chave "Pedir digital ao abrir", com o texto "Usa a digital, o rosto ou o PIN deste celular". Vem **desligada**, vale só para este celular e só aparece se houver digital, rosto ou PIN cadastrado. Ligar e desligar pede a digital.
     - **Quando pede:** logo abaixo da chave, a escolha "Ao abrir", "Depois de 5 minutos fora" (padrão) ou "Depois de 1 hora fora". Assim, ir ao mapa e voltar não pede de novo.
     - **Se a digital falhar:** usa o PIN do celular. Em último caso, "Sair da conta" e entrar com a senha.
     - **O que continua com o app bloqueado:** os avisos, os botões da notificação, a marcação automática (P19) e a fila offline.
     - **Dados de emergência:** quem for socorrer não pode ficar preso no bloqueio. *A decidir:* deixar os dados de emergência dos participantes acessíveis na tela bloqueada ou aceitar o PIN como saída.
     - **Como fazer:** `expo-local-authentication`, sem mudança no servidor. É um módulo nativo, então precisa de **APK novo**. Testar em aparelho real a passagem da digital para o PIN.
     - **Limite:** protege a tela de quem pegar o celular desbloqueado. Não protege a conta de quem descobrir a senha.
  2. **Entrar sem senha (passkey).** A digital substitui a senha, inclusive em celular novo. Depende do **domínio definitivo** (se ele mudar, as passkeys deixam de funcionar). Em dez/2026 o Supabase trata o recurso como experimental e não documenta o uso em React Native. Reavaliar depois do domínio; antes disso, o login com Google (10.1) resolve melhor o primeiro acesso.

- **P21 — Grupo de surf: previsão das ondas e do tempo. Sugestão (17/12/2026); a parte 1 (tempo no painel) foi feita na migration 023.** No surf, a pergunta antes do encontro não é só "quem vai", mas "vai ter onda?". Hoje cada um olha um site de previsão e a conversa volta para o WhatsApp ("tá flat", "o vento virou", "bora pro outro pico"). A ideia é o evento mostrar as condições do pico na hora marcada, para o grupo decidir no próprio app.

  **Exemplo.** O grupo "Surf de quinta" marca 6:00 na Praia Brava. Na véspera, o painel mostra:

  | Hora | Ondas | Vento | Maré | Tempo |
  |---|---|---|---|---|
  | 6:00 | 1,2 m · 11 s · SE | 6 km/h terral | enchendo (cheia às 8:40) | 21 °C, sem chuva |
  | 8:00 | 1,1 m · 11 s · SE | 18 km/h maral | quase cheia | 24 °C, nublado |

  Água a 19 °C: "long john ou 3/2". Nascer do sol às 5:12. O resumo diz: "Melhor janela: 6:00 às 7:30, antes do vento virar". O push de prontidão leva a mesma linha: "Brava: 1,2 m · 11 s · terral · maré enchendo".

  **O que mostrar no evento** (card "Condições", para a janela do início até o término previsto, hora a hora):
  - **Ondulação:** altura, período e direção do swell, separados do mar de vento (onda curta e bagunçada).
  - **Vento:** velocidade, rajada e direção, classificada como **terral**, **maral** ou **lateral** em relação à orientação da praia. Por isso o pico guarda para onde a praia está virada.
  - **Maré:** horários de cheia e seca e se está enchendo ou vazando. Muitos picos só funcionam em certa maré.
  - **Tempo:** chuva, temperatura, nuvens e **alerta de tempestade com raios**, que é motivo para sair da água.
  - **Água:** temperatura, com a sugestão de roupa (sem roupa, lycra, long john, 3/2 ou 4/3).
  - **Sol:** nascer e pôr do sol, para quem marca a primeira sessão do dia (*dawn patrol*).

  **Previsão da região (para escolher o dia e o pico).**
  - **Picos do grupo:** o grupo guarda os picos que frequenta (nome, pino na água, orientação da praia e, opcional, a maré e a ondulação que funcionam). Ao criar o evento, o pico vira o ponto de encontro com um toque.
  - **Tela "Previsão" do grupo:** os próximos 7 dias para cada pico, com uma nota simples por período (manhã, tarde): ruim, dá pra surfar ou bom. A nota compara a previsão com o que o pico pede (ondulação mínima, vento terral, maré). Daí sai "Criar evento" já com o dia e o pico.
  - **Votação de pico (P17):** a votação "Ponto de encontro" mostra as condições previstas de cada opção ao lado dos votos.
  - **Trocar de pico no dia:** chegou e está flat. Quem decide toca em "Grupo saiu" (R-26) e escolhe o novo pico; quem ainda não chegou recebe "O grupo foi para a Praia do Rosa" com o link do mapa. É a saída do grupo de hoje com um destino.

  **Avisos.**
  - **Condições mudaram:** na véspera (ou 12 h antes), se a previsão ficou abaixo do mínimo que o organizador marcou (por exemplo, onda menor que 0,8 m ou vento maral acima de 20 km/h), ele recebe "A previsão piorou para amanhã: 0,5 m e maral forte. Adiar ou trocar de pico?". O app **nunca cancela sozinho**: só avisa quem decide.
  - **Segurança:** alerta de ressaca ou de tempestade publicado pela Marinha ou pelo INMET aparece em destaque no painel. Toda tela de previsão diz que é uma estimativa e não substitui olhar o mar.

  **Como fazer (proposta).**
  - **Fonte dos dados:** a [Open-Meteo](https://open-meteo.com) tem uma API de mar (*Marine Weather*: altura, período e direção da onda e do swell, mar de vento, temperatura da água e nível do mar) e uma de tempo (vento, rajada, chuva, temperatura, raios, nascer do sol), sem chave. É gratuita só para uso não comercial e com limite de chamadas por dia; se o app for cobrado, precisa do plano pago. **Conferir os termos antes de publicar.** A maré da Open-Meteo é calculada pelo modelo e erra perto da costa; para os horários de maré, a fonte oficial no Brasil é a tábua de marés da Marinha (DHN), que precisaria ser importada por porto. Outras opções pagas: Stormglass (inclui maré) e Windy.
  - **Servidor, não o celular:** uma Edge Function `forecast` busca a previsão e guarda numa tabela `forecast_cache` (coordenada arredondada a ~5 km, tipo e hora da busca), válida por 1 a 3 h. Assim, 20 pessoas abrindo o mesmo evento fazem uma chamada só, e o worker usa o mesmo dado no texto do push de prontidão. A coordenada enviada é a do pico, nunca a da pessoa (a regra de privacidade da P19 continua).
  - **Banco:** `events.activity` (`ride`, `surf`, `other`; padrão `ride`), que define o que o card mostra e os textos; tabela `group_spots` (pico do grupo: nome, latitude e longitude, `facing_deg`, preferências de maré e ondulação); `events.spot_id` opcional; `events.min_conditions jsonb` opcional para o aviso de piora.
  - **Textos por atividade:** em surf, "No ponto" vira "Na praia", e o "Finalizei" não pede km (pode pedir "Quantas ondas?", só por diversão).
  - **Vale para o pedal também:** a parte do tempo (chuva, vento e calor na hora do encontro) é útil em qualquer evento com pino. Pode ser a primeira entrega, sem nada de mar.

  **Ordem sugerida.**
  1. Card de tempo no painel para qualquer evento com pino (Open-Meteo, Edge Function com cache). **Feito (17/12/2026, migration 023):**
     - **Servidor:** Edge Function `forecast` (POST `{ event_id }`, com o JWT da pessoa). Ela lê o evento como a pessoa, então só quem participa vê. Busca na Open-Meteo a previsão de 16 dias do pino arredondado a 0,05° (~5 km) e a guarda em `forecast_cache` (uma linha por ponto da grade, só `service_role`). A previsão guardada vale 1 h; se a Open-Meteo falhar, a última busca serve por até 12 h. Devolve só as horas do início ao término previsto, no máximo 10 linhas: um encontro de 24 h aparece de 3 em 3 h. Estados: `ok`, `sem_pino`, `longe` (mais de 16 dias, com a data em que a previsão aparece) e `passou`. O recorte fica em `functions/_shared/previsao.ts`.
     - **App:** card "Previsão do tempo" no painel (T8), em evento com pino, marcado e ainda não encerrado. Mostra:
       - um resumo, por exemplo "Parcialmente nublado · 18 a 27 °C · chuva até 30% · vento até 12 km/h NO";
       - avisos de trovoada, chuva provável (60% ou mais, ou 2 mm/h), rajada de 50 km/h ou mais, sensação de 32 °C ou mais, sensação de 8 °C ou menos e UV 8 ou mais (só de dia);
       - as horas lado a lado (ícone, temperatura, chuva e vento com a direção);
       - o nascer e o pôr do sol;
       - a fonte e a hora da atualização;
       - com mais de 7 dias de antecedência, um aviso de que a previsão ainda pode mudar.
       Ele fica 30 min na memória do celular e é buscado de novo se o evento mudar de lugar ou de horário. As regras ficam em `src/previsaoRegras.ts`, e o card em `src/componentes/previsao.tsx`. Sem rede, o card mostra "Tentar de novo"; o resto do painel funciona igual.
     - **Ainda não:** a previsão no texto do push de prontidão e no convite.
  2. Atividade `surf` com ondas, vento terral ou maral, água e maré aproximada.
  3. Picos do grupo e tela "Previsão" de 7 dias.
  4. Mínimos do organizador, aviso de piora e troca de pico pela saída do grupo.

  **A decidir:** a atividade fica no evento ou no grupo (um grupo de surf sempre surfa); se a maré oficial da Marinha vale o trabalho de importar; o uso comercial (plano pago da fonte de dados); e se outras atividades de mar (kitesurf, SUP, canoa havaiana, pesca) entram junto, porque usam os mesmos dados com mínimos diferentes.

- **P22 — Indicações de produtos com link de afiliado no grupo. Pesquisa (17/12/2026), para uma versão futura; nada feito.** Ideia: o dono ou um admin do grupo divulga produtos do Mercado Livre com o próprio link de afiliado (capacete, câmara reserva, roupa de borracha). O grupo vê dicas de quem conhece o esporte, e quem indica ganha comissão. As lojas permitem isso. O ponto crítico é se o Mercado Livre paga comissão por um link divulgado dentro de um grupo fechado.

  **O que a pesquisa encontrou** (dez/2026; termos mudam, conferir antes de fazer):

  | Tema | O que vale | Efeito no Ponto |
  |---|---|---|
  | **Mercado Livre (Afiliados e Criadores)** | Segundo a página oficial de compartilhamento (citada por blogs; a leitura automática foi bloqueada), só valem as redes sociais, os sites e os blogs **pessoais e públicos informados no cadastro**, e **não é permitido divulgar em meios offline ou grupos fechados**. Blogs dizem que grupos de WhatsApp e Telegram valem quando são públicos e cadastrados. Também são proibidos encurtadores e qualquer botão que esconda que o link leva ao Mercado Livre, e comprar pelo próprio link. | **É o maior risco.** Um grupo do Ponto é fechado e não é uma rede social que o afiliado consiga cadastrar, então a comissão pode não ser paga, ou a conta de afiliado pode ser suspensa. **Antes de qualquer código, perguntar ao suporte de afiliados se um app de grupos conta como canal válido.** |
  | **Google Play** | Produto físico comprado fora do app não paga taxa ao Google. O selo "Contém anúncios" cobre anúncios, não todo conteúdo comercial, mas o desenvolvedor responde pelos afiliados ligados ao app, e declarar errado pode suspender o app. Conteúdo publicado por usuários (UGC) exige: termos aceitos antes de publicar, denúncia dentro do app, bloqueio e moderação. | Na dúvida, declarar "Contém anúncios". Uma indicação publicada por admin é UGC: precisa de denúncia, remoção e termos. |
  | **App Store** | Produto físico usado fora do app é comprado por fora (guideline 3.1.3(e)), sem a compra dentro do app. UGC (1.2) exige filtro, denúncia e bloqueio. | Igual ao Google: os mesmos recursos de denúncia e remoção. |
  | **CONAR (guia de influenciadores, maio/2026)** | Link de afiliado e cupom comissionado **são publicidade** e precisam ser identificados de forma clara, ostensiva e imediata. O guia não é lei, mas o Procon e o Código de Defesa do Consumidor cobram transparência. | O app põe o selo sozinho: "Publicidade · link de afiliado de {nome}". Quem publica não tem como esconder. |
  | **Open-Meteo (previsão do tempo, P21)** | A API gratuita é só para uso **não comercial** (definição da Creative Commons), com até 10 mil chamadas por dia. O uso comercial exige um plano pago (Standard ou acima). Os dados em si são CC BY 4.0. | Se o **Ponto** ganhar comissão, o app vira comercial e a previsão precisa mudar (abaixo). Se só os admins ganham e o Ponto não recebe nada, fica numa zona cinzenta: perguntar à Open-Meteo. |
  | **LGPD** | Registrar quem clicou em quê é dado pessoal com finalidade comercial. | Não contar cliques por pessoa; a contagem fica no painel do Mercado Livre de quem indicou. |

  **Duas formas, conforme a resposta do Mercado Livre:**
  - **A) Indicação simples, sem afiliado.** Admins indicam produtos com o link normal. Não depende do Mercado Livre, ninguém ganha comissão e o Ponto continua não comercial (a previsão segue grátis). Ainda é UGC, então a denúncia e a remoção são obrigatórias. É o caminho seguro para começar.
  - **B) Com link de afiliado.** Só se o Mercado Livre confirmar por escrito que o canal vale. A marcação "É link de afiliado" é obrigatória na publicação e gera o selo de publicidade. Os termos do Ponto passam a falar de publicidade feita por usuários.

  **Desenho proposto (vale para A e B):**
  - **Onde:** aba "Indicações" na tela do grupo. Fica fora do painel do evento, para não misturar venda com o encontro. Opcional: na lista do que levar (P16), um item como "Capacete" mostra "O grupo indica: ..." quando o grupo tiver uma indicação ligada a ele.
  - **Quem publica:** dono e admins do grupo (`private.require_group_admin`, da 004), no máximo 30 indicações ativas por grupo. Membros só veem.
  - **Campos:** título (até 80), link (aceita só `mercadolivre.com.br`, `produto.mercadolivre.com.br` e o encurtador oficial `meli.la`, sem outros encurtadores), comentário de quem indica (até 280), item da lista ligado (opcional) e `is_affiliate`. Sem preço guardado: o preço muda, e um preço velho engana. O app mostra "Ver preço no Mercado Livre".
  - **Cartão:** título, comentário, quem indicou e, se for afiliado, o selo "Publicidade · link de afiliado de {nome}". O botão diz "Abrir no Mercado Livre" e mostra o domínio.
  - **Moderação (exigida pelas lojas):** aceitar os termos antes da primeira publicação; "Denunciar" em cada cartão; o dono e os admins removem; uma indicação denunciada por 3 membros fica escondida até alguém revisar; o membro pode esconder as indicações do grupo para si.
  - **Sem push** de produto. No máximo um ponto na aba quando há indicação nova. Avisar sobre produto no celular parece spam e tira a confiança nos avisos do encontro.
  - **Banco (esboço):** `group_recommendations` (grupo, autor, título, url, nota, `is_affiliate`, item da lista, `created_at`, `removed_at`, `removed_by`) e `recommendation_reports` (indicação, quem denunciou, motivo). RLS: membros leem; escrita por RPC com `private.require_group_admin`. Saída do grupo ou exclusão de conta (10.3) apaga as indicações da pessoa.

  **Previsão do tempo, se o Ponto passar a ganhar dinheiro.** Opções, nesta ordem:
  1. Plano pago da Open-Meteo (ver o preço em open-meteo.com/en/pricing).
  2. Outra fonte gratuita que aceite uso comercial, com atribuição. A candidata é a API do instituto meteorológico da Noruega (api.met.no), que exige identificação no User-Agent e tem limite de uso; conferir os termos.
  3. Hospedar a própria Open-Meteo (o código é aberto), o que pede um servidor e manutenção.
  4. Desligar a previsão. Dá para fazer sem atualizar o app: a função `forecast` passa a responder `{ "estado": "passou" }` para todos (por exemplo, com uma variável `FORECAST_DESLIGADA`), e o card some nos apps de hoje.

  **Antes de decidir:** (1) perguntar ao suporte de afiliados do Mercado Livre se um app de grupos fechados vale como canal; (2) decidir quem ganha: só os admins (B), o Ponto (aí a previsão muda) ou ninguém (A); (3) escrever os termos de uso para conteúdo publicado e a parte de publicidade da política de privacidade.

  Fontes consultadas: [Mercado Livre: compartilhamento de afiliados](https://www.mercadolivre.com.br/l/afiliados-compartilhamento-de-publicacao) (citada em [Hunter Hub](https://hunterhub.com.br/blog/programa-de-afiliados-mercado-livre-como-funciona-comissao-afiliados-ml/) e [Afiliados Mercado Livre](https://afiliadosmercadolivre.com/onde-divulgar-link-afiliado-mercado-livre/)); [Google Play: declaração de anúncios](https://support.google.com/googleplay/android-developer/answer/9859455) e [conteúdo de usuários](https://support.google.com/googleplay/android-developer/answer/9876937); [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/); [Migalhas: guia CONAR 2026](https://www.migalhas.com.br/depeso/456124/guia-conar-2026-o-que-todo-influenciador-precisa-saber-agora) e [UAI: link de afiliado é publicidade](https://www.uai.com.br/networking-e-negocios/2026/09/23/ganha-comissao-com-link-de-afiliado-para-o-conar-isso-ja-e-publicidade/); [Open-Meteo: termos](https://open-meteo.com/en/terms) e [preços](https://open-meteo.com/en/pricing).

- **P23 — Administração do app (acompanhar o uso). Registrada em 18/12/2026. Feito: os campos de medida (migration 024, app 0.3.0). Falta: a tela e a `admin_stats`.** Uma tela para quem administra o Ponto ver como o app está sendo usado e se está funcionando, sem abrir o painel do Supabase. As lojas permitem uma área escondida de administração. O cuidado é com a privacidade.

  **Princípios.**
  - **Só números agregados.** O administrador vê "120 pessoas ativas nos últimos 7 dias", e não quem foi a qual evento. Ficam de fora:
    - nome, e-mail e foto;
    - eventos, grupos e listas de uma pessoa;
    - os dados de emergência e de saúde, e quem os abriu (012);
    - o texto do "Parei no caminho".
  - **Grupos pequenos não aparecem.** Uma contagem menor que 5 aparece como "menos de 5", para um número não revelar uma pessoa (por exemplo, "1 conta excluída hoje").
  - **Primeira versão sem ações:** nada de bloquear conta ou apagar evento. Se a P22 sair, a remoção de indicações denunciadas entra aqui, com registro de quem removeu.
  - **Política de privacidade:** hoje a spec diz que o app não mede uso (seção 13). Com esta tela, a política passa a dizer que há estatísticas agregadas de uso, sem identificar pessoas, para melhorar o app (legítimo interesse, LGPD art. 7º, IX).

  **Quem é administrador.**
  - Tabela `app_admins` (`user_id`, `added_at`, `added_by`), com RLS e sem policies: só `service_role` grava. A primeira pessoa é incluída por SQL no painel do Supabase. Ninguém vira administrador mudando o próprio perfil, e a coluna não fica em `profiles`.
  - `public.is_app_admin()`: o app usa para mostrar ou esconder a entrada "Administração" no Perfil.
  - `public.admin_stats(p_days int default 30)`: `security definer`, recusa com `ERR_NOT_ADMIN` quem não está em `app_admins` e devolve um `jsonb` com os números abaixo. Esconder a tela não é a proteção: a função é que recusa.
  - Exclusão de conta (10.3) tira a pessoa de `app_admins`.

  **O que a tela mostra** (Perfil → "Administração", período de 7, 30 ou 90 dias):

  | Bloco | Números | Fonte hoje |
  |---|---|---|
  | **Pessoas** | contas no total e novas por semana; ativas em 7 e 30 dias; contas excluídas no período | `profiles` (`created_at`, `deleted_at`); "ativa" pede um campo novo (abaixo) |
  | **Eventos** | criados, cancelados e encerrados; confirmados por evento (média); eventos com pino; duração média | `events`, `event_participants` |
  | **Meta do MVP** | % dos confirmados que atualizaram o status no prazo; % das marcações feitas pelo botão da notificação, pelo app e pelo automático (P19) | `event_status_log`; o canal pede um campo novo (abaixo) |
  | **Recursos** | grupos e tamanho médio; votações criadas e votos; listas do que levar usadas; saídas do grupo (022); "Sem confirmação" no fim (021) | tabelas de cada recurso |
  | **Avisos (push)** | enviados, com falha e descartados, por tipo; tokens ativos por plataforma | `push_deliveries`, `device_tokens` |
  | **Versões** | aparelhos por versão do app (para saber quando dá para parar de dar suporte a uma versão antiga) | pede um campo novo (abaixo) |
  | **Previsão do tempo** | buscas na Open-Meteo por dia, comparadas ao limite gratuito de 10 mil | `forecast_cache` só guarda a última busca: pede um contador |
  | **Erros** | atalho para o Sentry | Sentry |

  **Campos de medida (feitos na migration 024 e no app 0.3.0).** Os dados só existem a partir da 0.3.0; antes disso os campos ficam nulos.
  1. **Canal do status:** `event_status_log.channel`: `app` (botão no painel), `push_action` (botão da notificação) ou `auto` (localização, P19). `set_readiness` recebe `p_channel`, opcional; o automático é sempre `auto`. Status que saiu da fila sem internet guarda o canal onde foi marcado. Nulo nas mudanças do sistema e no app 0.2.1. É o que permite medir a meta do MVP (seção 1).
  2. **Pessoa ativa:** `profiles.last_active_on date`, só o dia no fuso da pessoa, sem hora. O app chama `mark_active()` ao abrir e ao voltar, no máximo uma vez por dia, e o banco só grava se o dia mudou.
  3. **Versão do app:** `device_tokens.app_version` (ex.: `0.3.0 (5)`) e `update_id` (o EAS Update rodando; nulo se for o código do APK), enviados por `register_push_token` a cada abertura com login. O app antigo, sem os parâmetros, não apaga o que já foi gravado.
  4. **Contador da previsão:** uma linha por dia (UTC) em `forecast_calls (day, calls)`, só `service_role`. A função `forecast` chama `count_forecast_call()` antes de cada busca na Open-Meteo; se a contagem falhar, a previsão sai do mesmo jeito.

  **Mais adiante, se fizer falta:** gráficos por semana; exportar CSV; um segundo nível de administração com ações (bloquear conta por abuso, apagar conteúdo denunciado), com registro de quem fez o quê; e entrada do administrador com segundo fator.

- **P24 — Evento público (gente de fora vê o evento e pede para participar). Sugestão (27/12/2026), para uma versão futura; nada feito.** Hoje todo evento é privado: só vê quem foi convidado ou recebeu o link. Mas o link já é uma entrada livre: quem o recebe entra direto, sem aprovação (`join_event`). A ideia é o organizador abrir o evento para gente de fora (um pedal aberto, um treino que quer gente nova), com controle de quem entra.
  - **Vale a pena?** Sim, para grupos que querem crescer; é como clubes de pedal e corrida divulgam treinos. Os riscos são reais: estranhos sabendo onde e quando um grupo com bikes caras vai estar, spam, perfis falsos, e as regras das lojas para conteúdo de usuários. Por isso: privado por padrão, aprovação por padrão, local exato só para quem foi aceito, e em duas fases.
  - **Fase 1 — público pelo link, com aprovação (pouco risco).** Sem lista aberta: o evento só é achado por quem recebe o link (WhatsApp, Instagram). O link mostra o resumo e "Pedir para participar" em vez de entrar direto, e quem organiza aceita ou recusa. Cobre a maior parte do uso.
  - **Fase 2 — aba "Explorar" (mais risco).** Lista os eventos públicos dos próximos 30 dias perto da pessoa, com filtro de esporte. Só depois da fase 1 rodando e da moderação (abaixo) pronta.
  - **Na criação e depois:** chave "Evento público" no Novo evento, **desligada por padrão**, com uma linha dizendo quem vê. Dá para tornar público, ou privado de novo, até o início. Quem pode: o organizador e, em evento de grupo, o dono e os admins do grupo (os mesmos de `can_decide_polls`), e só se o grupo permitir eventos públicos (configuração do grupo, desligada por padrão). Voltar a privado tira o evento da lista e recusa os pedidos pendentes, sem push; quem já foi aceito continua.
  - **Como se entra:** "Com aprovação" (padrão) ou "Entrada livre". Limite de vagas opcional; com o evento cheio, o pedido vai para a lista de espera e é aceito na ordem quando abre vaga.
  - **O que quem é de fora vê** (pelo link, antes de ser aceito): título, esporte, dia e hora, região (bairro e cidade, ou o pino arredondado a cerca de 1 km), descrição, nome e foto do organizador e do grupo, quantos confirmaram (só o número), itens obrigatórios e a rota, se o organizador marcar como pública. **Não vê:** a lista de participantes, os status em tempo real, o pino exato, as votações, os recados de "Parei no caminho" e os dados de emergência. Tudo isso só depois de aceito.
  - **O pedido:** recado opcional de até 140 caracteres ("pedalo a 30 km/h, tenho speed"). Organizador e líderes recebem push e veem nome, foto, recado, amigos em comum e se a pessoa já participou de eventos do grupo. Aceita: a pessoa recebe push e passa a ver o painel. Recusada: sem aviso, para não expor; o pedido some depois do evento e ela não pode pedir de novo no mesmo evento.
  - **Controles e segurança:**
    1. **Local exato só para aceitos.** O pino e o ponto de encontro detalhado aparecem só depois da aprovação, contra assalto a grupos de ciclistas.
    2. **Bloquear:** quem organiza remove e bloqueia uma pessoa; bloqueada, ela não vê mais os eventos públicos dele nem do grupo e não pede para entrar.
    3. **Denunciar:** qualquer pessoa denuncia um evento público ou um pedido (spam, golpe, conteúdo impróprio). As denúncias vão para a administração (P23), onde um admin do app esconde o evento. As lojas exigem denúncia, bloqueio e moderação para conteúdo de usuários (tabela da P22).
    4. **Limites contra abuso:** até 5 eventos públicos criados por semana e 20 pedidos por dia por pessoa; conta com menos de 24 h não cria evento público.
    5. **Dados de emergência:** o padrão `confirmed` (10.2.1) abre os dados de saúde para quem confirmou no mesmo evento, o que num evento público incluiria estranhos. Regra: em evento público, quem entrou por pedido não lê dados de emergência de ninguém; o organizador e os líderes continuam lendo, como hoje.
    6. **Termos:** criar o primeiro evento público pede aceitar regras de uso (sem venda, sem conteúdo ofensivo, o organizador responde pelo evento). Também é exigência das lojas.
  - **No banco (esboço):** `events.visibility` (`private` | `public`, padrão `private`), `events.join_policy` (`approval` | `open`), `events.capacity?` e `groups.allow_public_events` (padrão false). Tabelas `event_join_requests` (`event_id`, `user_id`, `note`, `status` `pending` | `accepted` | `declined` | `waitlist`, `decided_by`, `decided_at`), `user_blocks` e `reports`. Funções `set_event_visibility`, `request_to_join`, `decide_join_request`, `get_public_event(p_invite_code)` (versão reduzida do `get_invite`) e, na fase 2, `list_public_events(lat, lng, raio, de, até)`, sem dado de participante e com o pino arredondado. O pino exato nunca sai por função pública.
  - **Pushes novos:** `join_request` (para organizador e líderes, agrupado: "3 pedidos para {título}") e `join_accepted` (para quem pediu).
  - **Em aberto:** (1) a página do evento público aparece na web para quem não tem conta, ou só no app? (2) menores de 18 podem pedir para entrar? (3) a fase 2 usa a cidade do perfil ou a localização do celular?

- **P25 — "Está chegando": aviso quando alguém está a poucos minutos do ponto. Sugestão (27/12/2026), para uma versão futura; nada feito.** Exemplo: o encontro é na Praça do Japão e o grupo quer saber quem está quase lá, sem ninguém precisar mandar mensagem. Não precisa de rota em andamento: usa as cercas da marcação automática (P19), que o Android vigia com o app fechado e quase sem gastar bateria.
  - **Como funciona:** ao marcar "A caminho", o app registra mais uma cerca em volta do pino, maior que a de chegada (cerca `c`, além da de 300 m do "No ponto" e da de 1 km da saída do grupo, R-26). Entrar nela manda ao grupo "{nome} está chegando (a uns 1,5 km)". Depois, a cerca de 200 m marca "No ponto", como hoje.
  - **Tamanho da cerca** (o que se anda em uns 5 minutos): bike ~1,5 km (20 km/h), a pé ~400 m, corrida ~800 m, carro na cidade ~2,5 km. Padrão pelo tipo do evento, com opção de o organizador mudar no Novo evento. Nunca menor que 2 vezes a cerca de chegada, para os dois avisos não saírem juntos.
  - **Texto em distância, não em minutos:** a cerca mede linha reta, e um rio ou uma via expressa no meio muda o tempo de verdade. "A uns 1,5 km" é sempre verdade; "a 5 minutos" pode não ser.
  - **Regras:** só em evento com pino; só para quem está confirmado, "A caminho" e com a marcação automática ligada; um aviso por pessoa por evento; não sai se a pessoa já está "No ponto" ou "Parei no caminho", nem se a cerca disparou antes do alerta. Quem recebe: os mesmos do aviso do grupo (9.1.2), confirmados e "talvez", sem quem silenciou o evento ou desligou os avisos do grupo. No painel, a pessoa aparece com "chegando" ao lado do "A caminho".
  - **Começar dentro da cerca:** quem marca "A caminho" já perto da praça (menos de 1,5 km) não gera aviso; o Android avisa o estado inicial e o app ignora, como já faz com a cerca de saída do grupo.
  - **No banco (esboço):** `event_participants.approaching_at` (quando entrou na cerca, só uma vez) e uma função `mark_approaching(p_event)`, que confere as regras, grava e enfileira o push `approaching` (sai pela fila e pelo worker de sempre, com dedupe por pessoa e evento). Coluna `events.approach_radius_m?` se o organizador escolher o tamanho.
  - **Depois (fase 3):** o tempo real pelo caminho, acompanhando a posição de quem está "A caminho" e consultando um serviço de rotas (Google ou Mapbox). Mais preciso, mas gasta mais bateria, tem custo por consulta e manda a posição para fora do celular com frequência. É o "ETA" já previsto para a fase 3 (seção 1).
- **P26 — Resumo do pedal pelo Strava ou pelo arquivo .fit. Sugestão (27/12/2026), para uma versão futura; nada feito.** Hoje o único dado do pedal em si é a distância, opcional, que a pessoa digita ao tocar em "Finalizei" (R-ST3). A ideia é preencher os números do pedal sem ninguém digitar e mostrar no fim do evento um resumo do grupo, por exemplo "42 km, 680 m de subida, 1h52 em movimento".
  - **O que dá para ter:** distância, tempo em movimento, subida acumulada e velocidade média (e máxima). Frequência cardíaca, potência e cadência só para quem tem os sensores; ficam de fora do resumo do grupo.
  - **1º Strava (caminho principal):** a maioria já manda a atividade sozinha do Garmin, Wahoo ou Coros para o Strava. A pessoa conecta a conta uma vez no Perfil (OAuth); depois do "Finalizei", o app busca a atividade dela que cruza o horário do evento e preenche os números. Usa as tabelas `external_connections` e `external_connection_tokens`, que já existem sem uso (seção 2.2). Se houver mais de uma atividade no horário, a pessoa escolhe. O token fica só no servidor (Edge Function), nunca no app.
  - **2º .fit ou .gpx pelo "Compartilhar" do Android (complemento):** para quem não usa Strava. A pessoa compartilha o arquivo do app do aparelho para o GIRO LR, e o app lê o resumo no próprio celular. Pegar o .fit no celular é difícil (o Garmin Connect e o Wahoo não oferecem isso com facilidade), então poucos vão usar.
  - **Depois:** Health Connect, do Android. Recebe dados do Garmin e de outros apps, mas a distância e a subida chegam de forma irregular.
  - **Privacidade:** o arquivo e a atividade trazem o trajeto completo, que mostra onde a pessoa mora. Lemos só os números e descartamos o trajeto; o banco guarda só o resumo. Nada é buscado sem a pessoa ter conectado a conta ou compartilhado o arquivo.
  - **No banco (esboço):** em `event_participants`, além de `distance_km`: `moving_time_s?`, `elevation_gain_m?`, `avg_speed_kmh?` e `activity_source?` (`manual` | `strava` | `file`). A distância vinda do Strava ou do arquivo substitui a digitada, e a pessoa ainda pode corrigir. No painel encerrado, o resumo do grupo soma e tira a média só de quem tem dados.

- **P27 — Destino do pedal: marcar a chegada no destino. Sugestão (29/12/2026), para uma versão futura; nada feito.** No pedal de 29/12 o encontro foi no Shopping Jockey e o destino era a Praça de Quatro Barras. O app só vigia o ponto de encontro, o lugar de saída e a volta para casa; o destino não tem cerca, então ninguém é marcado ao chegar lá.
  - **Como seria:** campo opcional "Destino" no evento, com pino (o mesmo "Achar pelo nome" ou link do mapa do ponto de encontro). Com a marcação automática ligada, o celular vigia uma cerca de ~300 m no destino, a partir da saída do grupo (R-26) ou do início. Entrar nela grava a chegada ao destino e avisa o grupo uma vez: "{nome} chegou em Praça de Quatro Barras". No painel, a pessoa aparece com "no destino" e a hora.
  - **Não é um status novo:** "No ponto" e "Finalizei" continuam como estão. A chegada ao destino é só uma marca a mais (`event_participants.destination_at?`), e o fim automático continua sendo a volta para casa.
  - **Regras:** só para quem está "No ponto" ou "A caminho" depois do início; uma vez por pessoa; não sai para quem marcou "Parei no caminho". Quem recebe: os mesmos do aviso do grupo (9.1.2), sem quem silenciou o evento.
  - **No banco (esboço):** `events.destination_name?`, `destination_latitude?`, `destination_longitude?`; `mark_destination(p_event)` (só com o destino definido e depois do início), que grava e enfileira o push `destination_arrived` pela fila de sempre, com dedupe por pessoa e evento.
  - **Depois:** paradas no caminho (mais de um ponto, como um café no meio do pedal), e o título do evento sugerido pelo destino ("Pedal até Quatro Barras").

## 15. Plano de testes

### 15.1 Banco (pgTAP, rodando com `supabase test db`)
- **RLS:** com dois usuários (A organizador, B participante) e um terceiro sem relação (C):
  - C não lê o evento, os participantes nem o histórico;
  - B não altera o status de A;
  - ninguém escreve direto nas tabelas;
  - histórico sem UPDATE;
  - `anon` só executa `get_invite`.
- **Funções:** cada transição válida e inválida da seção 4.2; `distance_km` fora da faixa; `set_readiness` sem estar `confirmed`; cada código `ERR_*` da seção 7.
- **Idempotência:** `run_alert` e `apply_timeout` duas vezes → mesmo estado, histórico e pushes sem duplicatas.
- **Reagendamento:** mudar `starts_at` reagenda os jobs; mudar depois do alerta não reenvia push a quem já recebeu.
- **Concorrência:** duas chamadas de `claim_due_jobs` (e de `claim_push_batch`) em paralelo não pegam o mesmo item.
- **Exclusão de conta:** perfil anonimizado sobrevive à exclusão em `auth.users`; histórico mantido.

- **Saída do grupo (022):** metade de quem chegou (1 de 3 não basta, 2 de 3 sim); líder que sai; botão "Grupo saiu" de admin (membro recebe `ERR_NOT_ORGANIZER`, antes do alerta `ERR_TOO_EARLY`); uma saída por pessoa e nenhuma depois que o grupo saiu; aviso só para quem não chegou; `group_departed_late` para quem chega depois e descarte do aviso anterior; evento cancelado sem aviso.

- **Previsão do tempo (023):** `forecast_cache` só para `service_role` (`authenticated` e `anon` não leem nem gravam) e coordenada dentro da faixa.

> As migrations `003` a `023` são validadas com um roteiro SQL equivalente (362 verificações) num Postgres 17 com uma imitação mínima do Supabase. O roteiro está em [`supabase/tests-local/`](../supabase/tests-local/README.md). Falta transformar o roteiro em pgTAP e rodar no Supabase de verdade.

### 15.2 Worker (Deno test, com o Expo Push simulado)

> Em `supabase/functions/_testes/` (34 testes): textos e fusos (inclusive "O grupo saiu há 10 min"), lotes de 100, `DeviceNotRegistered`, erro HTTP do Expo, jobs com falha e recibos. A dedupe e o backoff ficam no banco e são cobertos pelo roteiro SQL (15.1).

- Envia uma vez por usuário mesmo com o job reexecutado.
- Faz o backoff depois de erro e marca `failed` depois de 5 tentativas.
- Recupera jobs e entregas travados.

### 15.3 App
- Testes unitários: fila offline, regras do fim do evento (`testes/fim.test.mjs`) e cercas, inclusive a de saída do ponto (`testes/cercas.test.mjs`), e previsão do tempo (`testes/previsao.test.mjs`: o recorte das horas da Edge Function, com fusos de meia hora, e os textos e avisos do card), feitas (`npm test` em `app/`, com o `node --test`). Faltam o cálculo do resumo nas duas políticas e a formatação por fuso.
- E2E (Maestro): login por e-mail → criar evento → abrir convite em outro usuário → confirmar → mudar status → ver no painel.

### 15.4 Prova de conceito em aparelho real (antes de tudo)
Matriz: Android (app aberto / em segundo plano / fechado) × iOS (os mesmos três), e iOS com o modo Foco ligado. Em cada caso, verificar:
- se o push chega no horário;
- se os 3 botões aparecem;
- se o toque grava no servidor sem abrir o app;
- quanto tempo leva.

O resultado decide entre a seção 9.2 e o plano B.

**Resultado no Android (10/12/2026, projeto de teste, APK preview):** aprovado. Com o app fechado e com a tela bloqueada, o push chegou com os 3 botões, e o toque gravou o status sem abrir o app (testado com "Me preparando" e "Não vou"). O push saiu cerca de 1 s depois do horário do alerta, e o status ficou gravado cerca de 30 s depois, contando o tempo até a pessoa tocar. Duas lições: o push de prontidão no Android precisa ir só com dados (seção 9.1), e o Android mostra no máximo 3 botões. Falta o iOS.

## 16. Ordem de entrega

1. Prova de conceito de notificação (seção 15.4), em 1 a 2 dias.
2. Projeto Supabase de teste: rodar `001` a `003` e escrever os testes pgTAP (seção 15.1).
3. Telas T1–T8 com dados reais.
4. Edge Functions `dispatch-jobs`, `delete-account` e `forecast`, e os crons.
5. Página web do convite e deep links.
6. Teste com um grupo real de pedal (4 encontros) e ajustes.
7. Consulta de nome (INPI, lojas, domínio) e publicação.

## 17. Contas e configuração necessárias
Supabase (com `pg_cron` e `pg_net` ativados, e o provedor Google com "Allow manual linking"), Expo (EAS), Firebase (FCM), Google Cloud (Client IDs OAuth Web e Android e a tela de consentimento, 10.1), Apple Developer (push, Time Sensitive e Associated Domains), Google Play Console, um domínio com o subdomínio de convite e o Sentry.
