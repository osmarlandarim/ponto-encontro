// Lista do que levar em cada evento (SPEC P16, migration 020). Marcar funciona
// sem internet: a marcação fica no celular e vai depois. Acrescentar e tirar
// itens exigem rede. Uma cópia das últimas listas abre sem sinal.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { armazenamentoSeguro } from './armazenamento';
import { recusaDefinitiva } from './filaRegras';
import { mensagemDeErro } from './formato';
import { comMarcas, type ItemLevar, type Marcas } from './listaRegras';
import { supabase } from './supabase';

export interface ListaModelo { id: string; name: string; items: string[] }

const CHAVE = 'listas_guardadas';
const MAXIMO = 3;            // eventos com cópia no celular
const ESPERA_REDE = 15_000;

interface Guardado { eu: string; listas: [string, ItemLevar[]][]; marcas: Marcas }
let dados: Guardado = { eu: '', listas: [], marcas: {} };
let visiveis = new Map<string, ItemLevar[]>();
let versao = 0;              // sobe a cada marcação: diz se a leitura ficou velha
const ouvintes = new Set<() => void>();

function mudou(): void {
  visiveis = new Map(dados.listas.map(([ev, itens]) => [ev, comMarcas(itens, dados.marcas)]));
  ouvintes.forEach((f) => f());
}

let gravacao: Promise<unknown> = Promise.resolve();
function gravar(): void {
  const texto = JSON.stringify(dados);
  gravacao = gravacao.then(() => armazenamentoSeguro.setItem(CHAVE, texto)).catch(() => undefined);
}

let abrindo: { eu: string; fim: Promise<void> } | null = null;
/** Lê a cópia do celular, uma vez por conta. */
function abrir(eu: string): Promise<void> {
  if (abrindo?.eu === eu) return abrindo.fim;
  dados = { eu, listas: [], marcas: {} };
  const fim = (async () => {
    try {
      const g = JSON.parse((await armazenamentoSeguro.getItem(CHAVE)) ?? 'null') as Guardado | null;
      if (g?.eu === eu && dados.eu === eu) dados = { ...g, marcas: { ...g.marcas, ...dados.marcas } };
    } catch { /* cópia ilegível: começa vazia */ }
    mudou();
  })();
  abrindo = { eu, fim };
  return fim;
}

/** Ao sair da conta. */
export function limparListas(): void {
  abrindo = null;
  dados = { eu: '', listas: [], marcas: {} };
  mudou();
  gravacao = gravacao.then(() => armazenamentoSeguro.removeItem(CHAVE)).catch(() => undefined);
}

let enviando: Promise<boolean> | null = null;
/** Manda as marcações guardadas. Devolve false se parou por falta de rede. */
export function enviarMarcas(eu: string): Promise<boolean> {
  enviando ??= mandar(eu).finally(() => { enviando = null; });
  return enviando;
}

async function mandar(eu: string): Promise<boolean> {
  await abrir(eu);
  for (;;) {
    const [id, marcado] = Object.entries(dados.marcas)[0] ?? [];
    if (!id) return true;
    const { data: s } = await supabase.auth.getSession();
    if (s.session?.user.id !== eu) return false;
    const corte = new AbortController();
    const relogio = setTimeout(() => corte.abort(), ESPERA_REDE);
    const { data, error, status } = await supabase.rpc('set_packing_checked', { p_item: id, p_checked: marcado }).abortSignal(corte.signal);
    clearTimeout(relogio);
    if (error ? !recusaDefinitiva(status, error.message) : typeof data !== 'boolean') return false;
    if (dados.eu !== eu) return false;
    if (dados.marcas[id] !== marcado) continue;   // mudou de novo enquanto ia
    // Aceita (ou o item não existe mais): passa para a cópia e sai da espera
    const marcas = { ...dados.marcas };
    delete marcas[id];
    dados = {
      ...dados, marcas,
      listas: error ? dados.listas : dados.listas.map(([ev, itens]) => [ev, comMarcas(itens, { [id]: marcado! })]),
    };
    mudou();
    gravar();
  }
}

/** Lê a lista do servidor. Lança erro sem rede (a cópia continua na tela). */
export async function carregarLista(evento: string, eu: string): Promise<ItemLevar[]> {
  await abrir(eu);
  for (let vez = 0; ; vez++) {
    await enviarMarcas(eu);
    const v = versao;
    const [obr, meus] = await Promise.all([
      supabase.from('event_required_items').select('id, label, event_required_checks(user_id)').eq('event_id', evento).order('position'),
      supabase.from('event_packing_items').select('id, label, checked').eq('event_id', evento).order('position'),
    ]);
    if (obr.error) throw obr.error;
    if (meus.error) throw meus.error;
    if (dados.eu !== eu) return [];
    if (v !== versao && vez < 3) continue;        // marcou durante a leitura: lê de novo
    const itens: ItemLevar[] = [
      ...(obr.data as { id: string; label: string; event_required_checks: unknown[] }[])
        .map((i) => ({ id: i.id, label: i.label, obrigatorio: true, marcado: i.event_required_checks.length > 0 })),
      ...(meus.data as { id: string; label: string; checked: boolean }[])
        .map((i) => ({ id: i.id, label: i.label, obrigatorio: false, marcado: i.checked })),
    ];
    dados = { ...dados, listas: [[evento, itens] as [string, ItemLevar[]], ...dados.listas.filter(([ev]) => ev !== evento)].slice(0, MAXIMO) };
    mudou();
    gravar();
    return visiveis.get(evento) ?? itens;
  }
}

/** Marca na hora; sem rede, vai depois. */
export function marcarItem(eu: string, id: string, marcado: boolean): void {
  versao++;
  dados = { ...dados, marcas: { ...dados.marcas, [id]: marcado } };
  mudou();
  gravar();
  enviarMarcas(eu).catch(() => undefined);
}

const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
let canais = 0;

/** A lista de um evento, com os obrigatórios em tempo real. itens indefinido: ainda sem nada para mostrar. */
export function useLista(evento: string, eu: string) {
  const itens = useSyncExternalStore(assinar, () => visiveis.get(evento));
  const [erro, setErro] = useState('');
  const recarregar = useCallback(async () => {
    try {
      await carregarLista(evento, eu);
      setErro('');
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, [evento, eu]);

  useEffect(() => {
    // Painel e lista podem estar abertos juntos: um canal para cada tela
    const canal = supabase.channel(`lista:${evento}:${++canais}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_required_items', filter: `event_id=eq.${evento}` }, recarregar)
      .subscribe(() => { recarregar(); });
    // Marcações guardadas sem internet: tenta de novo com a tela aberta
    const t = setInterval(() => { if (Object.keys(dados.marcas).length > 0) recarregar(); }, 20_000);
    return () => { clearInterval(t); supabase.removeChannel(canal); };
  }, [evento, recarregar]);

  return { itens, erro, recarregar };
}

export async function lerModelos(): Promise<ListaModelo[]> {
  const { data, error } = await supabase.from('packing_templates').select('id, name, items').order('name');
  if (error) throw error;
  return data as ListaModelo[];
}
