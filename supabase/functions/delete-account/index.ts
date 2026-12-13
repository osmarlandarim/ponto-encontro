// Exclusão de conta (SPEC seção 10.3), chamada pelo app com o JWT do usuário:
//   1. delete_my_account() como o próprio usuário (anonimiza e limpa os dados);
//   2. apaga do Storage a foto da pessoa e a dos grupos que sumiram com ela;
//   3. auth.admin.deleteUser(uid) com a chave de serviço.
// Se o passo 3 falhar, o app pode chamar de novo: o passo 1 já feito
// (ERR_ACCOUNT_DELETED) não impede os outros. Falha no passo 2 só é registrada.

import { clienteAdmin, clienteDoUsuario, json } from "../_shared/supabase.ts";
import { log } from "../_shared/log.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);

  const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ erro: "ERR_NOT_AUTHENTICATED" }, 401);

  const admin = clienteAdmin();
  const { data: quem, error: erroAuth } = await admin.auth.getUser(jwt);
  if (erroAuth || !quem?.user) return json({ erro: "ERR_NOT_AUTHENTICATED" }, 401);
  const uid = quem.user.id;

  const { data: grupos } = await admin.from("groups").select("id").eq("owner_id", uid);

  const { error: erroRpc } = await clienteDoUsuario(jwt).rpc("delete_my_account");
  if (erroRpc && !erroRpc.message.includes("ERR_ACCOUNT_DELETED")) {
    log("delete_account_erro", { uid, passo: "delete_my_account", erro: erroRpc.message });
    return json({ erro: erroRpc.message }, 500);
  }

  await apagarFotos(admin, `pessoas/${uid}`);
  for (const { id } of grupos ?? []) {
    const { data: ainda, error } = await admin.from("groups").select("id").eq("id", id).maybeSingle();
    if (!error && !ainda) await apagarFotos(admin, `grupos/${id}`);
  }

  const { error: erroDelete } = await admin.auth.admin.deleteUser(uid);
  if (erroDelete) {
    log("delete_account_erro", { uid, passo: "deleteUser", erro: erroDelete.message });
    return json({ erro: "ERR_DELETE_FAILED" }, 500);
  }

  log("delete_account", { uid });
  return json({ ok: true });
});

async function apagarFotos(admin: ReturnType<typeof clienteAdmin>, pasta: string) {
  const fotos = admin.storage.from("fotos");
  const { data, error } = await fotos.list(pasta);
  const nomes = (data ?? []).map((f) => `${pasta}/${f.name}`);
  const { error: erroRemover } = nomes.length ? await fotos.remove(nomes) : { error: null };
  const erro = error ?? erroRemover;
  if (erro) log("delete_account_erro", { passo: "fotos", pasta, erro: erro.message });
}
