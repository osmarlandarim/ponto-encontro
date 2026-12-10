// Exclusão de conta (SPEC seção 10.3), chamada pelo app com o JWT do usuário:
//   1. delete_my_account() como o próprio usuário (anonimiza e limpa os dados);
//   2. auth.admin.deleteUser(uid) com a chave de serviço.
// Se o passo 2 falhar, o app pode chamar de novo: o passo 1 já feito
// (ERR_ACCOUNT_DELETED) não impede o passo 2.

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

  const { error: erroRpc } = await clienteDoUsuario(jwt).rpc("delete_my_account");
  if (erroRpc && !erroRpc.message.includes("ERR_ACCOUNT_DELETED")) {
    log("delete_account_erro", { uid, passo: "delete_my_account", erro: erroRpc.message });
    return json({ erro: erroRpc.message }, 500);
  }

  const { error: erroDelete } = await admin.auth.admin.deleteUser(uid);
  if (erroDelete) {
    log("delete_account_erro", { uid, passo: "deleteUser", erro: erroDelete.message });
    return json({ erro: "ERR_DELETE_FAILED" }, 500);
  }

  log("delete_account", { uid });
  return json({ ok: true });
});
