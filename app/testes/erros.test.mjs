// O relato de erro não leva dados da pessoa (src/errosRegras.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limpar, limparPasso } from '../src/errosRegras.ts';

const S = 'https://x.supabase.co';

test('tira e-mail, coordenadas, ids, tokens e o resto dos links', () => {
  const t = limpar('falhou ana.b@exemplo.com.br em -25.4372,-49.2697 id 00000000-0000-4000-8000-000000000001 '
    + 'ponto://entrar?code=abc123 https://maps.app.goo.gl/XyZ99 eyJhbGci.eyJzdWIi.abc');
  for (const x of ['ana', 'exemplo', '25.4', '49.2', '00000000', 'abc123', 'XyZ99', 'eyJ']) assert.ok(!t.includes(x), `${x} em: ${t}`);
});

test('mantém o que ajuda a corrigir', () => {
  assert.equal(limpar("Cannot read property 'id' of undefined"), "Cannot read property 'id' of undefined");
  assert.equal(limpar('ERR_QUALQUER: versão 0.2.1, código 42501'), 'ERR_QUALQUER: versão 0.2.1, código 42501');
});

test('chamada ao servidor fica só com o caminho', () => {
  const p = limparPasso({ category: 'fetch', data: { method: 'GET', url: `${S}/rest/v1/profiles?id=eq.123&email=a@b.com`, status_code: 500, request_body: 'segredo' } }, S);
  assert.deepEqual(p.data, { method: 'GET', url: '/rest/v1/profiles', status_code: 500 });
  const f = limparPasso({ category: 'fetch', data: { method: 'POST', url: `${S}/storage/v1/object/fotos/pessoas/1/a.jpg`, status_code: 400 } }, S);
  assert.equal(f.data.url, '/storage/v1/object/fotos/…');
  assert.deepEqual(limparPasso(p, S), p, 'limpar de novo no envio não descarta');
  assert.deepEqual(limparPasso(f, S), f);
});

test('mapas, links, toques e console ficam fora', () => {
  assert.equal(limparPasso({ category: 'fetch', data: { url: 'https://maps.google.com/?q=-25.4,-49.2' } }, S), null);
  assert.equal(limparPasso({ category: 'fetch', data: { url: `${S}.golpe.com/x` } }, S), null);
  assert.equal(limparPasso({ category: 'deeplink', data: { url: 'ponto://entrar?code=1' } }, S), null);
  assert.equal(limparPasso({ category: 'console', data: { arguments: ['x'] } }, S), null);
});
