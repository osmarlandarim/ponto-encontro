// Testes do worker com o banco e o Expo simulados (SPEC 15.2).
// Rodar: npx deno test supabase/functions/_testes/

import { assert, assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import { montarConteudo, montarMensagens, type Entrega } from "../_shared/mensagens.ts";
import { despachar, enviarEntregas, processarJobs, verificarRecibos, type Banco, type EntregaEnviada, type Job, type TicketGravado } from "../_shared/despacho.ts";
import { enviar } from "../_shared/expo.ts";

// Silencia o log estruturado durante os testes
console.log = () => {};

const SP = "America/Sao_Paulo";

function entrega(p: Partial<Entrega> = {}): Entrega {
  return {
    delivery_id: crypto.randomUUID(),
    event_id: "evt-1",
    user_id: "user-1",
    kind: "readiness",
    event_title: "Pedal",
    starts_at: "2026-12-12T10:30:00Z", // 07:30 em São Paulo (sábado)
    timeout_at: "2026-12-12T10:15:00Z", // 07:15
    timezone: SP,
    tokens: ["ExponentPushToken[a]"],
    subject_name: null,
    group_id: null,
    group_name: null,
    ...p,
  };
}

// ----------------------------------------------------------------- banco falso
class BancoFalso implements Banco {
  jobs: Job[] = [];
  lotes: Entrega[][] = [];
  semRecibo: EntregaEnviada[] = [];
  falhaNoAlerta = false;
  finished: { id: string; kind: string; erro: string | null }[] = [];
  completos: { id: string; tickets: TicketGravado[]; erro: string | null }[] = [];
  desativados: string[] = [];
  verificados: string[] = [];

  claimDueJobs() { const j = this.jobs; this.jobs = []; return Promise.resolve(j); }
  votacoes = 0;
  runPollTasks() { this.votacoes++; return Promise.resolve(0); }
  falhaNoFim = false;
  runEventClosing() { return this.falhaNoFim ? Promise.reject(new Error("boom")) : Promise.resolve(2); }
  runAlert() { return this.falhaNoAlerta ? Promise.reject(new Error("boom")) : Promise.resolve(2); }
  applyTimeout() { return Promise.resolve(1); }
  finishJob(id: string, kind: Job["kind"], erro: string | null) { this.finished.push({ id, kind, erro }); return Promise.resolve(); }
  claimPushBatch() { return Promise.resolve(this.lotes.shift() ?? []); }
  completePush(id: string, tickets: TicketGravado[], erro: string | null) { this.completos.push({ id, tickets, erro }); return Promise.resolve(); }
  desativarTokens(t: string[]) { this.desativados.push(...t); return Promise.resolve(); }
  listarSemRecibo() { return Promise.resolve(this.semRecibo); }
  marcarRecibosVerificados(ids: string[]) { this.verificados.push(...ids); return Promise.resolve(); }
}

// ------------------------------------------------------------ Expo simulado
type Resposta = (corpo: unknown) => { status: number; json: unknown };
function expoFalso(resp: Resposta) {
  const chamadas: { url: string; corpo: unknown; auth: string | null }[] = [];
  const f = ((url: string, init: RequestInit) => {
    const corpo = JSON.parse(init.body as string);
    const auth = (init.headers as Record<string, string>)["Authorization"] ?? null;
    chamadas.push({ url, corpo, auth });
    const r = resp(corpo);
    return Promise.resolve(new Response(JSON.stringify(r.json), { status: r.status }));
  }) as unknown as typeof fetch;
  return { fetch: f, chamadas };
}

/** Ticket ok para todo token, exceto os que contêm "morto". */
const expoPadrao: Resposta = (corpo) => ({
  status: 200,
  json: {
    data: (corpo as { to: string }[]).map((m, i) =>
      m.to.includes("morto")
        ? { status: "error", message: "não registrado", details: { error: "DeviceNotRegistered" } }
        : { status: "ok", id: `tk-${m.to}-${i}` }
    ),
  },
});

// =================================================================== mensagens
Deno.test("prontidão: título e prazo no fuso de quem recebe", () => {
  const c = montarConteudo(entrega(), new Date("2026-12-12T10:00:00Z"));
  assertEquals(c.title, "Pedal às 07:30");
  assertEquals(c.body, "Como você está? Responda até 07:15.");
  assertEquals(c.categoryId, "readiness");
  assertEquals(c.channelId, "readiness");
  assertEquals(c.priority, "high");
  assertEquals(c.interruptionLevel, "time-sensitive");
  assertEquals(c.data, { kind: "readiness", event_id: "evt-1" });
});

Deno.test("prontidão depois do prazo não cita horário (R-08)", () => {
  const c = montarConteudo(entrega(), new Date("2026-12-12T10:20:00Z"));
  assertEquals(c.body, "Como você está?");
});

Deno.test("outro fuso muda o horário exibido", () => {
  const c = montarConteudo(entrega({ timezone: "America/Manaus" }), new Date("2026-12-12T10:00:00Z"));
  assertEquals(c.title, "Pedal às 06:30");
});

Deno.test("fuso inválido cai em São Paulo", () => {
  const c = montarConteudo(entrega({ timezone: "Lua/Base" }), new Date("2026-12-12T10:00:00Z"));
  assertEquals(c.title, "Pedal às 07:30");
});

Deno.test("saiu atrasado, convite, cancelamento, horário, amizade e grupo", () => {
  const agora = new Date("2026-12-12T10:00:00Z");
  const late = montarConteudo(entrega({ kind: "late_departure", subject_name: "Bia" }), agora);
  assertEquals(late.title, "Bia saiu atrasado");
  assertEquals(late.body, "Pedal: Bia está a caminho. Combinem onde se encontrar.");
  assertEquals(late.categoryId, undefined);

  const convite = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana" }), agora);
  assertEquals(convite.title, "Ana convidou você");
  assertMatch(convite.body, /^Pedal, sáb\.?, 12\/12 às 07:30\. Você vai\?$/);

  assertMatch(montarConteudo(entrega({ kind: "event_cancelled" }), agora).body, /não vai mais acontecer\.$/);
  assertMatch(montarConteudo(entrega({ kind: "event_rescheduled" }), agora).body, /^Agora é sáb\.?, 12\/12 às 07:30\.$/);

  const amigo = montarConteudo(entrega({ kind: "friend_request", event_id: null, subject_name: "Duda" }), agora);
  assertEquals(amigo.title, "Duda quer ser seu amigo");
  assertEquals(amigo.data, { kind: "friend_request" });

  const grupo = montarConteudo(
    entrega({ kind: "group_invite", event_id: null, subject_name: "Ana", group_id: "g1", group_name: "Pedal de sábado" }),
    agora,
  );
  assertEquals(grupo.title, "Ana chamou você para um grupo");
  assertEquals(grupo.body, "Pedal de sábado");
  assertEquals(grupo.data, { kind: "group_invite", group_id: "g1" });
});

Deno.test("saída do grupo (022): quem saiu, a hora e há quanto tempo", () => {
  const saiu = "2026-12-12T09:12:00Z";   // 06:12 em São Paulo
  const comLider = montarConteudo(entrega({ kind: "group_departed", subject_name: "Osmar", payload: { departed_at: saiu } }), new Date(saiu));
  assertEquals(comLider.title, "Osmar saiu do ponto com o grupo");
  assertEquals(comLider.body, "Pedal: o grupo saiu às 06:12. Combine onde encontrar no caminho.");
  assertEquals(comLider.priority, "high");
  assertEquals(comLider.interruptionLevel, "time-sensitive");
  assertEquals(comLider.data, { kind: "group_departed", event_id: "evt-1" });

  const pelaMetade = montarConteudo(entrega({ kind: "group_departed", subject_name: null, payload: { departed_at: saiu } }), new Date(saiu));
  assertEquals(pelaMetade.title, "O grupo saiu do ponto");

  const atrasado = (min: number) =>
    montarConteudo(entrega({ kind: "group_departed_late", payload: { departed_at: saiu } }), new Date(Date.parse(saiu) + min * 60_000));
  assertEquals(atrasado(10).title, "O grupo saiu há 10 min");
  assertEquals(atrasado(10).body, "Pedal: saiu do ponto às 06:12. Combine onde encontrar no caminho.");
  assertEquals(atrasado(0).title, "O grupo saiu agora há pouco");
  assertEquals(atrasado(65).title, "O grupo saiu há 1 h 5 min");
  assertEquals(atrasado(120).title, "O grupo saiu há 2 h");
});

Deno.test("uma mensagem por token", () => {
  const ms = montarMensagens(entrega({ tokens: ["t1", "t2"] }));
  assertEquals(ms.map((m) => m.to), ["t1", "t2"]);
});

Deno.test("prontidão no Android vai só com dados; no iOS, com título e categoria", () => {
  const e = entrega({ tokens: ["and", "ios"], platforms: ["android", "ios"] });
  const [and, ios] = montarMensagens(e, new Date("2026-12-12T10:00:00Z"));

  assertEquals(and.title, undefined);
  assertEquals(and.body, undefined);
  assertEquals(and.channelId, undefined);       // channelId tornaria "notification message"
  assertEquals(and.categoryId, undefined);
  assertEquals(and.priority, "high");
  assertEquals(and.data, {
    kind: "readiness", event_id: "evt-1", id: e.delivery_id,
    titulo: "Pedal às 07:30", corpo: "Como você está? Responda até 07:15.",
  });

  assertEquals(ios.title, "Pedal às 07:30");
  assertEquals(ios.categoryId, "readiness");
});

Deno.test("convite no Android vai só com dados; no iOS, com a categoria invite", () => {
  const e = entrega({
    kind: "event_invite", subject_name: "Ana", tokens: ["and", "ios"], platforms: ["android", "ios"],
  });
  const [and, ios] = montarMensagens(e);

  assertEquals(and.title, undefined);
  assertEquals(and.categoryId, undefined);
  assertEquals(and.data.kind, "event_invite");
  assertEquals(and.data.titulo, "Ana convidou você");
  assertMatch(and.data.corpo, /^Pedal, .+ às 07:30\. Você vai\?$/);

  assertEquals(ios.title, "Ana convidou você");
  assertEquals(ios.categoryId, "invite");
});

Deno.test("aviso do grupo: quem mudou, o resumo e só dados no Android", () => {
  const e = entrega({
    kind: "status_update", subject_name: "Bia", subject_status: "on_the_way",
    counts: { on_the_way: 3, arrived: 1, preparing: 0, cannot_go: 2 },
    tokens: ["and", "ios"], platforms: ["android", "ios"],
  });
  const [and, ios] = montarMensagens(e);

  assertEquals(and.title, undefined);
  assertEquals(and.data.kind, "status_update");
  assertEquals(and.data.titulo, "Bia está a caminho");
  assertEquals(and.data.corpo, "Pedal · 1 no ponto, 3 a caminho, 2 não vão");

  assertEquals(ios.title, "Bia está a caminho");
  assertEquals(ios.categoryId, undefined);

  const semResumo = montarConteudo(entrega({ kind: "status_update", subject_name: "Bia", subject_status: "cannot_go", counts: {} }));
  assertEquals(semResumo.title, "Bia não vai mais");
  assertEquals(semResumo.body, "Pedal");
});

Deno.test("chegada no ponto diz o lugar (027); sem lugar, como antes", () => {
  const com = montarConteudo(entrega({
    kind: "status_update", subject_name: "Valdair", subject_status: "arrived",
    counts: { arrived: 1 }, payload: { place: " Shopping jockey " },
  }));
  assertEquals(com.title, "Valdair chegou no ponto: Shopping jockey");
  assertEquals(com.body, "Pedal · 1 no ponto");

  const sem = montarConteudo(entrega({ kind: "status_update", subject_name: "Valdair", subject_status: "arrived", counts: {} }));
  assertEquals(sem.title, "Valdair chegou no ponto");

  // Outro status não leva o lugar, mesmo se vier no payload
  const outro = montarConteudo(entrega({
    kind: "status_update", subject_name: "Valdair", subject_status: "on_the_way", counts: {}, payload: { place: "Jockey" },
  }));
  assertEquals(outro.title, "Valdair está a caminho");
});

Deno.test("outros pushes no Android continuam com título (sem botões)", () => {
  const [m] = montarMensagens(entrega({ kind: "event_cancelled", platforms: ["android"] }));
  assertMatch(m.title!, /foi cancelado$/);
});

// ========================================================================= jobs
Deno.test("jobs: sucesso vai para finish_job sem erro; falha, com o erro", async () => {
  const b = new BancoFalso();
  b.falhaNoAlerta = true;
  b.jobs = [{ event_id: "e1", kind: "alert" }, { event_id: "e2", kind: "timeout" }];
  const r = await processarJobs(b);
  assertEquals(r, { jobs: 2, ok: 1, falhas: 1 });
  assertEquals(b.finished, [
    { id: "e1", kind: "alert", erro: "boom" },
    { id: "e2", kind: "timeout", erro: null },
  ]);
});

// ======================================================================== envio
Deno.test("envio: um aparelho aceito basta; DeviceNotRegistered desativa o token", async () => {
  const b = new BancoFalso();
  const expo = expoFalso(expoPadrao);
  const a = entrega({ tokens: ["ok-1", "morto-1"] });
  const c = entrega({ tokens: ["morto-2"] });
  const r = await enviarEntregas(b, [a, c], { fetch: expo.fetch });

  assertEquals(r.enviadas, 1);
  assertEquals(r.falhas, 1);
  assertEquals(b.desativados.sort(), ["morto-1", "morto-2"]);
  const ca = b.completos.find((x) => x.id === a.delivery_id)!;
  assertEquals(ca.erro, null);
  assertEquals(ca.tickets.map((t) => t.token), ["ok-1"]);
  assertMatch(b.completos.find((x) => x.id === c.delivery_id)!.erro!, /^DeviceNotRegistered/);
});

Deno.test("envio: mais de 100 mensagens vão em lotes de 100", async () => {
  const b = new BancoFalso();
  const expo = expoFalso(expoPadrao);
  const entregas = Array.from({ length: 150 }, (_, i) => entrega({ tokens: [`t${i}`] }));
  const r = await enviarEntregas(b, entregas, { fetch: expo.fetch });
  assertEquals(expo.chamadas.length, 2);
  assertEquals((expo.chamadas[0].corpo as unknown[]).length, 100);
  assertEquals((expo.chamadas[1].corpo as unknown[]).length, 50);
  assertEquals(r.enviadas, 150);
});

Deno.test("envio: erro HTTP do Expo devolve todas à fila com o erro", async () => {
  const b = new BancoFalso();
  const expo = expoFalso(() => ({ status: 503, json: { erro: "fora do ar" } }));
  await enviarEntregas(b, [entrega(), entrega()], { fetch: expo.fetch });
  assertEquals(b.completos.length, 2);
  assert(b.completos.every((x) => x.erro?.startsWith("Expo HTTP 503")));
  assertEquals(b.desativados, []);
});

Deno.test("envio: access token vai no cabeçalho quando existe", async () => {
  const expo = expoFalso(expoPadrao);
  await enviar([{ to: "t", title: "x", body: "y", data: {} }], { fetch: expo.fetch, accessToken: "segredo" });
  await enviar([{ to: "t", title: "x", body: "y", data: {} }], { fetch: expo.fetch });
  assertEquals(expo.chamadas.map((c) => c.auth), ["Bearer segredo", null]);
});

Deno.test("envio: resposta com número errado de tickets é erro", async () => {
  const expo = expoFalso(() => ({ status: 200, json: { data: [] } }));
  await assertRejects(() => enviar([{ to: "t", title: "x", body: "y", data: {} }], { fetch: expo.fetch }));
});

Deno.test("despachar: roda jobs e esvazia a fila de push", async () => {
  const b = new BancoFalso();
  b.jobs = [{ event_id: "e1", kind: "alert" }];
  b.lotes = [[entrega(), entrega()], [entrega()]];
  const expo = expoFalso(expoPadrao);
  const r = await despachar(b, { expo: { fetch: expo.fetch } });
  assertEquals(r.jobs.ok, 1);
  assertEquals(r.push.lotes, 2);
  assertEquals(r.push.enviadas, 3);
});

// ====================================================================== recibos
Deno.test("recibos: marca verificadas e desativa DeviceNotRegistered", async () => {
  const agora = new Date("2026-12-12T12:00:00Z");
  const b = new BancoFalso();
  b.semRecibo = [
    { id: "d1", sent_at: "2026-12-12T11:00:00Z", tickets: [{ token: "t1", ticket_id: "k1" }, { token: "t2", ticket_id: "k2" }] },
    { id: "d2", sent_at: "2026-12-12T11:00:00Z", tickets: [{ token: "t3", ticket_id: "k3" }] },   // sem recibo ainda
    { id: "d3", sent_at: "2026-12-10T11:00:00Z", tickets: [{ token: "t4", ticket_id: "k4" }] },   // velho demais
  ];
  const expo = expoFalso(() => ({
    status: 200,
    json: { data: { k1: { status: "ok" }, k2: { status: "error", details: { error: "DeviceNotRegistered" } } } },
  }));
  const r = await verificarRecibos(b, { expo: { fetch: expo.fetch }, agora });
  assertEquals(b.desativados, ["t2"]);
  assertEquals(b.verificados.sort(), ["d1", "d3"]);
  assertEquals(r.tickets, 4);
  assertEquals((expo.chamadas[0].corpo as { ids: string[] }).ids.sort(), ["k1", "k2", "k3", "k4"]);
});

Deno.test("dados de emergência abertos: avisa o dono, notificação normal", () => {
  const [and] = montarMensagens(entrega({ kind: "emergency_view", subject_name: "Bia", platforms: ["android"] }));
  assertEquals(and.title, "Bia abriu seus dados de emergência");
  assertEquals(and.body, "Pedal");
  assertEquals(and.data, { kind: "emergency_view", event_id: "evt-1" });
});

Deno.test("votações: convite, lembrete, resultado e empate", () => {
  const v = { poll_id: "p1", title: "Rota", closes_at: "2026-12-12T00:00:00Z" };   // 21:00 de sexta em SP
  const aberta = montarConteudo(entrega({ kind: "poll_opened", payload: v }));
  assertEquals(aberta.title, "Vote: Rota");
  assertEquals(aberta.body, "Pedal · fecha sex., 11/12 às 21:00");
  assertEquals(aberta.data, { kind: "poll_opened", event_id: "evt-1" });
  assertEquals(montarConteudo(entrega({ kind: "poll_reminder", payload: v })).title, "Falta seu voto: Rota");

  const res = montarConteudo(entrega({ kind: "poll_result", payload: { ...v, label: "Serra", votes: 8 } }));
  assertEquals(res.title, "Rota: Serra");
  assertEquals(res.body, "Pedal · 8 votos");
  assertEquals(montarConteudo(entrega({ kind: "poll_result", payload: { ...v, label: "Lago", manual: true } })).body,
    "Pedal · escolhida pela organização");

  assertEquals(montarConteudo(entrega({ kind: "poll_tie", payload: v })).title, "Empate: Rota");
  assertEquals(montarConteudo(entrega({ kind: "poll_tie", payload: { ...v, no_votes: true } })).title, "Ninguém votou: Rota");
});

Deno.test("despachar roda as tarefas das votações", async () => {
  const b = new BancoFalso();
  const r = await despachar(b, { prazoMs: 1000 });
  assertEquals(b.votacoes, 1);
  assertEquals(r.votacoes, 0);
  assertEquals(r.encerramentos, 2);
});

Deno.test("falha ao encerrar eventos não impede os pushes", async () => {
  const b = new BancoFalso();
  b.falhaNoFim = true;
  const r = await despachar(b, { prazoMs: 1000 });
  assertEquals(r.encerramentos, 0);
  assertEquals(b.votacoes, 1);
});

Deno.test("fim do evento: pergunta só com dados no Android e aviso de quem parou", () => {
  const p = montarMensagens(entrega({ kind: "finish_check", tokens: ["a", "i"], platforms: ["android", "ios"] }));
  assertEquals(p[0].title, undefined);
  assertEquals(p[0].data.titulo, "Já finalizou?");
  assertEquals(p[1].categoryId, "finish_check");
  const s = montarConteudo(entrega({ kind: "participant_stopped", subject_name: "Edu", payload: { note: "pneu furou" } }));
  assertEquals(s.title, "Edu parou no caminho");
  assertEquals(s.body, 'Pedal: "pneu furou"');
  assertEquals(montarConteudo(entrega({ kind: "participant_stopped", subject_name: "Edu", payload: null })).body, "Pedal: não vai continuar.");
});

Deno.test("convite avisa das votações abertas", () => {
  const sem = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana" }));
  assertEquals(sem.body.includes("votação"), false);
  const uma = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: { polls: ["Rota"] } }));
  assertEquals(uma.body.endsWith(". Tem votação: Rota. Você vai?"), true);
  const duas = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: { polls: ["Rota", "Parada do café"] } }));
  assertEquals(duas.body.includes("Tem votação: Rota e Parada do café."), true);
});

