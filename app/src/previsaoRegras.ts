// Previsão do tempo do evento (SPEC P21, parte 1): textos e avisos a partir
// do que a Edge Function forecast devolve. Sem React: testável no Node.

export interface HoraPrevista {
  t: string;
  temp: number | null;
  sensacao: number | null;
  chuva_prob: number | null;
  chuva_mm: number | null;
  codigo: number | null;
  vento: number | null;
  rajada: number | null;
  direcao: number | null;
  uv: number | null;
  dia: boolean;
}

export type Previsao =
  | { estado: 'ok'; horas: HoraPrevista[]; nascer: string | null; por: string | null; distante: boolean; atualizada_em: string; fonte: string }
  | { estado: 'sem_pino' }
  | { estado: 'longe'; disponivel_em: string }
  | { estado: 'passou' };

export type Icone = 'sol' | 'poucasNuvens' | 'nublado' | 'neblina' | 'garoa' | 'chuva' | 'trovoada' | 'neve';

/** Códigos WMO do tempo (Open-Meteo): texto e ícone. `grau` ordena da calmaria ao pior. */
const TEMPO: Record<number, { texto: string; icone: Icone; grau: number }> = {
  0: { texto: 'Céu limpo', icone: 'sol', grau: 0 },
  1: { texto: 'Poucas nuvens', icone: 'poucasNuvens', grau: 1 },
  2: { texto: 'Parcialmente nublado', icone: 'poucasNuvens', grau: 2 },
  3: { texto: 'Nublado', icone: 'nublado', grau: 3 },
  45: { texto: 'Neblina', icone: 'neblina', grau: 4 },
  48: { texto: 'Neblina com geada', icone: 'neblina', grau: 4 },
  51: { texto: 'Garoa fraca', icone: 'garoa', grau: 5 },
  53: { texto: 'Garoa', icone: 'garoa', grau: 5 },
  55: { texto: 'Garoa forte', icone: 'garoa', grau: 6 },
  56: { texto: 'Garoa congelante', icone: 'garoa', grau: 6 },
  57: { texto: 'Garoa congelante', icone: 'garoa', grau: 6 },
  61: { texto: 'Chuva fraca', icone: 'chuva', grau: 7 },
  63: { texto: 'Chuva', icone: 'chuva', grau: 8 },
  65: { texto: 'Chuva forte', icone: 'chuva', grau: 9 },
  66: { texto: 'Chuva congelante', icone: 'chuva', grau: 8 },
  67: { texto: 'Chuva congelante forte', icone: 'chuva', grau: 9 },
  71: { texto: 'Neve fraca', icone: 'neve', grau: 7 },
  73: { texto: 'Neve', icone: 'neve', grau: 8 },
  75: { texto: 'Neve forte', icone: 'neve', grau: 9 },
  77: { texto: 'Grãos de neve', icone: 'neve', grau: 7 },
  80: { texto: 'Pancadas de chuva fracas', icone: 'chuva', grau: 7 },
  81: { texto: 'Pancadas de chuva', icone: 'chuva', grau: 8 },
  82: { texto: 'Pancadas de chuva fortes', icone: 'chuva', grau: 9 },
  85: { texto: 'Pancadas de neve', icone: 'neve', grau: 8 },
  86: { texto: 'Pancadas de neve fortes', icone: 'neve', grau: 9 },
  95: { texto: 'Trovoada', icone: 'trovoada', grau: 10 },
  96: { texto: 'Trovoada com granizo', icone: 'trovoada', grau: 11 },
  99: { texto: 'Trovoada com granizo forte', icone: 'trovoada', grau: 11 },
};

const DESCONHECIDO = { texto: 'Sem descrição', icone: 'nublado' as Icone, grau: -1 };

export function tempo(codigo: number | null): { texto: string; icone: Icone; grau: number } {
  return (codigo != null && TEMPO[codigo]) || DESCONHECIDO;
}

/** De onde o vento vem, em 8 direções: N, NE, L, SE, S, SO, O, NO. */
export function cardeal(graus: number | null): string {
  if (graus == null) return '';
  const nomes = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
  return nomes[Math.round((((graus % 360) + 360) % 360) / 45) % 8];
}

