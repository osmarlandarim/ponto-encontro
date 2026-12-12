// Estende o app.json. O google-services.json não vai para o git (.gitignore
// da raiz): no EAS Build ele vem da variável de ambiente GOOGLE_SERVICES_JSON
// (tipo arquivo); na máquina local, do arquivo nesta pasta.
// ANDROID_VERSION_CODE: número da build no APK gerado neste computador
// (scripts/apk-local.ps1). No EAS ele vem do servidor (appVersionSource remote).
import type { ConfigContext, ExpoConfig } from 'expo/config';

const versionCode = Number(process.env.ANDROID_VERSION_CODE) || undefined;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(versionCode ? { versionCode } : {}),
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});
