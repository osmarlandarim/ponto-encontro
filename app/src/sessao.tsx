// Sessão do Supabase disponível para o app inteiro.
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { limparFila } from './fila';
import { limparGuardados } from './guardados';
import { limparListas } from './lista';
import { marcarRecuperacao } from './recuperacao';
import { sessaoGuardada, supabase } from './supabase';

/** undefined = ainda carregando; null = sem login. */
const Contexto = createContext<Session | null | undefined>(undefined);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    // Abre com a sessão guardada, sem esperar a rede: com o token vencido e
    // sem internet, a biblioteca demora e responde "sem sessão", mas a pessoa
    // continua logada. Se o servidor recusar a renovação, vem um SIGNED_OUT.
    sessaoGuardada().then((s) => { if (s) setSessao((x) => (x === undefined ? s : x)); });
    supabase.auth.getSession()
      .then(async ({ data }) => setSessao(data.session ?? await sessaoGuardada()))
      .catch(async () => setSessao(await sessaoGuardada()));
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === 'INITIAL_SESSION' && !s) return;   // já tratado acima
      if (evento === 'PASSWORD_RECOVERY') marcarRecuperacao(true);
      if (evento === 'SIGNED_OUT') {
        marcarRecuperacao(false);
        limparFila().catch(() => undefined);
        limparGuardados();
        limparListas();
      }
      setSessao(s);
    });
    // Renova o token de acesso só com o app em primeiro plano
    const estado = AppState.addEventListener('change', (s) => {
      if (s === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    });
    return () => { sub.subscription.unsubscribe(); estado.remove(); };
  }, []);

  return <Contexto value={sessao}>{children}</Contexto>;
}

export function useSessao(): Session | null | undefined {
  return use(Contexto);
}

/** Id do usuário logado (só use em telas protegidas). */
export function useMeuId(): string {
  return use(Contexto)?.user.id ?? '';
}