Deno.test("lembrete do convite: outro título, mesmo corpo e mesmos botões (025)", () => {
  const convite = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: {} }));
  const lembrete = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: { reminder: true } }));
  assertEquals(convite.title, "Ana convidou você");
  assertEquals(lembrete.title, "Ana está esperando sua resposta");
  assertEquals(lembrete.body, convite.body);
  assertEquals(lembrete.data, convite.data);
  assertEquals(lembrete.categoryId, "invite");
});

// ------------------------------------------------ respostas ao convite (026)
Deno.test("respostas: uma pessoa no título e a contagem no corpo", () => {
  const m = montarConteudo(entrega({
    kind: "rsvp_update",
    payload: { answers: [{ name: "Ana Souza", rsvp: "confirmed" }], rsvp_counts: { confirmed: 3, maybe: 1, declined: 1, invited: 2 } },
  }));
  assertEquals(m.title, "Ana vai");
  assertEquals(m.body, "Pedal · 3 vão, 1 talvez, 1 não vai, 2 sem resposta");
  assertEquals(m.data, { kind: "rsvp_update", event_id: "evt-1" });
  assertEquals(m.channelId, "group");
  const nao = montarConteudo(entrega({ kind: "rsvp_update", payload: { answers: [{ name: "Caio", rsvp: "declined" }], rsvp_counts: { confirmed: 1 } } }));
  assertEquals(nao.title, "Caio não vai");
  assertEquals(nao.body, "Pedal · 1 vai");
});