const NOME_CARDEAL: Record<string, string> = {
  N: 'norte', NE: 'nordeste', L: 'leste', SE: 'sudeste', S: 'sul', SO: 'sudoeste', O: 'oeste', NO: 'noroeste',
};
export const cardealPorExtenso = (graus: number | null) => NOME_CARDEAL[cardeal(graus)] ?? '';

const num = (xs: (number | null)[]) => xs.filter((x): x is number => typeof x === 'number');
const inteiro = (x: number) => Math.round(x);

export interface Resumo {
  titulo: string;
  icone: Icone;
  linha: string;      // "22 a 27 °C · chuva até 30% · vento até 12 km/h NE"
  alertas: string[];
}

/** O tempo do encontro numa frase, mais os avisos que mudam o que levar ou se vale ir. */
export function resumir(horas: HoraPrevista[]): Resumo {
  // O tempo mais frequente; no empate, o pior
  const contagem = new Map<number, number>();
  for (const h of horas) if (h.codigo != null) contagem.set(h.codigo, (contagem.get(h.codigo) ?? 0) + 1);
  let codigo: number | null = null;
  for (const [cod, n] of contagem) {
    const atual = codigo == null ? 0 : contagem.get(codigo)!;
    if (n > atual || (n === atual && tempo(cod).grau > tempo(codigo).grau)) codigo = cod;
  }
  const t = tempo(codigo);

  const temps = num(horas.map((h) => h.temp));
  const sens = num(horas.map((h) => h.sensacao));
  const probs = num(horas.map((h) => h.chuva_prob));
  const mm = num(horas.map((h) => h.chuva_mm));
  const ventos = num(horas.map((h) => h.vento));
  const rajadas = num(horas.map((h) => h.rajada));
  const uvs = num(horas.filter((h) => h.dia).map((h) => h.uv));

  const partes: string[] = [];
  if (temps.length) {
    const min = inteiro(Math.min(...temps)), max = inteiro(Math.max(...temps));
    partes.push(min === max ? `${min} °C` : `${min} a ${max} °C`);
  }
  const chuvaMax = probs.length ? Math.max(...probs) : null;
  if (chuvaMax != null) partes.push(chuvaMax < 10 ? 'sem chuva' : `chuva até ${inteiro(chuvaMax)}%`);
  if (ventos.length) {
    const max = Math.max(...ventos);
    const h = horas.find((x) => x.vento === max);
    partes.push(`vento até ${inteiro(max)} km/h${h?.direcao != null ? ` ${cardeal(h.direcao)}` : ''}`);
  }

  const alertas: string[] = [];
  if (horas.some((h) => tempo(h.codigo).icone === 'trovoada')) {
    alertas.push('Risco de trovoada. Com raios, procure abrigo e evite lugares abertos.');
  }
  const mmMax = mm.length ? Math.max(...mm) : 0;
  if ((chuvaMax ?? 0) >= 60 || mmMax >= 2) {
    alertas.push(`Chance alta de chuva${chuvaMax != null ? ` (até ${inteiro(chuvaMax)}%)` : ''}: leve capa.`);
  }
  const rajadaMax = rajadas.length ? Math.max(...rajadas) : 0;
  if (rajadaMax >= 50) alertas.push(`Rajadas de vento de até ${inteiro(rajadaMax)} km/h.`);
  const sensMax = sens.length ? Math.max(...sens) : -Infinity;
  if (sensMax >= 32) alertas.push(`Calor forte: sensação de até ${inteiro(sensMax)} °C. Leve água a mais.`);
  const sensMin = sens.length ? Math.min(...sens) : Infinity;
  if (sensMin <= 8) alertas.push(`Frio: sensação de ${inteiro(sensMin)} °C. Leve agasalho.`);
  const uvMax = uvs.length ? Math.max(...uvs) : 0;
  if (uvMax >= 8) alertas.push(`Índice UV muito alto (${inteiro(uvMax)}): use protetor solar.`);

  return { titulo: t.texto, icone: t.icone, linha: partes.join(' · '), alertas };
}
