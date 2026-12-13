import { createClient, type Session } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { armazenamentoSeguro } from './armazenamento';

const CHAVE_SESSAO = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;   // o padrão da biblioteca

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: armazenamentoSeguro,
    storageKey: CHAVE_SESSAO,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    // O link de confirmação volta com um código que só vale neste celular
    // (PKCE), nunca com a sessão pronta: um link forjado não loga ninguém.
    flowType: 'pkce',
  },
});

/**
 * A sessão como está no celular, mesmo vencida e sem rede para renovar. Só
 * para saber quem está logado: quem decide o acesso é o servidor.
 */
export async function sessaoGuardada(): Promise<Session | null> {
  try {
    const s = JSON.parse((await armazenamentoSeguro.getItem(CHAVE_SESSAO)) ?? 'null') as Session | null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}
