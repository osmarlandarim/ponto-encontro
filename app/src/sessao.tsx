// Sessão do Supabase disponível para o app inteiro.
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** undefined = ainda carregando; null = sem login. */
const Contexto = createContext<Session | null | undefined>(undefined);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSessao(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSessao(s));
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
