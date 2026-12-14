// Lógica do worker (SPEC seção 8), separada do Supabase para poder testar.

import { emLotes, enviar, buscarRecibos, LIMITE_ENVIO, LIMITE_RECIBOS, type Fetch, type Ticket } from "./expo.ts";
import { montarMensagens, type Entrega, type MensagemExpo } from "./mensagens.ts";
import { log } from "./log.ts";

export interface Job { event_id: string; kind: "alert" | "timeout" }
export interface TicketGravado { token: string; ticket_id: string }
export interface EntregaEnviada { id: string; tickets: TicketGravado[]; sent_at: string }

/** O que o worker precisa do banco (implementado em supabase.ts). */
export interface Banco {
  claimDueJobs(limite: number): Promise<Job[]>;
  runPollTasks(): Promise<number>;
  runEventClosing(): Promise<number>;
  runAlert(eventId: string): Promise<number>;
  applyTimeout(eventId: string): Promise<number>;
  finishJob(eventId: string, kind: Job["kind"], erro: string | null): Promise<void>;
  claimPushBatch(limite: number): Promise<Entrega[]>;
  completePush(deliveryId: string, tickets: TicketGravado[], erro: string | null): Promise<void>;
  desativarTokens(tokens: string[]): Promise<void>;
  listarSemRecibo(limite: number, enviadasAntesDe: Date): Promise<EntregaEnviada[]>;
  marcarRecibosVerificados(ids: string[]): Promise<void>;
}

export interface OpcoesExpo { accessToken?: string; fetch?: Fetch }

const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------
// Jobs: alerta e timeout
// ---------------------------------------------------------------------------
export async function processarJobs(banco: Banco, limite = 50) {
  const jobs = await banco.claimDueJobs(limite);
  let ok = 0, falhas = 0;
  for (const job of jobs) {
    try {
      const n = job.kind === "alert"
        ? await banco.runAlert(job.event_id)
        : await banco.applyTimeout(job.event_id);
      await banco.finishJob(job.event_id, job.kind, null);
      log("job", { event_id: job.event_id, kind: job.kind, participantes: n });
      ok++;
    } catch (e) {
      falhas++;
      log("job_erro", { event_id: job.event_id, kind: job.kind, erro: msgErro(e) });
      try {
        await banco.finishJob(job.event_id, job.kind, msgErro(e));
      } catch (e2) {
        // Sem finish_job o job fica 'running' e volta à fila em 5 min.
        log("job_erro", { event_id: job.event_id, kind: job.kind, erro: msgErro(e2) });
      }
    }
  }
  return { jobs: jobs.length, ok, falhas };
}

// ---------------------------------------------------------------------------
// Envio de um lote de entregas
// ---------------------------------------------------------------------------
export async function enviarEntregas(
  banco: Banco,
  entregas: Entrega[],
  expo: OpcoesExpo = {},
  agora: Date = new Date(),
) {
  // Uma mensagem por token; guarda de qual entrega veio cada uma.
  const itens: { entrega: Entrega; msg: MensagemExpo }[] = [];
  const erroDeMontagem = new Map<string, string>();
  for (const e of entregas) {
    try {
      for (const msg of montarMensagens(e, agora)) itens.push({ entrega: e, msg });
    } catch (err) {
      erroDeMontagem.set(e.delivery_id, msgErro(err));
    }
  }

  const tickets = new Map<string, TicketGravado[]>();
  const erros = new Map<string, string>();
  const tokensMortos: string[] = [];

  for (const lote of emLotes(itens, LIMITE_ENVIO)) {
    let resposta: Ticket[];
    try {
      resposta = await enviar(lote.map((i) => i.msg), expo);
    } catch (e) {
      for (const i of lote) erros.set(i.entrega.delivery_id, msgErro(e));
      continue;
    }
    resposta.forEach((t, idx) => {
      const { entrega, msg } = lote[idx];
      if (t.status === "ok" && t.id) {
        const lista = tickets.get(entrega.delivery_id) ?? [];
        lista.push({ token: msg.to, ticket_id: t.id });
        tickets.set(entrega.delivery_id, lista);
      } else {
        const tipo = t.details?.error ?? "erro";
        if (tipo === "DeviceNotRegistered") tokensMortos.push(msg.to);
        if (!erros.has(entrega.delivery_id)) erros.set(entrega.delivery_id, `${tipo}: ${t.message ?? ""}`);
      }
    });
  }

  if (tokensMortos.length > 0) await banco.desativarTokens(tokensMortos);

  // Basta um aparelho ter aceitado para a entrega contar como enviada.
  let enviadas = 0, falhas = 0;
  for (const e of entregas) {
    const ok = tickets.get(e.delivery_id) ?? [];
    if (ok.length > 0) {
      await banco.completePush(e.delivery_id, ok, null);
      enviadas++;
    } else {
      const erro = erroDeMontagem.get(e.delivery_id) ?? erros.get(e.delivery_id) ?? "sem token";
      await banco.completePush(e.delivery_id, [], erro);
      falhas++;
      log("push_erro", { delivery_id: e.delivery_id, kind: e.kind, erro });
    }
  }
  return { entregas: entregas.length, mensagens: itens.length, enviadas, falhas, tokens_desativados: tokensMortos.length };
}

