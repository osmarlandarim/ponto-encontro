// Regras da marcação automática pela localização. Rodar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cruzar, marcarPreparo, marcarSaida, virarSaida } from '../src/cercasRegras.ts';

const MIN = 60_000, INICIO = 100 * MIN;
const casa = { lat: -25.445, lng: -49.287 }, trabalho = { lat: -25.40, lng: -49.25 };
const evento = (extra = {}) => ({ titulo: 'Pedal', inicio: INICIO, fim: INICIO + 300 * MIN, ...extra });

test('esqueceu de marcar: preparo → saída → fim ao voltar', () => {
  const ev = evento();
  marcarPreparo(ev, casa, false, 0);
  assert.equal(cruzar(ev, 'p', true, 1), null);           // aviso inicial do Android
  assert.equal(cruzar(ev, 'p', false, 50 * MIN), 'saiu');
  assert.equal(ev.p, undefined);
  assert.equal(ev.s.lat, casa.lat);
  assert.equal(cruzar(ev, 's', false, 50 * MIN), null);   // aviso inicial da cerca nova
  assert.equal(cruzar(ev, 's', true, INICIO + 120 * MIN), 'finalizou');
});

test('"Ainda não saí": desfaz e não tenta de novo', () => {
  const ev = evento();
  marcarPreparo(ev, trabalho, false, 0);
  assert.equal(cruzar(ev, 'p', false, 10 * MIN), 'saiu');
  marcarPreparo(ev, casa, false, 20 * MIN);
  assert.equal(ev.s, undefined);
  assert.equal(ev.p, undefined);
  assert.equal(ev.semSaidaAuto, true);
  marcarSaida(ev, casa, 30 * MIN);                        // saiu de casa, na mão
  assert.equal(ev.s.lat, casa.lat);
  cruzar(ev, 's', false, 35 * MIN);
  assert.equal(cruzar(ev, 's', true, INICIO + 60 * MIN), 'finalizou');
});

test('"A caminho" na mão vale mais que o preparo; a primeira saída na mão fica', () => {
  const ev = evento();
  marcarPreparo(ev, trabalho, false, 0);
  marcarSaida(ev, casa, 10 * MIN);
  assert.equal(ev.p, undefined);
  assert.equal(ev.s.lat, casa.lat);
  marcarSaida(ev, trabalho, 20 * MIN);
  assert.equal(ev.s.lat, casa.lat);
  marcarPreparo(ev, trabalho, false, 25 * MIN);           // voltou atrás de um toque seu: volta a vigiar
  assert.equal(ev.semSaidaAuto, undefined);
  assert.equal(ev.p.lat, trabalho.lat);
});

test('"A caminho" sem GPS usa o lugar do preparo', () => {
  const ev = evento();
  marcarPreparo(ev, casa, false, 0);
  marcarSaida(ev, null, 10 * MIN);
  assert.equal(ev.s.lat, casa.lat);
  virarSaida(ev);                                         // sem preparo: não mexe
  assert.equal(ev.s.lat, casa.lat);
});

test('não vigia sem posição nem perto do encontro', () => {
  const a = evento(), b = evento();
  marcarPreparo(a, null, false, 0);
  marcarPreparo(b, casa, true, 0);
  assert.equal(a.p ?? b.p, undefined);
});

test('volta rápida antes do início não finaliza; a próxima saída conta', () => {
  const ev = evento();
  marcarPreparo(ev, casa, false, 0);
  cruzar(ev, 'p', false, 10 * MIN);
  assert.equal(cruzar(ev, 's', true, 50 * MIN), null);
  cruzar(ev, 's', false, 90 * MIN);
  assert.equal(cruzar(ev, 's', true, INICIO + 90 * MIN), 'finalizou');
});

test('encontro: chegar marca, e o aviso inicial de fora não conta como saída', () => {
  const ev = evento({ e: { ...casa, dentro: false, criadaEm: 0 } });
  assert.equal(cruzar(ev, 'e', false, 1), null);
  assert.equal(ev.e.saiuEm, undefined);
  assert.equal(cruzar(ev, 'e', true, 80 * MIN), 'chegou');
});
