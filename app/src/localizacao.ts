// Pino do ponto de encontro (SPEC P19): coordenadas a partir de um link de
// mapa ou da posição atual, e distância entre dois pontos.
import * as Location from 'expo-location';

export interface Coordenadas { lat: number; lng: number }

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
// Do mais preciso para o menos: !3d!4d é o pino do lugar; @ é o centro do mapa.
const PADROES = [
  new RegExp(String.raw`!3d${NUM}!4d${NUM}`),
  new RegExp(String.raw`[?&](?:q|ll|query|destination|daddr|center)=(?:loc:)?${NUM}(?:,|%2C)\s*(?:\+|%20)?${NUM}`, 'i'),
  new RegExp(String.raw`geo:${NUM},${NUM}`, 'i'),
  new RegExp(String.raw`@${NUM},${NUM}`),
  new RegExp(String.raw`^\s*${NUM}\s*,\s*${NUM}\s*$`),
];

function valida(lat: number, lng: number): Coordenadas | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Coordenadas escritas no texto (link do Google Maps, Waze, geo: ou "lat, lng"). */
export function coordenadasDoTexto(texto: string): Coordenadas | null {
  let t = texto.trim();
  try { t = decodeURIComponent(t); } catch { /* fica como veio */ }
  for (const p of PADROES) {
    const m = t.match(p);
    if (m) {
      const c = valida(Number(m[1]), Number(m[2]));
      if (c) return c;
    }
  }
  return null;
}

/**
 * O lugar de um link (ou do texto compartilhado pelo app de mapas, "Nome
 * https://maps.app.goo.gl/..."). Link curto: segue até o endereço final. Se
 * ele só trouxer o nome do lugar, sem coordenadas, devolve o nome.
 */
export async function lerLink(texto: string): Promise<{ pino?: Coordenadas; nome?: string }> {
  const direto = coordenadasDoTexto(texto);
  if (direto) return { pino: direto };
  const url = texto.match(/https?:\/\/\S+/)?.[0];
  if (!url) return {};
  const doUrl = coordenadasDoTexto(url);
  if (doUrl) return { pino: doUrl };
  const antes = texto.slice(0, texto.indexOf(url)).trim();
  try {
    const r = await fetch(url, { method: 'GET' });
    const final = coordenadasDoTexto(r.url);
    if (final) return { pino: final };
    const corpo = (await r.text()).slice(0, 200_000);
    const pino = coordenadasDoTexto(corpo.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/)?.[0] ?? '');
    return pino ? { pino } : { nome: nomeNoLink(r.url) ?? (antes || undefined) };
  } catch {
    return { nome: nomeNoLink(url) ?? (antes || undefined) };
  }
}

/** Nome ou endereço escrito no link: /maps/place/<nome>/... ou ?q=<nome>. */
export function nomeNoLink(url: string): string | undefined {
  const bruto = url.match(/\/maps\/(?:place|search)\/([^/?#@]+)/)?.[1] ?? url.match(/[?&](?:q|query)=([^&#]+)/)?.[1];
  if (!bruto) return undefined;
  try {
    return decodeURIComponent(bruto.replace(/\+/g, ' ')).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Posição atual, pedindo a permissão de uso com o app aberto. Null se negar. */
export async function posicaoAtual(pedir = true): Promise<Coordenadas | null> {
  const perm = pedir ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
  if (perm.status !== 'granted') return null;
  const tempo = new Promise<null>((ok) => setTimeout(() => ok(null), 15_000));
  const pos = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
    tempo,
  ]);
  // Uma posição velha marcaria o lugar errado
  const p = pos ?? await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }).catch(() => null);
  return p ? valida(p.coords.latitude, p.coords.longitude) : null;
}

export interface Lugar extends Coordenadas { endereco: string; metros: number | null }

/**
 * Acha um lugar pelo nome ("Shopping Estação"), com a busca de endereços do
 * Android. Procura na cidade da pessoa e fica com o mais perto dela. É um
 * palpite: a tela mostra o endereço para a pessoa confirmar.
 */
export async function buscarLugar(nome: string): Promise<Lugar | null> {
  if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') return null;   // a busca exige
  // Basta saber a cidade: a última posição conhecida serve e não demora
  const ultima = await Location.getLastKnownPositionAsync().catch(() => null);
  const eu = ultima ? valida(ultima.coords.latitude, ultima.coords.longitude) : await posicaoAtual(false);
  const procurar = async (texto: string) => {
    const r = await Location.geocodeAsync(texto).catch(() => []);
    return r.map((x) => valida(x.latitude, x.longitude)).filter((x): x is Coordenadas => !!x);
  };
  const enderecoDe = async (c: Coordenadas) =>
    (await Location.reverseGeocodeAsync({ latitude: c.lat, longitude: c.lng }).catch(() => []))[0];

  const aqui = eu ? await enderecoDe(eu) : undefined;
  const cidade = aqui ? [aqui.city ?? aqui.subregion, aqui.region].filter(Boolean).join(', ') : '';
  let achados = cidade ? await procurar(`${nome}, ${cidade}`) : [];
  if (cidade && achados.length > 0) {
    // Nome desconhecido: o Android devolve o centro da cidade. Não serve.
    const centro = await procurar(cidade);
    achados = achados.filter((a) => !centro.some((c) => distancia(a, c) < 100));
  }
  if (achados.length === 0) achados = await procurar(nome);
  if (eu) achados.sort((a, b) => distancia(eu, a) - distancia(eu, b));
  const melhor = achados[0];
  if (!melhor) return null;
  const metros = eu ? distancia(eu, melhor) : null;
  if (metros !== null && metros > 300_000) return null;   // outro estado: quase sempre é engano
  const e = await enderecoDe(melhor);
  const rua = [e?.street ?? e?.name, e?.streetNumber].filter(Boolean).join(', ');
  return { ...melhor, metros, endereco: [rua, e?.district, e?.city ?? e?.subregion].filter(Boolean).join(' · ') || textoCoordenadas(melhor) };
}

/** Distância em metros (haversine). */
export function distancia(a: Coordenadas, b: Coordenadas): number {
  const R = 6_371_000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function textoCoordenadas(c: Coordenadas): string {
  return `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
}
