// Regras do fim do evento. Rodar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { duracaoEstendida, encerrado, naRua, podeConfirmarFim, resumoDoFim, situacaoDe } from '../src/fimRegras.ts';

const H = 3_600_000, T = Date.parse('2026-12-13T14:30:00Z');
const iso = (ms) => new Date(ms).toISOString();
const p = (readiness, extra = {}) => ({ rsvp: 'confirmed', readiness, ...extra });
const aberto = { status: 'scheduled', ends_at: iso(T + 8 * H), finished_at: null };
const fechado = { status: 'finished', ends_at: iso(T + 8 * H), finished_at: iso(T + 2 * H) };

test('quem segura o encerramento', () => {
  for (const s of ['preparing', 'on_the_way', 'arrived']) assert.equal(naRua(p(s)), true);
  for (const s of ['pending', 'no_response', 'cannot_go', 'finished', null]) assert.equal(naRua(p(s)), false);
  assert.equal(naRua(p('arrived', { stopped_at: iso(T) })), false);
  assert.equal(naRua(p('arrived', { rsvp: 'declined' })), false);
});

test('encerrar não finaliza: quem não marcou fica sem confirmação', () => {
  assert.equal(situacaoDe(p('arrived'), false), 'arrived');
  assert.equal(situacaoDe(p('arrived'), true), 'unconfirmed');
  assert.equal(situacaoDe(p('finished'), true), 'finished');
  assert.equal(situacaoDe(p('cannot_go'), true), 'cannot_go');
  assert.equal(situacaoDe(p('on_the_way', { stopped_at: iso(T) }), true), 'stopped');
});

test('confirmar a volta: só depois de encerrado e por 24 h', () => {
  assert.equal(encerrado(aberto, T + 7 * H), false);
  assert.equal(encerrado(aberto, T + 8 * H), true);
  assert.equal(podeConfirmarFim(aberto, p('arrived'), T + 3 * H), false);
  assert.equal(podeConfirmarFim(fechado, p('arrived'), T + 3 * H), true);
  assert.equal(podeConfirmarFim(fechado, p('finished'), T + 3 * H), false);
  assert.equal(podeConfirmarFim(fechado, p('arrived'), T + 26 * H), false);
  assert.equal(podeConfirmarFim({ ...fechado, status: 'cancelled' }, p('arrived'), T + 3 * H), false);
});

test('resumo e previsão adiada', () => {
  assert.equal(resumoDoFim({ finished: 3, stopped: 1, unconfirmed: 1 }), '3 finalizaram · 1 parou no caminho · 1 sem confirmação');
  assert.equal(resumoDoFim({ finished: 1, cannot_go: 2 }), '1 finalizou');
  assert.equal(duracaoEstendida(T, 120, T + H), 180);
  assert.equal(duracaoEstendida(T, 120, T + 3 * H), 240);   // previsão já passou: 1 h a partir de agora
  assert.equal(duracaoEstendida(T, 1420, T + H), 1440);
});
