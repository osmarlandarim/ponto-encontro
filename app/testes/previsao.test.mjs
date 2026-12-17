// Previsão do tempo (SPEC P21, parte 1): recorte das horas na Edge Function
// e textos do card. Rodar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardeal, resumir, tempo } from '../src/previsaoRegras.ts';
import { arredondar, horasDoEncontro, recortar, urlOpenMeteo, MAX_HORAS } from '../../supabase/functions/_shared/previsao.ts';

const H = 3_600_000;
const T = Date.parse('2026-12-20T09:00:00Z');   // 06:00 em São Paulo
const iso = (ms) => new Date(ms).toISOString();

/** Resposta da Open-Meteo com 48 h a partir de T - 6 h, tudo igual menos o que for passado. */
function resposta(muda = {}) {
  const t0 = T - 6 * H;
  const time = Array.from({ length: 48 }, (_, i) => (t0 + i * H) / 1000);
  const col = (v) => time.map((_, i) => (typeof v === 'function' ? v(i) : v));
  return {
    hourly: {
      time,
      temperature_2m: col((i) => 18 + (i % 24) / 2), apparent_temperature: col(20), precipitation_probability: col(0),
      precipitation: col(0), weather_code: col(2), wind_speed_10m: col(10), wind_gusts_10m: col(20),
      wind_direction_10m: col(45), uv_index: col(3), is_day: col(1),
      ...Object.fromEntries(Object.entries(muda).map(([k, v]) => [k, col(v)])),
    },
    daily: {
      time: [Date.parse('2026-12-19T03:00:00Z') / 1000, Date.parse('2026-12-20T03:00:00Z') / 1000],
      sunrise: [Date.parse('2026-12-19T08:10:00Z') / 1000, Date.parse('2026-12-20T08:11:00Z') / 1000],
      sunset: [Date.parse('2026-12-19T22:40:00Z') / 1000, Date.parse('2026-12-20T22:41:00Z') / 1000],
    },
  };
}

test('grade de ~5 km e URL da Open-Meteo', () => {
  assert.equal(arredondar(-25.4284), -25.45);
  assert.equal(arredondar(-49.2733), -49.25);
  const u = new URL(urlOpenMeteo(-25.45, -49.25));
  assert.equal(u.searchParams.get('latitude'), '-25.45');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.match(u.searchParams.get('hourly'), /weather_code/);
});

test('horas do encontro: do início ao término previsto, no máximo 10 linhas', () => {
  assert.deepEqual(horasDoEncontro(T + 30 * 60_000, T + 3 * H), [T, T + H, T + 2 * H, T + 3 * H]);
  const longo = horasDoEncontro(T, T + 23 * H);
  assert.equal(longo.length, 8);   // 24 h em passos de 3 h
  assert.equal(longo[1] - longo[0], 3 * H);
  assert.equal(horasDoEncontro(T, T + 9 * H).length, MAX_HORAS);   // 10 horas cabem de 1 em 1
  assert.deepEqual(horasDoEncontro(T, T), [T]);
});

test('recorte: horas, sol do dia, distante e fora do alcance', () => {
  const p = recortar(resposta(), T, T + 4 * H, T - 2 * H, T - 24 * H);
  assert.equal(p.estado, 'ok');
  assert.equal(p.horas.length, 5);
  assert.equal(p.horas[0].t, iso(T));
  assert.equal(p.horas[0].codigo, 2);
  assert.equal(p.horas[0].dia, true);
  assert.equal(p.nascer, '2026-12-20T08:11:00.000Z');
  assert.equal(p.distante, false);
  assert.equal(p.atualizada_em, iso(T - 2 * H));

  assert.equal(recortar(resposta(), T, T + 4 * H, T, T - 8 * 24 * H).distante, true);
  assert.equal(recortar(resposta(), T, T + 4 * H, T, T + 5 * H).estado, 'passou');
  const longe = recortar(resposta(), T + 60 * H, T + 64 * H, T, T);
  assert.equal(longe.estado, 'longe');
  assert.equal(longe.disponivel_em, iso(T + 60 * H - 15 * 24 * H));
});

test('textos: tempo, direção do vento e resumo calmo', () => {
  assert.equal(tempo(63).texto, 'Chuva');
  assert.equal(tempo(1234).texto, 'Sem descrição');
  assert.equal(cardeal(0), 'N');
  assert.equal(cardeal(44), 'NE');
  assert.equal(cardeal(100), 'L');
  assert.equal(cardeal(350), 'N');
  assert.equal(cardeal(-90), 'O');
  const p = recortar(resposta(), T, T + 2 * H, T, T - H);
  const r = resumir(p.horas);
  assert.equal(r.titulo, 'Parcialmente nublado');
  assert.equal(r.linha, '21 a 22 °C · sem chuva · vento até 10 km/h NE');
  assert.deepEqual(r.alertas, []);
});

test('resumo: o mais frequente, e os avisos de trovoada, chuva, vento, calor, frio e UV', () => {
  const chuva = recortar(resposta({ weather_code: (i) => (i === 7 ? 95 : 61), precipitation_probability: 80 }), T, T + 2 * H, T, T - H);
  const r = resumir(chuva.horas);
  assert.equal(r.titulo, 'Chuva fraca');
  assert.equal(r.icone, 'chuva');
  assert.match(r.alertas[0], /trovoada/);
  assert.match(r.alertas[1], /Chance alta de chuva \(até 80%\)/);

  const extremo = recortar(resposta({ wind_gusts_10m: 55, apparent_temperature: 34, uv_index: 9 }), T, T + 2 * H, T, T - H);
  const a = resumir(extremo.horas).alertas.join(' | ');
  assert.match(a, /Rajadas de vento de até 55 km\/h/);
  assert.match(a, /sensação de até 34 °C/);
  assert.match(a, /UV muito alto \(9\)/);

  const noite = recortar(resposta({ apparent_temperature: 6, uv_index: 9, is_day: 0 }), T, T + 2 * H, T, T - H);
  const n = resumir(noite.horas).alertas.join(' | ');
  assert.match(n, /Frio: sensação de 6 °C/);
  assert.doesNotMatch(n, /UV/);   // UV só conta de dia
});