Deno.test("respostas: várias juntas viram um push com a lista", () => {
  const m = montarConteudo(entrega({
    kind: "rsvp_update",
    payload: {
      answers: [{ name: "Ana", rsvp: "confirmed" }, { name: "Bruno Lima", rsvp: "confirmed" }, { name: "Caio", rsvp: "declined" }, { name: "Dani", rsvp: "maybe" }],
      rsvp_counts: { confirmed: 4, maybe: 1, declined: 1 },
    },
  }));
  assertEquals(m.title, "Pedal: 4 respostas");
  assertEquals(m.body, "Ana e Bruno vão; Dani talvez vá; Caio não vai. Agora: 4 vão, 1 talvez, 1 não vai.");
});

// ------------------------------------------------ lista do que levar (020)
Deno.test("prontidão mostra o andamento da lista e o obrigatório que falta", () => {
  const antes = new Date("2026-12-12T10:00:00Z");
  const corpo = (payload: Entrega["payload"]) => montarConteudo(entrega({ payload }), antes).body;
  assertEquals(corpo(null), "Como você está? Responda até 07:15.");
  assertEquals(corpo({ list_done: 7, list_total: 7, missing: [] }), "Como você está? Responda até 07:15. Lista: 7 de 7.");
  assertEquals(corpo({ list_done: 3, list_total: 7, missing: ["Capacete"] }),
    "Como você está? Responda até 07:15. Lista: 3 de 7. Falta o obrigatório: Capacete.");
  assertEquals(corpo({ list_done: 0, list_total: 5, missing: ["A", "B", "C", "D", "E"] }),
    "Como você está? Responda até 07:15. Lista: 0 de 5. Faltam os obrigatórios: A, B, C e mais 2.");
});

Deno.test("convite diz o que é obrigatório e pede o botão que abre o app", () => {
  const m = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: { required: ["Capacete", "Luz"] } }));
  assertMatch(m.body, /07:30\. Obrigatório levar: Capacete e Luz\. Você vai\?$/);
  assertEquals(m.data, { kind: "event_invite", event_id: "evt-1", required: "1" });
  const sem = montarConteudo(entrega({ kind: "event_invite", subject_name: "Ana", payload: {} }));
  assertMatch(sem.body, /07:30\. Você vai\?$/);
  assertEquals(sem.data, { kind: "event_invite", event_id: "evt-1" });
});

Deno.test("item obrigatório novo", () => {
  const um = montarConteudo(entrega({ kind: "required_added", payload: { items: ["Colete"] } }));
  assertEquals(um.title, "Novo item obrigatório: Colete");
  assertEquals(um.body, "Pedal · já está na sua lista do que levar");
  assertEquals(montarConteudo(entrega({ kind: "required_added", payload: { items: ["Colete", "Luz"] } })).title,
    "Novos itens obrigatórios: Colete e Luz");
});
