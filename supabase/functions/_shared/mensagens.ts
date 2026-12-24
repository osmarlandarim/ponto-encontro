// Monta as mensagens do Expo Push a partir das linhas de claim_push_batch.
// Textos em pt-BR (SPEC seção 9). Horários no fuso de quem recebe.

export type PushKind =
  | "readiness"
  | "event_cancelled"
  | "event_rescheduled"
  | "late_departure"
  | "event_invite"
  | "friend_request"
  | "group_invite"
  | "status_update"
  | "emergency_view"
  | "poll_opened"
  | "poll_reminder"
  | "poll_result"
  | "poll_tie"
  | "required_added"
  | "finish_check"
  | "participant_stopped"
  | "group_departed"        // 022: o grupo saiu do ponto (para quem não chegou)
  | "group_departed_late";  // 022: chegou depois que o grupo saiu

/** Dados das votações (migration 013) e da lista do que levar (020), no payload. */
export interface DadosExtras {
  poll_id?: string;
  title?: string;
  closes_at?: string;
  label?: string;
  votes?: number;
  manual?: boolean;
  no_votes?: boolean;
  polls?: string[];     // event_invite: votações abertas do evento
  required?: string[];  // event_invite: itens obrigatórios
  reminder?: boolean;   // event_invite: lembrete de quem organiza (025)
  items?: string[];     // required_added: os obrigatórios novos
  list_done?: number;   // readiness: andamento da lista da pessoa
  list_total?: number;
  missing?: string[];   // readiness: obrigatórios ainda não marcados
  note?: string;        // participant_stopped: recado de quem parou
  departed_at?: string; // group_departed(_late): quando o grupo saiu do ponto
}

/** Uma linha devolvida por claim_push_batch. */
export interface Entrega {
  delivery_id: string;
  event_id: string | null;
  user_id: string;
  kind: PushKind;
  event_title: string | null;
  starts_at: string | null;
  timeout_at: string | null;
  timezone: string;
  tokens: string[];
  platforms?: string[];        // 'ios' | 'android', na mesma ordem de tokens
  subject_name: string | null;
  group_id: string | null;
  group_name: string | null;
  subject_status?: string | null;           // status_update: o status de quem mudou
  counts?: Record<string, number> | null;   // status_update: confirmados por status
  payload?: DadosExtras | null;             // votações e lista do que levar
}

/** Mensagem no formato da API do Expo (sem o campo `to`). */
export interface Conteudo {
  title: string;
  body: string;
  data: Record<string, string>;
  sound?: "default";
  priority?: "default" | "high";
  channelId?: string;
  categoryId?: string;
  interruptionLevel?: "active" | "time-sensitive";
}

export interface MensagemExpo extends Partial<Omit<Conteudo, "data">> {
  to: string;
  data: Record<string, string>;
}

const FUSO_PADRAO = "America/Sao_Paulo";

function fusoValido(tz: string): string {
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
    return tz;
  } catch {
    return FUSO_PADRAO;
  }
}

/** "07:30" */
export function hora(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: fusoValido(tz),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** "sáb., 13/12" */
export function dia(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: fusoValido(tz),
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(iso));
}

