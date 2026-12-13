// Manda ao Sentry o mapa do código da pasta dist, logo depois do "eas update",
// para os erros mostrarem arquivo e linha. Lê SENTRY_* do .env.local.
// Uso, na pasta app/:  node scripts/mapa-sentry.mjs
// (O sentry-expo-upload-sourcemaps não acha o sentry-cli no Windows.)
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const PASTA = 'dist/_expo/static/js/android';
try { process.loadEnvFile('.env.local'); } catch { /* as variáveis podem vir do ambiente */ }
for (const v of ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT']) {
  if (!process.env[v]) { console.error(`Falta ${v} no .env.local`); process.exit(1); }
}
// O Metro grava "debugId"; o Sentry casa o erro com o mapa por "debug_id"
for (const nome of readdirSync(PASTA).filter((n) => n.endsWith('.map'))) {
  const mapa = JSON.parse(readFileSync(`${PASTA}/${nome}`, 'utf8'));
  if (!mapa.debugId) { console.error(`${nome} sem debugId: confira o metro.config.js`); process.exit(1); }
  writeFileSync(`${PASTA}/${nome}`, JSON.stringify({ ...mapa, debug_id: mapa.debugId }));
}
const { SentryCli } = createRequire(import.meta.url)('@sentry/cli');
const cli = SentryCli.getPath();
const r = spawnSync(cli, ['sourcemaps', 'upload', '--debug-id-reference', '--ext', 'hbc', '--ext', 'map', PASTA], { stdio: 'inherit' });
process.exit(r.status ?? 1);
