// Link de convite provisório (SPEC 11), até existir o domínio próprio.
//   GET /functions/v1/convite/e/<invite_code>   convite de evento
//   GET /functions/v1/convite/g/<code>          link do grupo
//   GET /functions/v1/convite/a/<code>          link de amizade
// No Android, redireciona para o app (ponto://convite/<code>,
// ponto://grupo/<code> ou ponto://amigo/<code>) com um
// "intent:" do Chrome; sem o app instalado, o Chrome segue para o
// browser_fallback_url, que mostra um texto explicando.
// Em outros aparelhos, devolve o texto direto. O Supabase não serve HTML
// no domínio padrão das funções, por isso não há página aqui: a página web
// (com prévia no WhatsApp) vem com o domínio próprio.

export const PACOTE = "br.com.ponto.app";
// Letra do caminho → rota do app e formato do código
const ROTAS: Record<string, { rota: string; codigo: RegExp; nome: string }> = {
  e: { rota: "convite", codigo: /^[0-9A-Za-z]{22}$/, nome: "convite" },
  g: { rota: "grupo", codigo: /^[0-9A-Za-z]{22}$/, nome: "convite de grupo" },
  a: { rota: "amigo", codigo: /^[0-9A-Za-z]{12}$/, nome: "link de amizade" },
};

/** Monta a resposta para um caminho e um User-Agent (separado para testar). */
export function responder(url: URL, userAgent: string): Response {
  const partes = url.pathname.split("/").filter(Boolean);
  const i = partes.findLastIndex((p) => Object.hasOwn(ROTAS, p));
  const tipo = ROTAS[i >= 0 ? partes[i] : "e"];
  const rota = tipo.rota;
  const codigo = i >= 0 ? partes[i + 1] ?? "" : "";

  if (!tipo.codigo.test(codigo)) {
    return texto(404, "Convite não encontrado. Confira se o link veio completo.");
  }
  if (url.searchParams.has("sem_app")) {
    return texto(200,
      `Este ${tipo.nome} abre no app GIRO LR, que ainda não está instalado neste celular.\n` +
      "Peça o link de instalação a quem te convidou e depois toque no convite de novo.");
  }
  if (/Android/i.test(userAgent)) {
    const volta = new URL(url);
    volta.searchParams.set("sem_app", "1");
    const intent = `intent://${rota}/${codigo}#Intent;scheme=ponto;package=${PACOTE};` +
      `S.browser_fallback_url=${encodeURIComponent(volta.toString())};end`;
    return new Response(null, { status: 302, headers: { Location: intent, "Cache-Control": "no-store" } });
  }
  return texto(200,
    "Este convite abre no app GIRO LR. Por enquanto o app está disponível só para Android.\n" +
    "Abra este link num celular Android com o GIRO LR instalado.");
}

function texto(status: number, corpo: string): Response {
  return new Response(corpo, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

if (import.meta.main) {
  Deno.serve((req) => {
    if (req.method !== "GET" && req.method !== "HEAD") return texto(405, "Use GET.");
    // Atrás do gateway do Supabase o host de req.url é interno: usa o público.
    const url = new URL(req.url);
    const publico = Deno.env.get("SUPABASE_URL");
    const base = publico ? new URL(publico) : url;
    const final = new URL(`${base.origin}/functions/v1${url.pathname.replace(/^\/functions\/v1/, "")}${url.search}`);
    return responder(final, req.headers.get("user-agent") ?? "");
  });
}
