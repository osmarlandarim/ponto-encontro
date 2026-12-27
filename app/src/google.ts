// Login com Google nativo (Android): a janela de contas do próprio celular
// entrega um ID token, e o Supabase troca por sessão (signInWithIdToken).
// O Client ID é o do tipo *Web* do Google Cloud (o mesmo cadastrado no
// Supabase); o do tipo Android só precisa existir lá, com o pacote e o SHA-1.
// Não é segredo: vai dentro do app.
import { Platform } from 'react-native';
import { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';
import { supabase } from './supabase';

export const GOOGLE_WEB_CLIENT_ID: string = '791033141717-hmqi8aomm9ukap4mgvjt4fun189u58qa.apps.googleusercontent.com';

/** Só mostra o botão onde funciona: Android com o Client ID preenchido. */
export const googleDisponivel = Platform.OS === 'android' && GOOGLE_WEB_CLIENT_ID !== '';

let configurado = false;
function configurar() {
  if (configurado) return;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  configurado = true;
}

type Resultado = { ok: true } | { ok: false; cancelado?: boolean; erro?: string };

/** Abre a escolha de conta e devolve o ID token e a foto; null se a pessoa cancelou. */
async function pedirToken(): Promise<{ token: string; foto: string | null } | null> {
  configurar();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Sempre mostra a escolha de conta, mesmo se já entrou antes neste celular
  await GoogleSignin.signOut().catch(() => undefined);
  const r = await GoogleSignin.signIn();
  if (!isSuccessResponse(r)) return null;
  if (!r.data.idToken) throw new Error('O Google não devolveu o token.');
  return { token: r.data.idToken, foto: r.data.user.photo };
}

// Quem não tem foto no perfil fica com a da conta Google. Só preenche o vazio:
// nunca troca uma foto escolhida no GIRO LR. (Conta nova já vem com ela pelo
// gatilho handle_new_user; isto cobre quem já tinha conta.)
async function usarFotoDoGoogle(foto: string | null) {
  if (!foto) return;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.from('profiles').update({ avatar_url: foto })
    .eq('id', data.user.id).is('avatar_url', null)
    .then(() => undefined, () => undefined);
}

function explicar(e: unknown): Resultado {
  if (isErrorWithCode(e)) {
    if (e.code === statusCodes.SIGN_IN_CANCELLED) return { ok: false, cancelado: true };
    if (e.code === statusCodes.IN_PROGRESS) return { ok: false, cancelado: true };
    if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      return { ok: false, erro: 'Este celular não tem o Google Play Services atualizado. Entre com e-mail e senha.' };
    }
    // DEVELOPER_ERROR (10): Client ID ou SHA-1 errado no Google Cloud
    if (String(e.code) === '10') return { ok: false, erro: 'O login com Google não está configurado neste app. Entre com e-mail e senha.' };
  }
  return { ok: false, erro: 'Não deu para entrar com o Google. Confira a internet e tente de novo.' };
}

/** Entrar (ou criar conta) com o Google. */
export async function entrarComGoogle(): Promise<Resultado> {
  try {
    const g = await pedirToken();
    if (!g) return { ok: false, cancelado: true };
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: g.token });
    if (error) return { ok: false, erro: 'O Google confirmou sua conta, mas o GIRO LR não conseguiu entrar. Tente de novo.' };
    await usarFotoDoGoogle(g.foto);
    return { ok: true };
  } catch (e) {
    return explicar(e);
  }
}

/** Liga uma conta Google à conta já aberta (Perfil → Conectar Google). */
export async function conectarGoogle(): Promise<Resultado> {
  try {
    const g = await pedirToken();
    if (!g) return { ok: false, cancelado: true };
    const { error } = await supabase.auth.linkIdentity({ provider: 'google', token: g.token });
    if (error) {
      const jaUsada = /already|exists|identity_already/i.test(`${error.code ?? ''} ${error.message}`);
      return {
        ok: false,
        erro: jaUsada ? 'Essa conta Google já está ligada a outra conta do GIRO LR.' : 'Não deu para conectar o Google agora. Tente de novo.',
      };
    }
    await supabase.auth.refreshSession().catch(() => undefined);
    await usarFotoDoGoogle(g.foto);
    return { ok: true };
  } catch (e) {
    return explicar(e);
  }
}

/** Ao sair do GIRO LR, esquece também a conta Google escolhida. */
export async function sairDoGoogle() {
  if (!googleDisponivel) return;
  configurar();
  await GoogleSignin.signOut().catch(() => undefined);
}
