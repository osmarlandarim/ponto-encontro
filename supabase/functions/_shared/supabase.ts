// Acesso ao Supabase pelas Edge Functions.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Banco, Job, TicketGravado, EntregaEnviada } from "./despacho.ts";
import type { Entrega } from "./mensagens.ts";

export function env(nome: string): string {
  const v = Deno.env.get(nome);
  if (!v) throw new Error(`variável de ambiente ausente: ${nome}`);
  return v;
}

/** Chave com acesso total. Só existe dentro das Edge Functions, nunca no app. */
function chaveDeServico(): string {
  const legada = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legada) return legada;
  // Projetos com as chaves novas (sb_secret_...)
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) {
    const obj = JSON.parse(novas) as Record<string, string>;
    const k = obj["default"] ?? Object.values(obj)[0];
    if (k) return k;
  }
  throw new Error("chave de serviço ausente");
}

export function clienteAdmin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), chaveDeServico(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente que age como o usuário do JWT recebido (RLS e auth.uid() valem). */
export function clienteDoUsuario(jwt: string): SupabaseClient {
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? chaveDeServico();
  return createClient(env("SUPABASE_URL"), anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}

async function rpc<T>(db: SupabaseClient, nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, args);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data as T;
}

export function bancoSupabase(db: SupabaseClient = clienteAdmin()): Banco {
  return {
    claimDueJobs: (limite) => rpc<Job[]>(db, "claim_due_jobs", { p_limit: limite }),
    runPollTasks: () => rpc<number>(db, "run_poll_tasks", {}),
    runEventClosing: () => rpc<number>(db, "run_event_closing", {}),
    runAlert: (id) => rpc<number>(db, "run_alert", { p_event: id }),
    applyTimeout: (id) => rpc<number>(db, "apply_timeout", { p_event: id }),
    finishJob: (id, kind, erro) =>
      rpc<void>(db, "finish_job", { p_event: id, p_kind: kind, p_error: erro }),
    claimPushBatch: (limite) => rpc<Entrega[]>(db, "claim_push_batch", { p_limit: limite }),
    completePush: (id, tickets: TicketGravado[], erro) =>
      rpc<void>(db, "complete_push", { p_delivery: id, p_tickets: tickets, p_error: erro }),

    async desativarTokens(tokens) {
      const { error } = await db.from("device_tokens").update({ active: false }).in("token", tokens);
      if (error) throw new Error(`desativar tokens: ${error.message}`);
    },
    async listarSemRecibo(limite, enviadasAntesDe) {
      const { data, error } = await db.from("push_deliveries")
        .select("id, tickets, sent_at")
        .eq("state", "sent")
        .is("receipts_checked_at", null)
        .lt("sent_at", enviadasAntesDe.toISOString())
        .order("sent_at")
        .limit(limite);
      if (error) throw new Error(`listar entregas: ${error.message}`);
      return (data ?? []) as EntregaEnviada[];
    },
    async marcarRecibosVerificados(ids) {
      const { error } = await db.from("push_deliveries")
        .update({ receipts_checked_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw new Error(`marcar recibos: ${error.message}`);
    },
  };
}

/** Compara o cabeçalho x-cron-secret com o segredo CRON_SECRET, em tempo constante. */
export function cronAutorizado(req: Request): boolean {
  const esperado = Deno.env.get("CRON_SECRET");
  const recebido = req.headers.get("x-cron-secret");
  if (!esperado || !recebido) return false;
  const a = new TextEncoder().encode(esperado);
  const b = new TextEncoder().encode(recebido);
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
  return dif === 0;
}

export function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
