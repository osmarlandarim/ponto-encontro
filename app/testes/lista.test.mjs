// Regras da lista do que levar. Rodar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoDeSaida, comMarcas, enumerar, juntarItens, mesmosItens, progresso, MODELOS } from '../src/listaRegras.ts';

const i = (label, marcado = false, obrigatorio = false) => ({ id: label, label, marcado, obrigatorio });

test('juntar itens: separa, limpa e não repete', () => {
  assert.deepEqual(juntarItens(['Capacete'], ' luvas ,  óculos   escuros; CAPACETE\n\nGPS,'), ['Capacete', 'luvas', 'óculos escuros', 'GPS']);
  assert.deepEqual(juntarItens(['a'], '  '), ['a']);
  assert.equal(juntarItens([], 'x'.repeat(100))[0].length, 60);
});

test('a marcação do celular vale por cima da do servidor', () => {
  const l = [i('a', true), i('b')];
  assert.deepEqual(comMarcas(l, { a: false, b: true, sumiu: true }).map((x) => x.marcado), [false, true]);
  assert.equal(comMarcas(l, { a: true })[0], l[0]);   // nada mudou: mesmo objeto
  assert.deepEqual(progresso(l), { feitos: 1, total: 2 });
});

test('enumerar', () => {
  assert.equal(enumerar([]), '');
  assert.equal(enumerar(['a']), 'a');
  assert.equal(enumerar(['a', 'b', 'c']), 'a, b e c');
  assert.equal(enumerar(['a', 'b', 'c', 'd'], 2), 'a, b e mais 2');
});

test('aviso ao sair: só com algo faltando, e mais forte no obrigatório', () => {
  assert.equal(avisoDeSaida([]), null);
  assert.equal(avisoDeSaida([i('a', true, true), i('b', true)]), null);
  assert.deepEqual(avisoDeSaida([i('Sapatilha'), i('GPS'), i('Capacete', true, true)]),
    { titulo: 'Sair mesmo assim?', texto: 'Sem marcar na sua lista: Sapatilha e GPS.' });
  const forte = avisoDeSaida([i('Capacete', false, true), i('GPS')]);
  assert.equal(forte.titulo, 'Falta um item obrigatório');
  assert.match(forte.texto, /^Obrigatório neste encontro: Capacete\.\n\nDa sua lista: GPS\./);
});

test('modelos prontos cabem nos limites do banco e não repetem item', () => {
  for (const m of MODELOS) {
    assert.ok(m.nome.length <= 40);
    assert.ok(mesmosItens(juntarItens([], m.itens.join('\n')), m.itens), m.nome);
  }
});
