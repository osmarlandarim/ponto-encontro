// Chamado pelo pg_cron a cada 15 minutos (SPEC seção 8, "Recibos de push"):
// lê os recibos do Expo e desativa os tokens com DeviceNotRegistered.
// Autenticação: cabeçalho x-cron-secret igual ao segredo CRON_SECRET.

import { verificarRecibos } from "../_shared/despacho.ts";
import { bancoSupabase, cronAutorizado, json } from "../_shared/supabase.ts";
import { log } from "../_shared/log.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  if (!cronAutorizado(req)) return json({ erro: "não autorizado" }, 401);

  try {
    const resumo = await verificarRecibos(bancoSupabase(), {
      expo: { accessToken: Deno.env.get("EXPO_ACCESS_TOKEN") || undefined },
    });
    log("recibos", resumo);
    return json(resumo);
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    log("recibos_erro", { erro });
    return json({ erro }, 500);
  }
});
