// Status de prontidão com ou sem internet (SPEC 13). Todo status passa por
// aqui: grava no celular, envia em ordem e, sem rede, tenta de novo quando o
// app abre ou volta, a cada 20 s com ele aberto (_layout.tsx) e quando chega
// um push ou uma cerca é cruzada com o app fechado.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { armazenamentoSeguro } from './armazenamento';
import { criarFila, recusaDefinitiva, type Item, type Resultado, type Situacao } from './filaRegras';
import { mensagemDeErro } from './formato';
import type { Marcacao } from './status';
import { sessaoGuardada, supabase } from './supabase';

const CHAVE = 'fila_status';
const ESPERA_REDE = 15_000;
const ouvintes = new Set<() => void>();

const fila = criarFila({
  async ler() {
    try {
      return JSON.parse((await armazenamentoSeguro.getItem(CHAVE)) ?? '[]') as Item[];
    } catch {
      return [];
    }
  },
  async gravar(itens) {
    if (itens.length === 0) await armazenamentoSeguro.removeItem(CHAVE);
    else await armazenamentoSeguro.setItem(CHAVE, JSON.stringify(itens));
  },
  usuario: async () => (await sessaoGuardada())?.user.id ?? null,
  async enviar(i) {
    // Sem rede e com o token vencido a sessão não renova: nem tenta
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return { tipo: 'sem_rede' };
    const corte = new AbortController();
    const relogio = setTimeout(() => corte.abort(), ESPERA_REDE);
    const { data, error, status } = i.tipo === 'atrasado'
      ? await supabase.rpc('depart_late', { p_event: i.evento }).abortSignal(corte.signal)
      : i.status === 'stopped'
        ? await supabase.rpc('stop_participation', { p_event: i.evento, p_note: i.nota ?? null }).abortSignal(corte.signal)
        : await supabase.rpc('set_readiness', {
          p_event: i.evento, p_status: i.status,
          ...(i.auto ? { p_auto: true } : { p_distance_km: i.km, p_channel: i.canal ?? 'app' }),
        }).abortSignal(corte.signal);
    clearTimeout(relogio);
    if (error) return recusaDefinitiva(status, error.message) ? { tipo: 'recusado', erro: error } : { tipo: 'sem_rede' };
    // Wi-Fi com página de login responde outra coisa no lugar do banco
    if (data != null && typeof data !== 'boolean') return { tipo: 'sem_rede' };
    return { tipo: 'ok', mudou: data !== false };
  },
  aoMudar: () => ouvintes.forEach((f) => f()),
  aoRecusar(i, erro) {
    if (i.auto) return;
    Notifications.scheduleNotificationAsync({
      content: {
        title: 'Seu status guardado não foi aceito',
        body: mensagemDeErro(erro),
        data: { kind: 'readiness_retry', event_id: i.evento },
      },
      trigger: Platform.OS === 'android' ? { channelId: 'readiness' } : null,
    }).catch(() => undefined);
  },
});

let conta = 0;

export async function enviarStatus(
  evento: string, status: Marcacao, extra: { km?: number | null; auto?: boolean; atrasado?: boolean; nota?: string; canal?: 'app' | 'push_action' } = {},
): Promise<Resultado> {
  const eu = (await sessaoGuardada())?.user.id;
  if (!eu) return { estado: 'recusado', erro: new Error('Entre na sua conta para marcar o status.') };
  return fila.enviar({
    id: `${Date.now()}-${++conta}`, eu, evento, status,
    tipo: extra.atrasado ? 'atrasado' : 'status',
    km: extra.km ?? null, nota: extra.nota || null, auto: !!extra.auto, canal: extra.canal ?? 'app', quando: new Date().toISOString(),
  });
}

export const enviarPendentes = () => fila.pendentes();
export const limparFila = () => fila.limpar();
export const itensDoEvento = (evento: string) => fila.situacao().itens.filter((i) => i.evento === evento);

const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export function useFila(): Situacao {
  return useSyncExternalStore(assinar, fila.situacao);
}
