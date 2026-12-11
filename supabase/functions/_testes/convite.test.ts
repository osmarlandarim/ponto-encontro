// Testes do link de convite provisório (functions/convite).
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { responder } from "../convite/index.ts";

const BASE = "https://x.supabase.co/functions/v1/convite/e/";
const COD = "AbCdEfGhIjKlMnOpQrStUv";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S911B) Chrome/131.0 Mobile Safari/537.36";

Deno.test("Android: redireciona para o app com volta para o texto", () => {
  const r = responder(new URL(BASE + COD), ANDROID);
  assertEquals(r.status, 302);
  const loc = r.headers.get("Location")!;
  assertMatch(loc, new RegExp(`^intent://convite/${COD}#Intent;scheme=ponto;package=br\\.com\\.ponto\\.app;`));
  assertMatch(decodeURIComponent(loc), /S\.browser_fallback_url=https:\/\/x\.supabase\.co\/functions\/v1\/convite\/e\/\w+\?sem_app=1;end$/);
});

Deno.test("sem o app: texto explicando", async () => {
  const r = responder(new URL(BASE + COD + "?sem_app=1"), ANDROID);
  assertEquals(r.status, 200);
  assertMatch(await r.text(), /ainda não está instalado/);
});

Deno.test("iPhone e computador: texto, sem redirecionar", async () => {
  const r = responder(new URL(BASE + COD), "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
  assertEquals(r.status, 200);
  assertMatch(await r.text(), /só para Android/);
});

Deno.test("código inválido: 404", () => {
  assertEquals(responder(new URL(BASE + "abc"), ANDROID).status, 404);
  assertEquals(responder(new URL(BASE + COD + "x"), ANDROID).status, 404);
  assertEquals(responder(new URL("https://x.supabase.co/functions/v1/convite/"), ANDROID).status, 404);
});
