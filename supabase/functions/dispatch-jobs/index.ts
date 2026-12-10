// Worker chamado pelo pg_cron a cada minuto (SPEC seção 8):
// roda alertas e timeouts vencidos e envia os pushes da fila pelo Expo.
// Autenticação: cabeçalho x-cron-secret igual ao segredo CRON_SECRET.

import { despachar } from "../_shared/despacho.ts";
import { bancoSupabase, cronAutorizado, json } from "../_shared/supabase.ts";
import { log } from "../_shared/log.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  if (!cronAutorizado(req)) return json({ erro: "não autorizado" }, 401);

  try {
    const resumo = await despachar(bancoSupabase(), {
      expo: { accessToken: Deno.env.get("EXPO_ACCESS_TOKEN") || undefined },
    });
    log("dispatch", resumo);
    return json(resumo);
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    log("dispatch_erro", { erro });
    return json({ erro }, 500);
  }
});
