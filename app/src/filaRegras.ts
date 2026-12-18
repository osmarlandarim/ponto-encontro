// Fila de status sem internet (SPEC 13): só as regras, sem nada do celular,
// para testar com `npm test`. A ligação com o app fica em fila.ts.
import type { Marcacao, Prontidao, Rsvp } from './status';

export interface Item {
  id: string;
  eu: string;
  evento: string;
  /** atrasado: botão "Saí atrasado" (depart_late), que também confirma a pessoa. */
  tipo: 'status' | 'atrasado';
  status: Marcacao;
  km: number | null;
  /** Recado do "Parei no caminho". */
  nota?: string | null;
  /** Marcado pela localização (P19): o servidor só aceita se for para a frente. */
  auto: boolean;
  /** Por onde foi marcado (P23): botão do painel ou da notificação. Itens antigos não têm. */
  canal?: 'app' | 'push_action';
  quando: string;
}

const termina = (s: Marcacao) => s === 'finished' || s === 'stopped';

/**
 * Junta um status novo à fila. O toque da pessoa troca o que ainda não saiu
 * daquele evento: só o último vale. "Finalizei" e "Parei no caminho" são a
 * exceção, porque o banco exige passar antes por "A caminho" ou "No ponto" (R-ST3).
 */
export function enfileirar(fila: Item[], novo: Item): Item[] {
  if (novo.auto) return [...fila, novo];
  return [
    ...fila.filter((i) => i.evento !== novo.evento || (termina(novo.status) && !termina(i.status))),
    novo,
  ];
}

interface MeuStatus {
  rsvp: Rsvp;
  readiness: Prontidao | null;
  readiness_updated_at: string | null;
  readiness_source?: 'user' | 'timeout' | 'system' | 'geofence';
  distance_km: number | null;
  stopped_at?: string | null;
  stop_note?: string | null;
}

const ANTES_DO_AUTO: Partial<Record<Marcacao, Prontidao[]>> = {
  on_the_way: ['preparing'],
  arrived: ['pending', 'preparing', 'on_the_way', 'no_response'],
  finished: ['on_the_way', 'arrived'],
};

/** Como fica a minha linha depois do que está na fila (para mostrar na tela). */
export function comFila<T extends MeuStatus>(meu: T, itens: Item[]): T {
  return itens.reduce((p, i) => {
    if (i.status === 'stopped') return { ...p, stopped_at: i.quando, stop_note: i.nota ?? null };
    if (i.auto && !(p.readiness && !p.stopped_at && ANTES_DO_AUTO[i.status]?.includes(p.readiness))) return p;
    return {
      ...p,
      rsvp: i.tipo === 'atrasado' ? 'confirmed' : p.rsvp,
      readiness: i.status,
      readiness_updated_at: i.quando,
      readiness_source: i.auto ? 'geofence' : 'user',
      distance_km: i.status === 'finished' ? i.km ?? p.distance_km : null,
      stopped_at: null,
      stop_note: null,
    };
  }, meu);
}

/** O servidor recusou de vez (regra do banco) ou vale tentar de novo? */
export function recusaDefinitiva(status: number, mensagem: string): boolean {
  if (/ERR_NOT_AUTHENTICATED/.test(mensagem)) return false;
  return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
}

export type Envio = { tipo: 'ok'; mudou: boolean } | { tipo: 'recusado'; erro: unknown } | { tipo: 'sem_rede' };
export type Resultado =
  | { estado: 'enviado'; mudou: boolean }
  | { estado: 'guardado' }                    // sem rede: vai depois
  | { estado: 'recusado'; erro: unknown };

export interface Situacao { itens: Item[]; semRede: boolean }

interface Ligacoes {
  ler: () => Promise<Item[]>;
  gravar: (fila: Item[]) => Promise<void>;
  enviar: (item: Item) => Promise<Envio>;
  /** Quem está logado; null sem login. */
  usuario: () => Promise<string | null>;
  aoMudar?: (s: Situacao) => void;
  /** Recusado quando ninguém mais esperava a resposta (enviado depois). */
  aoRecusar?: (item: Item, erro: unknown) => void;
  /** Quanto esperar antes de dizer "guardado" (ms). O envio segue por trás. */
  limite?: number;
}

/** Guarda primeiro, envia depois, um por vez e em ordem. */
export function criarFila(l: Ligacoes) {
  let trava: Promise<unknown> = Promise.resolve();   // ler e gravar sem se atropelar
  let vez: Promise<void> = Promise.resolve();        // um envio por vez
  let naFila = 0;
  let situacao: Situacao = { itens: [], semRede: false };
  const esperando = new Set<string>();
  const resultados = new Map<string, Resultado>();

  function avisar(s: Partial<Situacao>) {
    situacao = { ...situacao, ...s };
    l.aoMudar?.(situacao);
  }

  function alterar(fn: (f: Item[]) => Item[]): Promise<void> {
    const p = trava.then(async () => {
      const antes = await l.ler();
      const depois = fn(antes);
      await l.gravar(depois);
      avisar({ itens: depois });
    });
    trava = p.catch(() => undefined);
    return p;
  }
  const remover = (id: string) => alterar((f) => f.filter((i) => i.id !== id));

  async function rodar(): Promise<void> {
    for (;;) {
      await trava;
      const [item] = await l.ler();
      if (!item) {
        if (situacao.semRede) avisar({ semRede: false });
        return;
      }
      const eu = await l.usuario();
      if (!eu) return;
      if (item.eu !== eu) { await remover(item.id); continue; }   // de outra conta
      const r = await l.enviar(item).catch((): Envio => ({ tipo: 'sem_rede' }));
      if (r.tipo === 'sem_rede') { avisar({ semRede: true }); return; }
      if (r.tipo === 'ok') resultados.set(item.id, { estado: 'enviado', mudou: r.mudou });
      else if (esperando.has(item.id)) resultados.set(item.id, { estado: 'recusado', erro: r.erro });
      else l.aoRecusar?.(item, r.erro);
      if (!esperando.has(item.id)) resultados.delete(item.id);
      if (situacao.semRede) avisar({ semRede: false });
      await remover(item.id);
    }
  }

  function processar(): Promise<void> {
    naFila++;
    vez = vez.then(rodar).catch(() => undefined).finally(() => { naFila--; });
    return vez;
  }

  return {
    situacao: () => situacao,

    async enviar(item: Item): Promise<Resultado> {
      esperando.add(item.id);
      try {
        await alterar((f) => enfileirar(f, item));
        let relogio: ReturnType<typeof setTimeout> | undefined;
        const estourou = await Promise.race([
          processar().then(() => false),
          new Promise<true>((ok) => { relogio = setTimeout(() => ok(true), l.limite ?? 12_000); }),
        ]);
        clearTimeout(relogio);
        const r = resultados.get(item.id);
        if (r) return r;
        if (estourou) avisar({ semRede: true });
        const ainda = situacao.itens.some((i) => i.id === item.id);
        // Fora da fila e sem resposta: foi trocado por um toque mais novo
        return ainda ? { estado: 'guardado' } : { estado: 'enviado', mudou: false };
      } finally {
        esperando.delete(item.id);
        resultados.delete(item.id);
      }
    },

    /** Tenta mandar o que ficou guardado. Seguro chamar a qualquer hora. */
    async pendentes(): Promise<void> {
      if (naFila > 0) return vez;
      const itens = await l.ler();
      if (itens.length !== situacao.itens.length) avisar({ itens });   // app acabou de abrir
      if (itens.length > 0) await processar();
    },

    limpar: () => alterar(() => []),
  };
}
