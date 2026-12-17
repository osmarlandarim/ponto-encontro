// Previsão do tempo do evento (SPEC P21, parte 1): busca na Open-Meteo e
// recorta as horas do encontro. Sem dependência de Deno: testável no Node.

/** Quantos dias a Open-Meteo prevê. Evento mais longe que isso ainda não tem previsão. */
export const DIAS_DE_PREVISAO = 16;
/** Depois disso a previsão é só tendência: o app avisa que pode mudar. */
export const DIAS_CONFIAVEIS = 7;
/** Validade da previsão guardada (a Open-Meteo atualiza os modelos a cada hora). */
export const VALIDADE_MS = 60 * 60_000;
/** Se a Open-Meteo falhar, ainda vale mostrar a última busca até esta idade. */
export const VALIDADE_MAXIMA_MS = 12 * 60 * 60_000;
/** No máximo tantas linhas no card; eventos longos pulam de 2 em 2 h ou mais. */
export const MAX_HORAS = 10;

const H = 3_600_000;

const VARIAVEIS = [
  "temperature_2m", "apparent_temperature", "precipitation_probability", "precipitation",
  "weather_code", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "uv_index", "is_day",
] as const;

export interface RespostaOpenMeteo {
  hourly: { time: number[] } & Record<(typeof VARIAVEIS)[number], (number | null)[]>;
  daily: { time: number[]; sunrise: number[]; sunset: number[] };
}

export interface HoraPrevista {
  t: string;               // ISO, início da hora
  temp: number | null;     // °C
  sensacao: number | null; // °C
  chuva_prob: number | null; // %
  chuva_mm: number | null;
  codigo: number | null;   // código WMO do tempo
  vento: number | null;    // km/h
  rajada: number | null;   // km/h
  direcao: number | null;  // graus, de onde o vento vem
  uv: number | null;
  dia: boolean;
}

export type Previsao =
  | { estado: "ok"; horas: HoraPrevista[]; nascer: string | null; por: string | null; distante: boolean; atualizada_em: string; fonte: "Open-Meteo" }
  | { estado: "sem_pino" }
  | { estado: "longe"; disponivel_em: string }
  | { estado: "passou" };

/** Arredonda para uma grade de 0,05° (~5 km): eventos vizinhos dividem a mesma busca. */
export function arredondar(x: number): number {
  return Math.round(x * 20) / 20;
}

export function urlOpenMeteo(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    hourly: VARIAVEIS.join(","),
    daily: "sunrise,sunset",
    timezone: "auto",
    timeformat: "unixtime",
    wind_speed_unit: "kmh",
    forecast_days: String(DIAS_DE_PREVISAO),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** As horas mostradas: do início (hora cheia) até o término previsto, no máximo MAX_HORAS linhas. */
export function horasDoEncontro(inicio: number, fim: number): number[] {
  const primeira = Math.floor(inicio / H) * H;
  const ultima = Math.max(primeira, Math.ceil(fim / H) * H);
  const total = Math.round((ultima - primeira) / H) + 1;
  const passo = Math.ceil(total / MAX_HORAS);
  const horas: number[] = [];
  for (let t = primeira; t <= ultima && horas.length < MAX_HORAS; t += passo * H) horas.push(t);
  return horas;
}

/** Recorta a resposta da Open-Meteo para a janela do evento. */
export function recortar(
  r: RespostaOpenMeteo,
  inicio: number,
  fim: number,
  buscadaEm: number,
  agora: number,
): Previsao {
  if (fim < agora) return { estado: "passou" };
  // A série é de hora em hora; a posição mais próxima também serve a fusos de meia hora
  const t0 = (r.hourly.time[0] ?? 0) * 1000;
  const posicao = (t: number) => {
    const i = Math.round((t - t0) / H);
    return i >= 0 && i < r.hourly.time.length ? i : undefined;
  };
  const ultimaPrevista = (r.hourly.time.at(-1) ?? 0) * 1000;
  if (inicio > ultimaPrevista) {
    return { estado: "longe", disponivel_em: new Date(inicio - (DIAS_DE_PREVISAO - 1) * 24 * H).toISOString() };
  }
  const v = (nome: (typeof VARIAVEIS)[number], i: number) => {
    const x = r.hourly[nome]?.[i];
    return typeof x === "number" ? Math.round(x * 10) / 10 : null;
  };
  const horas: HoraPrevista[] = [];
  for (const t of horasDoEncontro(inicio, fim)) {
    const i = posicao(t);
    if (i === undefined) continue;
    horas.push({
      t: new Date(r.hourly.time[i] * 1000).toISOString(),
      temp: v("temperature_2m", i), sensacao: v("apparent_temperature", i),
      chuva_prob: v("precipitation_probability", i), chuva_mm: v("precipitation", i),
      codigo: v("weather_code", i), vento: v("wind_speed_10m", i), rajada: v("wind_gusts_10m", i),
      direcao: v("wind_direction_10m", i), uv: v("uv_index", i), dia: v("is_day", i) !== 0,
    });
  }
  if (horas.length === 0) return { estado: "passou" };

  // Nascer e pôr do sol do dia do início (os dias da resposta já são no fuso do lugar)
  const d = r.daily.time.findLastIndex((t) => t * 1000 <= inicio);
  const sol = (lista: number[]) => (d >= 0 && lista[d] ? new Date(lista[d] * 1000).toISOString() : null);
  return {
    estado: "ok",
    horas,
    nascer: sol(r.daily.sunrise),
    por: sol(r.daily.sunset),
    distante: inicio - agora > DIAS_CONFIAVEIS * 24 * H,
    atualizada_em: new Date(buscadaEm).toISOString(),
    fonte: "Open-Meteo",
  };
}