// ---------------------------------------------------------------------------
// Execução completa do dispatch-jobs
// ---------------------------------------------------------------------------
export async function despachar(
  banco: Banco,
  opcoes: { expo?: OpcoesExpo; prazoMs?: number; agora?: () => Date } = {},
) {
  const inicio = Date.now();
  const prazoMs = opcoes.prazoMs ?? 40_000;   // o cron roda a cada 60 s
  const agora = opcoes.agora ?? (() => new Date());

  const jobs = await processarJobs(banco);
  // Votações: fecha as vencidas e manda os lembretes (os pushes entram na fila abaixo)
  let votacoes = 0;
  try {
    votacoes = await banco.runPollTasks();
  } catch (e) {
    log("votacoes_erro", { erro: msgErro(e) });
  }
  // Fim do evento: encerra os terminados e pergunta "Já finalizou?" no término previsto
  let encerramentos = 0;
  try {
    encerramentos = await banco.runEventClosing();
  } catch (e) {
    log("encerramento_erro", { erro: msgErro(e) });
  }
  const push = { lotes: 0, entregas: 0, enviadas: 0, falhas: 0, tokens_desativados: 0 };
  while (Date.now() - inicio < prazoMs) {
    const lote = await banco.claimPushBatch(100);
    if (lote.length === 0) break;
    const r = await enviarEntregas(banco, lote, opcoes.expo, agora());
    push.lotes++;
    push.entregas += r.entregas;
    push.enviadas += r.enviadas;
    push.falhas += r.falhas;
    push.tokens_desativados += r.tokens_desativados;
  }
  return { jobs, votacoes, encerramentos, push, ms: Date.now() - inicio };
}

// ---------------------------------------------------------------------------
// Recibos (push-receipts, a cada 15 min)
// ---------------------------------------------------------------------------
const ESPERA_RECIBO_MS = 15 * 60_000;      // o Expo recomenda esperar ~15 min
const DESISTE_RECIBO_MS = 24 * 60 * 60_000; // recibos ficam no Expo por ~24 h

export async function verificarRecibos(
  banco: Banco,
  opcoes: { expo?: OpcoesExpo; agora?: Date; limite?: number } = {},
) {
  const agora = opcoes.agora ?? new Date();
  const entregas = await banco.listarSemRecibo(
    opcoes.limite ?? 300,
    new Date(agora.getTime() - ESPERA_RECIBO_MS),
  );
  const tokenDoTicket = new Map<string, string>();
  for (const e of entregas) for (const t of e.tickets ?? []) tokenDoTicket.set(t.ticket_id, t.token);

  const recibos: Record<string, { status: string; details?: { error?: string } }> = {};
  for (const ids of emLotes([...tokenDoTicket.keys()], LIMITE_RECIBOS)) {
    Object.assign(recibos, await buscarRecibos(ids, opcoes.expo));
  }

  const tokensMortos = new Set<string>();
  for (const [id, r] of Object.entries(recibos)) {
    if (r.status === "error") {
      log("recibo_erro", { ticket_id: id, erro: r.details?.error });
      if (r.details?.error === "DeviceNotRegistered") {
        const token = tokenDoTicket.get(id);
        if (token) tokensMortos.add(token);
      }
    }
  }
  if (tokensMortos.size > 0) await banco.desativarTokens([...tokensMortos]);

  // Verificada: todos os tickets já têm recibo, ou passou do tempo em que o Expo guarda.
  const verificadas = entregas
    .filter((e) =>
      (e.tickets ?? []).every((t) => t.ticket_id in recibos) ||
      agora.getTime() - new Date(e.sent_at).getTime() > DESISTE_RECIBO_MS
    )
    .map((e) => e.id);
  if (verificadas.length > 0) await banco.marcarRecibosVerificados(verificadas);

  return {
    entregas: entregas.length,
    tickets: tokenDoTicket.size,
    recibos: Object.keys(recibos).length,
    verificadas: verificadas.length,
    tokens_desativados: tokensMortos.size,
  };
}