/** "agora há pouco", "há 10 min", "há 1 h", "há 1 h 5 min" */
export function haQuantoTempo(iso: string, agora: Date): string {
  const min = Math.max(0, Math.floor((agora.getTime() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `há ${h} h ${m} min` : `há ${h} h`;
}

/** " Tem votação: Rota e Parada do café." (vazio se não houver) */
export function votacoesAbertas(titulos: string[] | null | undefined): string {
  const t = (titulos ?? []).filter(Boolean);
  if (t.length === 0) return "";
  const lista = t.length === 1 ? t[0] : `${t.slice(0, -1).join(", ")} e ${t[t.length - 1]}`;
  return ` Tem votação: ${lista}.`;
}

/** O que o aviso do grupo diz de quem mudou de status. */
const FRASE_STATUS: Record<string, string> = {
  preparing: "está se preparando",
  on_the_way: "está a caminho",
  arrived: "chegou no ponto",
  cannot_go: "não vai mais",
};

/** "1 no ponto, 3 a caminho, 2 se preparando" (só os confirmados). */
export function resumoDoGrupo(counts: Record<string, number> | null | undefined): string {
  const c = counts ?? {};
  const partes: string[] = [];
  if (c.arrived) partes.push(`${c.arrived} no ponto`);
  if (c.on_the_way) partes.push(`${c.on_the_way} a caminho`);
  if (c.preparing) partes.push(`${c.preparing} se preparando`);
  if (c.cannot_go) partes.push(c.cannot_go === 1 ? "1 não vai" : `${c.cannot_go} não vão`);
  return partes.join(", ");
}

/** "Capacete, Luz e Colete"; acima de 3, "Capacete, Luz, Colete e mais 2". */
export function enumerar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  if (itens.length <= 3) return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
  return `${itens.slice(0, 3).join(", ")} e mais ${itens.length - 3}`;
}

/** " Lista: 3 de 7. Falta o obrigatório: Colete." (vazio se a pessoa não tem lista) */
function andamentoDaLista(p: DadosExtras | null | undefined): string {
  if (!p?.list_total) return "";
  const falta = p.missing ?? [];
  const obrigatorio = falta.length === 0 ? ""
    : ` ${falta.length === 1 ? "Falta o obrigatório" : "Faltam os obrigatórios"}: ${enumerar(falta)}.`;
  return ` Lista: ${p.list_done ?? 0} de ${p.list_total}.${obrigatorio}`;
}

/** Conteúdo do push de uma entrega. `agora` permite testar o texto pós-prazo. */
export function montarConteudo(e: Entrega, agora: Date = new Date()): Conteudo {
  const tz = e.timezone;
  const titulo = e.event_title ?? "";
  const quem = e.subject_name ?? "Alguém";

  switch (e.kind) {
    case "readiness": {
      // Quem confirmou depois do prazo (R-08) recebe o corpo sem o horário limite.
      const noPrazo = e.timeout_at !== null && new Date(e.timeout_at) > agora;
      return {
        title: `${titulo} às ${hora(e.starts_at!, tz)}`,
        body: (noPrazo
          ? `Como você está? Responda até ${hora(e.timeout_at!, tz)}.`
          : "Como você está?") + andamentoDaLista(e.payload),
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        priority: "high",
        channelId: "readiness",
        categoryId: "readiness",
        interruptionLevel: "time-sensitive",
      };
    }
    case "late_departure":
      return {
        title: `${quem} saiu atrasado`,
        body: `${titulo}: ${quem} está a caminho. Combinem onde se encontrar.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
      };
    case "group_departed": {
      // subject_name: o organizador/admin que saiu ou tocou em "Grupo saiu"; nulo pela regra da metade
      const as = e.payload?.departed_at ? ` às ${hora(e.payload.departed_at, tz)}` : "";
      return {
        title: e.subject_name ? `${quem} saiu do ponto com o grupo` : "O grupo saiu do ponto",
        body: `${titulo}: o grupo saiu${as}. Combine onde encontrar no caminho.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        priority: "high",
        interruptionLevel: "time-sensitive",
      };
    }
    case "group_departed_late": {
      const quando = e.payload?.departed_at;
      return {
        title: quando ? `O grupo saiu ${haQuantoTempo(quando, agora)}` : "O grupo já saiu",
        body: `${titulo}: ${quando ? `saiu do ponto às ${hora(quando, tz)}. ` : ""}Combine onde encontrar no caminho.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        priority: "high",
      };
    }
    case "status_update": {
      const resumo = resumoDoGrupo(e.counts);
      return {
        title: `${quem} ${FRASE_STATUS[e.subject_status ?? ""] ?? "atualizou o status"}`,
        body: resumo ? `${titulo} · ${resumo}` : titulo,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        channelId: "group",
      };
    }
    case "event_cancelled":
      return {
        title: `${titulo} foi cancelado`,
        body: `O encontro de ${dia(e.starts_at!, tz)} às ${hora(e.starts_at!, tz)} não vai mais acontecer.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
      };
    case "event_rescheduled":
      return {
        title: `${titulo}: novo horário`,
        body: `Agora é ${dia(e.starts_at!, tz)} às ${hora(e.starts_at!, tz)}.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
      };
    case "event_invite": {
      const obrigatorios = e.payload?.required ?? [];
      return {
        // Lembrete (025): mesmo push e mesmos botões, outro título
        title: e.payload?.reminder ? `${quem} está esperando sua resposta` : `${quem} convidou você`,
        body: `${titulo}, ${dia(e.starts_at!, tz)} às ${hora(e.starts_at!, tz)}.${votacoesAbertas(e.payload?.polls)}${
          obrigatorios.length ? ` Obrigatório levar: ${enumerar(obrigatorios)}.` : ""
        } Você vai?`,
        // required: o app troca o botão "Vou" por um que abre o app e mostra os itens
        data: { kind: e.kind, event_id: e.event_id!, ...(obrigatorios.length ? { required: "1" } : {}) },
        sound: "default",
        categoryId: obrigatorios.length ? "invite_required" : "invite",   // botões Vou, Talvez e Não vou (app/src/notificacoes.ts)
      };
    }
    case "friend_request":
      return {
        title: `${quem} quer ser seu amigo`,
        body: "Aceite para convidar um ao outro para os encontros.",
        data: { kind: e.kind },
        sound: "default",
      };
    case "group_invite":
      return {
        title: `${quem} chamou você para um grupo`,
        body: e.group_name ?? "",
        data: { kind: e.kind, group_id: e.group_id! },
        sound: "default",
      };
    case "emergency_view":
      return {
        title: `${quem} abriu seus dados de emergência`,
        body: titulo,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        priority: "high",
      };
    case "finish_check":
      return {
        title: "Já finalizou?",
        body: `${titulo}: passou do horário previsto. Avise o grupo se você já voltou.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        categoryId: "finish_check",   // botões Finalizei e Ainda não (app/src/notificacoes.ts)
      };
    case "participant_stopped":
      return {
        title: `${quem} parou no caminho`,
        body: e.payload?.note ? `${titulo}: "${e.payload.note}"` : `${titulo}: não vai continuar.`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
        priority: "high",
      };
    case "required_added": {
      const itens = e.payload?.items ?? [];
      return {
        title: `${itens.length > 1 ? "Novos itens obrigatórios" : "Novo item obrigatório"}: ${enumerar(itens)}`,
        body: `${titulo} · já está na sua lista do que levar`,
        data: { kind: e.kind, event_id: e.event_id! },
        sound: "default",
      };
    }
    case "poll_opened":
    case "poll_reminder":
    case "poll_result":
    case "poll_tie": {
      const v = e.payload ?? {};
      const nome = v.title ?? "Votação";
      const prazo = v.closes_at ? `fecha ${dia(v.closes_at, tz)} às ${hora(v.closes_at, tz)}` : "";
      const corpo = (resto: string) => [titulo, resto].filter(Boolean).join(" · ");
      const data = { kind: e.kind, event_id: e.event_id! };
      if (e.kind === "poll_opened") return { title: `Vote: ${nome}`, body: corpo(prazo), data, sound: "default" };
      if (e.kind === "poll_reminder") return { title: `Falta seu voto: ${nome}`, body: corpo(prazo), data, sound: "default" };
      if (e.kind === "poll_tie") {
        return {
          title: v.no_votes ? `Ninguém votou: ${nome}` : `Empate: ${nome}`,
          body: corpo("escolha a opção final"), data, sound: "default",
        };
      }
      const votos = v.manual ? "escolhida pela organização" : v.votes === 1 ? "1 voto" : `${v.votes ?? 0} votos`;
      return { title: `${nome}: ${v.label ?? ""}`, body: corpo(votos), data, sound: "default" };
    }
    default: {
      const desconhecido: never = e.kind;
      throw new Error(`kind desconhecido: ${desconhecido}`);
    }
  }
}

/**
 * No Android vão só com dados (ver soDados): prontidão, convite e "Já finalizou?",
 * para ter os botões; aviso do grupo, para o app trocar a notificação anterior do mesmo
 * evento em vez de empilhar uma nova a cada mudança.
 */
const SO_DADOS_NO_ANDROID = new Set<Entrega["kind"]>(["readiness", "event_invite", "status_update", "finish_check"]);

/**
 * Prontidão, convite e aviso do grupo no Android vão só com dados. Com título/corpo o Expo envia uma
 * "notification message" do FCM: com o app fechado o próprio Android desenha
 * a notificação e ignora a categoria, e os botões não aparecem. Só com
 * dados, a tarefa do app recebe o push e mostra a notificação com os botões
 * (app/src/notificacoes.ts, apresentarDoPush). Título e corpo vão em
 * "titulo"/"corpo" (não "title"/"body"), para o expo-notifications não
 * apresentar sozinho uma notificação sem botões.
 */
function soDados(e: Entrega, c: Conteudo, to: string): MensagemExpo {
  return {
    to,
    priority: "high",          // FCM de alta prioridade: entrega mesmo com o aparelho em repouso
    data: { ...c.data, id: e.delivery_id, titulo: c.title, corpo: c.body },
  };
}

/** Uma mensagem por token do destinatário. */
export function montarMensagens(e: Entrega, agora: Date = new Date()): MensagemExpo[] {
  const conteudo = montarConteudo(e, agora);
  return e.tokens.map((to, i) =>
    SO_DADOS_NO_ANDROID.has(e.kind) && e.platforms?.[i] === "android"
      ? soDados(e, conteudo, to)
      : { to, ...conteudo }
  );
}
