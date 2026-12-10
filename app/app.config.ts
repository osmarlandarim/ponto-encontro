// Estende o app.json. O google-services.json não vai para o git (.gitignore
// da raiz): no EAS Build ele vem da variável de ambiente GOOGLE_SERVICES_JSON
// (tipo arquivo); na máquina local, do arquivo nesta pasta.
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});
