// Previsão do tempo do evento (SPEC P21, parte 1), chamada pelo app com o JWT
// do usuário: POST { event_id }.
//   1. lê o evento como o próprio usuário (a RLS garante que ele participa);
//   2. usa a previsão guardada em forecast_cache para o pino (grade de ~5 km),
//      se tiver menos de 1 h, ou busca de novo na Open-Meteo;
//   3. devolve só as horas do encontro.
// A coordenada enviada à Open-Meteo é a do pino do evento, nunca a da pessoa.

import { clienteAdmin, clienteDoUsuario, json } from "../_shared/supabase.ts";
import { log } from "../_shared/log.ts";
import {
  arredondar, recortar, urlOpenMeteo, VALIDADE_MAXIMA_MS, VALIDADE_MS, type RespostaOpenMeteo,
} from "../_shared/previsao.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);

  const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ erro: "ERR_NOT_AUTHENTICATED" }, 401);
  const admin = clienteAdmin();
  const { data: quem, error: erroAuth } = await admin.auth.getUser(jwt);
  if (erroAuth || !quem?.user) return json({ erro: "ERR_NOT_AUTHENTICATED" }, 401);

  const corpo = await req.json().catch(() => ({})) as { event_id?: unknown };
  const id = typeof corpo.event_id === "string" && UUID.test(corpo.event_id) ? corpo.event_id : null;
  if (!id) return json({ erro: "ERR_INVALID_INPUT" }, 400);

  const { data: e, error: erroEvento } = await clienteDoUsuario(jwt).from("events")
    .select("latitude, longitude, starts_at, duration_minutes, status")
    .eq("id", id).maybeSingle();
  if (erroEvento) {
    log("forecast_erro", { passo: "evento", erro: erroEvento.message });
    return json({ erro: "ERR_FORECAST_UNAVAILABLE" }, 500);
  }
  if (!e) return json({ erro: "ERR_NOT_PARTICIPANT" }, 404);
  if (e.latitude == null || e.longitude == null) return json({ estado: "sem_pino" });
  if (e.status !== "scheduled") return json({ estado: "passou" });

  const agora = Date.now();
  const inicio = Date.parse(e.starts_at);
  const fim = inicio + e.duration_minutes * 60_000;
  if (fim < agora) return json({ estado: "passou" });

  const lat = arredondar(e.latitude), lon = arredondar(e.longitude);
  const { data: guardada } = await admin.from("forecast_cache")
    .select("fetched_at, payload").eq("lat", lat).eq("lon", lon).maybeSingle();
  const idade = guardada ? agora - Date.parse(guardada.fetched_at) : Infinity;
  if (guardada && idade < VALIDADE_MS) {
    return json(recortar(guardada.payload as RespostaOpenMeteo, inicio, fim, Date.parse(guardada.fetched_at), agora));
  }

  // Conta a busca para comparar com o limite gratuito (P23); falhar aqui não impede a previsão
  const { error: erroConta } = await admin.rpc("count_forecast_call");
  if (erroConta) log("forecast_erro", { passo: "contar", erro: erroConta.message });

  try {
    const r = await fetch(urlOpenMeteo(lat, lon), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const payload = await r.json() as RespostaOpenMeteo;
    if (!Array.isArray(payload?.hourly?.time)) throw new Error("resposta sem hourly.time");
    const { error } = await admin.from("forecast_cache")
      .upsert({ lat, lon, fetched_at: new Date(agora).toISOString(), payload });
    if (error) log("forecast_erro", { passo: "guardar", erro: error.message });
    // Limpeza de vez em quando: pinos que ninguém consulta há 2 dias
    if (Math.random() < 0.05) {
      await admin.from("forecast_cache").delete().lt("fetched_at", new Date(agora - 2 * 86_400_000).toISOString());
    }
    log("forecast", { lat, lon, cache: guardada ? "vencido" : "vazio" });
    return json(recortar(payload, inicio, fim, agora, agora));
  } catch (err) {
    log("forecast_erro", { passo: "open-meteo", lat, lon, erro: String(err) });
    if (guardada && idade < VALIDADE_MAXIMA_MS) {
      return json(recortar(guardada.payload as RespostaOpenMeteo, inicio, fim, Date.parse(guardada.fetched_at), agora));
    }
    return json({ erro: "ERR_FORECAST_UNAVAILABLE" }, 502);
  }
});
