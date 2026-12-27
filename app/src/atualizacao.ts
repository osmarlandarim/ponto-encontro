// Atualização fora da loja (fase de testes):
//   1. EAS Update: mudança só de código chega sozinha. O app já baixa ao abrir
//      e aplica na próxima vez; aqui oferecemos reiniciar na hora.
//   2. APK novo (mudou a parte nativa): a tabela app_releases (migration 016)
//      diz qual é a build mais nova e onde baixar.
import { Alert, Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { supabase } from './supabase';

const INTERVALO = 30 * 60_000;
let ultima = 0;
let avisada = 0;   // versionCode já oferecido nesta sessão

interface Versao { version_code: number; version_name: string; url: string; notes: string | null; required: boolean }

async function apkNovo(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const instalada = Number(Application.nativeBuildVersion);
  if (!Number.isFinite(instalada) || instalada <= 0) return false;
  const { data } = await supabase.rpc('latest_app_release', { p_platform: 'android', p_installed: instalada });
  const v = (data as Versao[] | null)?.[0];
  if (!v || (v.version_code === avisada && !v.required)) return false;
  avisada = v.version_code;
  const corpo = `${v.notes ? `${v.notes}\n\n` : ''}Toque em Atualizar para baixar e depois confirme a instalação.`;
  const baixar = { text: 'Atualizar', onPress: () => { Linking.openURL(v.url); } };
  Alert.alert(
    v.required ? 'Atualize o GIRO LR' : `Nova versão do GIRO LR (${v.version_name})`,
    v.required ? `Esta versão não funciona mais. ${corpo}` : corpo,
    v.required ? [baixar] : [{ text: 'Depois', style: 'cancel' }, baixar],
    { cancelable: !v.required },
  );
  return true;
}

async function codigoNovo(): Promise<boolean> {
  if (__DEV__ || !Updates.isEnabled) return false;
  const r = await Updates.checkForUpdateAsync();
  if (!r.isAvailable) return false;
  const f = await Updates.fetchUpdateAsync();
  if (!f.isNew) return false;
  Alert.alert('O GIRO LR foi atualizado', 'Reiniciar agora para usar a versão nova?', [
    { text: 'Depois', style: 'cancel' },
    { text: 'Reiniciar', onPress: () => { Updates.reloadAsync().catch(() => undefined); } },
  ]);
  return true;
}

/** Ao abrir o app e ao voltar para ele (no máximo a cada 30 min). */
export async function verificarAtualizacoes(forcar = false): Promise<'nova' | 'nada' | 'erro'> {
  const agora = Date.now();
  if (!forcar && agora - ultima < INTERVALO) return 'nada';
  ultima = agora;
  if (forcar) avisada = 0;
  try {
    if (await apkNovo()) return 'nova';   // APK novo já traz o código novo
    return (await codigoNovo()) ? 'nova' : 'nada';
  } catch {
    return 'erro';   // sem rede: tenta na próxima
  }
}

/** Para mostrar no Perfil. */
export function textoVersao(): string {
  const id = Updates.updateId ? ` · ${Updates.updateId.slice(0, 8)}` : '';
  return `Versão ${Application.nativeApplicationVersion ?? '?'} (${Application.nativeBuildVersion ?? '?'})${id}`;
}
