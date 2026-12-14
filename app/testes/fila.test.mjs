// Regras da fila de status sem internet. Rodar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { comFila, criarFila, enfileirar, recusaDefinitiva } from '../src/filaRegras.ts';

let n = 0;
const item = (status, extra = {}) => ({
  id: `i${++n}`, eu: 'ana', evento: 'e1', tipo: 'status', status, km: null, auto: false, quando: `t${n}`, ...extra,
});
const nomes = (f) => f.map((i) => i.status + (i.auto ? '*' : ''));

function montar(opcoes = {}) {
  const m = { guardado: [], rede: true, enviados: [], recusados: [], eu: 'ana', resposta: null };
  m.fila = criarFila({
    ler: async () => m.guardado,
    gravar: async (f) => { m.guardado = f; },
    usuario: async () => m.eu,
    enviar: async (i) => {
      if (m.demora) await m.demora;
      if (!m.rede) return { tipo: 'sem_rede' };
      m.enviados.push(i);
      return m.resposta?.(i) ?? { tipo: 'ok', mudou: true };
    },
    aoRecusar: (i) => m.recusados.push(i),
    ...opcoes,
  });
  return m;
}

test('o último toque vale; "Finalizei" mantém o passo anterior', () => {
  let f = enfileirar([], item('preparing'));
  f = enfileirar(f, item('on_the_way'));
  assert.deepEqual(nomes(f), ['on_the_way']);
  f = enfileirar(f, item('arrived', { auto: true }));
  f = enfileirar(f, item('finished', { km: 40 }));
  f = enfileirar(f, item('finished', { km: 42 }));
  assert.deepEqual(nomes(f), ['on_the_way', 'arrived*', 'finished']);
  assert.equal(f[2].km, 42);
  f = enfileirar(f, item('cannot_go', { evento: 'e2' }));
  f = enfileirar(f, item('cannot_go'));
  assert.deepEqual(f.map((i) => i.evento), ['e2', 'e1']);
});

test('com rede envia na hora e esvazia', async () => {
  const m = montar();
  assert.deepEqual(await m.fila.enviar(item('on_the_way')), { estado: 'enviado', mudou: true });
  assert.equal(m.guardado.length, 0);
});

test('sem rede guarda; quando volta, envia em ordem', async () => {
  const m = montar();
  m.rede = false;
  assert.equal((await m.fila.enviar(item('on_the_way'))).estado, 'guardado');
  assert.equal((await m.fila.enviar(item('finished', { km: 30 }))).estado, 'guardado');
  assert.equal(m.fila.situacao().semRede, true);
  m.rede = true;
  await m.fila.pendentes();
  assert.deepEqual(nomes(m.enviados), ['on_the_way', 'finished']);
  assert.deepEqual(m.fila.situacao(), { itens: [], semRede: false });
});

test('app morto: outra instância envia o que ficou guardado', async () => {
  const a = montar();
  a.rede = false;
  await a.fila.enviar(item('arrived'));
  const b = montar();
  b.guardado = a.guardado;
  await b.fila.pendentes();
  assert.deepEqual(nomes(b.enviados), ['arrived']);
});

test('recusa: volta para quem espera; depois, avisa à parte', async () => {
  const m = montar();
  m.resposta = () => ({ tipo: 'recusado', erro: 'ERR_WINDOW_CLOSED' });
  assert.deepEqual(await m.fila.enviar(item('arrived')), { estado: 'recusado', erro: 'ERR_WINDOW_CLOSED' });
  assert.equal(m.recusados.length, 0);
  m.rede = false;
  await m.fila.enviar(item('arrived'));
  m.rede = true;
  await m.fila.pendentes();
  assert.equal(m.recusados.length, 1);
  assert.equal(m.guardado.length, 0);
});

test('rede lenta: responde "guardado" e ainda assim entrega', async () => {
  const m = montar({ limite: 10 });
  let soltar;
  m.demora = new Promise((ok) => { soltar = ok; });
  assert.equal((await m.fila.enviar(item('on_the_way'))).estado, 'guardado');
  soltar();
  await m.fila.pendentes();
  assert.deepEqual(nomes(m.enviados), ['on_the_way']);
  assert.deepEqual(m.fila.situacao(), { itens: [], semRede: false });
});

test('toques rápidos: os dois resolvem e o último fica', async () => {
  const m = montar();
  await Promise.all([m.fila.enviar(item('preparing')), m.fila.enviar(item('on_the_way'))]);
  assert.equal(m.enviados.at(-1).status, 'on_the_way');
  assert.equal(m.guardado.length, 0);
});

test('não envia status de outra conta nem sem login', async () => {
  const m = montar();
  m.guardado = [item('arrived', { eu: 'bia' }), item('on_the_way')];
  m.eu = null;
  await m.fila.pendentes();
  assert.equal(m.guardado.length, 2);
  m.eu = 'ana';
  await m.fila.pendentes();
  assert.deepEqual(m.enviados.map((i) => i.eu), ['ana']);
});

test('tela: mostra o que está na fila, sem o automático passar por cima', () => {
  const meu = { rsvp: 'confirmed', readiness: 'pending', readiness_updated_at: null, distance_km: null };
  const r = comFila(meu, [item('on_the_way'), item('arrived', { auto: true }), item('finished', { km: 12 })]);
  assert.equal(r.readiness, 'finished');
  assert.equal(r.distance_km, 12);
  assert.equal(comFila({ ...meu, readiness: 'cannot_go' }, [item('arrived', { auto: true })]).readiness, 'cannot_go');
  assert.equal(comFila({ ...meu, rsvp: 'maybe' }, [item('on_the_way', { tipo: 'atrasado' })]).rsvp, 'confirmed');
});

test('o que é recusa e o que é para tentar de novo', () => {
  assert.equal(recusaDefinitiva(400, 'ERR_WINDOW_CLOSED'), true);
  assert.equal(recusaDefinitiva(400, 'ERR_NOT_AUTHENTICATED'), false);
  for (const s of [0, 401, 403, 429, 500, 503]) assert.equal(recusaDefinitiva(s, ''), false);
});

test('"Parei no caminho" mantém o passo anterior e o automático não passa por cima', () => {
  const f = enfileirar(enfileirar([], item('on_the_way')), item('stopped', { nota: 'pneu furou' }));
  assert.deepEqual(nomes(f), ['on_the_way', 'stopped']);
  assert.deepEqual(nomes(enfileirar(f, item('finished'))), ['on_the_way', 'finished']);
  const meu = { rsvp: 'confirmed', readiness: 'preparing', readiness_updated_at: null, distance_km: null };
  const r = comFila(meu, [...f, item('finished', { auto: true })]);
  assert.equal(r.readiness, 'on_the_way');
  assert.equal(r.stop_note, 'pneu furou');
  assert.equal(comFila(r, [item('arrived')]).stopped_at, null);
});
