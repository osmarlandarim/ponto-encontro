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
 * Coordenadas de um link ou de um texto compartilhado pelo app de mapas
 * ("Nome do lugar https://maps.app.goo.gl/..."). Link curto: segue o
 * redirecionamento e procura no endereço final.
 */
export async function coordenadasDoLink(texto: string): Promise<Coordenadas | null> {
  const direto = coordenadasDoTexto(texto);
  if (direto) return direto;
  const url = texto.match(/https?:\/\/\S+/)?.[0];
  if (!url) return null;
  const doUrl = coordenadasDoTexto(url);
  if (doUrl) return doUrl;
  try {
    const r = await fetch(url, { method: 'GET' });
    const final = coordenadasDoTexto(r.url);
    if (final) return final;
    const corpo = (await r.text()).slice(0, 200_000);
    return coordenadasDoTexto(corpo.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/)?.[0] ?? '')
      ?? coordenadasDoTexto(corpo.match(/@-?\d+\.\d+,-?\d+\.\d+/)?.[0] ?? '');
  } catch {
    return null;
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
  const p = pos ?? await Location.getLastKnownPositionAsync().catch(() => null);
  return p ? valida(p.coords.latitude, p.coords.longitude) : null;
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
