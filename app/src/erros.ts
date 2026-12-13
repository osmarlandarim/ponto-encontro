// Relato de erros (Sentry, plano gratuito). Sai do celular só o erro, o modelo
// do aparelho e a versão do app (errosRegras.ts). Sem gravação de tela, sem
// medição de uso e sem identificar a pessoa.
//
// Precisa ser o primeiro import do index.ts, para pegar erros ao carregar o
// resto, inclusive nas tarefas com o app fechado.
import * as Sentry from '@sentry/react-native';
import { SENTRY_DSN, SUPABASE_URL } from './config';
import { limpar, limparPasso } from './errosRegras';

Sentry.init({
  dsn: SENTRY_DSN,
  enabled: !__DEV__,
  environment: 'teste',
  sendDefaultPii: false,
  enableAutoSessionTracking: false,
  attachScreenshot: false,
  attachViewHierarchy: false,
  beforeBreadcrumb: (p) => limparPasso(p, SUPABASE_URL),
  beforeSend: (e) => {
    delete e.user;
    delete e.request;
    delete e.extra;
    delete e.server_name;
    e.breadcrumbs = e.breadcrumbs?.map((p) => limparPasso(p, SUPABASE_URL)).filter((p) => p !== null);
    if (e.message) e.message = limpar(e.message);
    if (e.logentry) delete e.logentry;
    for (const x of e.exception?.values ?? []) if (x.value) x.value = limpar(x.value);
    return e;
  },
});

/** Erro que o app tratou, mas não esperava ("Não deu certo"). */
export function relatar(texto: string): void {
  Sentry.captureException(new Error(limpar(texto)));
}
