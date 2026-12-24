// Datas e horas no fuso do aparelho, em pt-BR e 24 h.
import { relatar } from './erros';

export const hora = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });

function mesmoDia(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Hoje", "Amanhã", "Ontem" ou "Sábado, 12 dez". */
export function dia(iso: string | Date, agora = new Date()): string {
  const d = new Date(iso);
  const amanha = new Date(agora); amanha.setDate(agora.getDate() + 1);
  const ontem = new Date(agora); ontem.setDate(agora.getDate() - 1);
  if (mesmoDia(d, agora)) return 'Hoje';
  if (mesmoDia(d, amanha)) return 'Amanhã';
  if (mesmoDia(d, ontem)) return 'Ontem';
  const semana = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  const resto = d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  return `${semana[0].toUpperCase()}${semana.slice(1).replace('-feira', '')}, ${resto}`;
}

/** "sábado, 12 dez", sem "Hoje"/"Amanhã" (para textos lidos depois, como o convite). */
export function data(iso: string | Date): string {
  const d = new Date(iso);
  const semana = d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  return `${semana}, ${d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '')}`;
}

/** "agora", "há 3 min", "há 2 h", "há 3 dias". */
export function ha(iso: string, agora = Date.now()): string {
  const min = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

/** Contagem regressiva "12:30" (mm:ss) ou "2:05:10" (h:mm:ss). */
export function contagem(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Mensagens dos erros ERR_* do banco em português. */
const ERROS: Record<string, string> = {
  ERR_INVALID_TIME: 'Escolha um horário daqui a pelo menos 10 minutos.',
  ERR_INVALID_TRANSITION: 'Esse status não pode ser escolhido agora.',
  ERR_EVENT_ENDED: 'Este evento já foi encerrado.',
  ERR_EVENT_CANCELLED: 'Este evento foi cancelado.',
  ERR_EVENT_PAST: 'Este evento já começou.',
  ERR_INVITE_NOT_FOUND: 'Convite não encontrado. Confira se o link veio completo.',
  ERR_EVENT_NOT_STARTED: 'Só dá para encerrar depois do início.',
  ERR_TOO_EARLY: 'O prazo para responder ainda não passou: marque "A caminho" no seu status.',
  ERR_INVALID_DISTANCE: 'Digite uma distância entre 0 e 500 km.',
  ERR_NOT_ORGANIZER: 'Só quem organiza o evento pode fazer isso.',
  ERR_NOT_ALLOWED: 'Só quem organiza o evento (ou o dono e os admins do grupo) pode fazer isso.',
  ERR_NOT_INVITED: 'Essa pessoa já respondeu ao convite.',
  ERR_INVALID_DURATION: 'A duração precisa ficar entre 30 min e 24 h.',
  ERR_INVALID_WINDOW: 'O alerta precisa ser entre 5 min e 3 h antes, com prazo de resposta menor que a antecedência.',
  ERR_INVALID_FIELD: 'Não foi possível salvar essa alteração.',
  ERR_WINDOW_CLOSED: 'O status abre no horário do alerta. Depois que o evento encerra, dá para marcar o fim por 24 h.',
  ERR_NOT_PARTICIPANT: 'Você não participa deste evento.',
  ERR_NOT_CONFIRMED: 'Confirme presença antes de marcar o status.',
  ERR_INVALID_TITLE: 'Dê um nome ao evento (até 80 caracteres).',
  ERR_INVALID_LOCATION: 'Confira o local.',
  ERR_NOT_FRIEND: 'Só dá para convidar amigos.',
  ERR_FRIEND_CODE_NOT_FOUND: 'Link de amizade não encontrado. Ele pode ter sido trocado.',
  ERR_USER_NOT_FOUND: 'Pessoa não encontrada.',
  ERR_POLL_TOO_LATE: 'A votação precisa fechar até 4 h antes do início, e esse horário já passou.',
  ERR_INVALID_DEADLINE: 'O prazo precisa ser até 4 h antes do início e daqui a pelo menos 5 min.',
  ERR_INVALID_OPTIONS: 'Confira as opções: 2 ou 3, cada uma com nome; link começando com https://.',
  ERR_POLL_NOT_FOUND: 'Votação não encontrada.',
  ERR_POLL_CLOSED: 'Esta votação já fechou.',
  ERR_CANNOT_VOTE: 'Responda "Vou" ou "Talvez" para votar.',
  ERR_OTHER_DISABLED: 'Esta votação não aceita outras sugestões.',
  ERR_INVALID_CONTACTS: 'Confira os contatos: até 3, cada um com nome e telefone com DDD.',
  ERR_EMERGENCY_UNAVAILABLE: 'Os dados de emergência desta pessoa não estão disponíveis agora.',
  ERR_INVALID_INPUT: 'Confira os dados informados.',
  ERR_GROUP_INVITE_NOT_FOUND: 'Convite não encontrado. O link pode ter sido trocado pelo dono do grupo.',
  ERR_GROUP_NOT_FOUND: 'Grupo não encontrado.',
  ERR_GROUP_FULL: 'Este grupo já está cheio (200 pessoas).',
  ERR_NOT_GROUP_OWNER: 'Só o dono do grupo pode fazer isso.',
  ERR_INVALID_USER: 'Não dá para fazer isso com essa pessoa.',
  ERR_INVALID_ROLE: 'Papel inválido.',
  ERR_INVALID_NAME: 'Dê um nome ao grupo (até 60 caracteres).',
  ERR_NOT_GROUP_ADMIN: 'Só o dono ou um admin do grupo pode fazer isso.',
  ERR_INVALID_ITEM: 'Cada item pode ter até 60 letras.',
  ERR_TOO_MANY_ITEMS: 'São itens demais para uma lista só.',
  ERR_INVALID_LIST_NAME: 'Dê um nome à lista (até 40 letras).',
  ERR_TOO_MANY_LISTS: 'Você já tem 20 listas. Apague uma para criar outra.',
  ERR_LIST_NOT_FOUND: 'Esta lista não existe mais.',
  ERR_TOO_MANY: 'Pessoas demais de uma vez.',
  ERR_TOO_MANY_REQUESTS: 'Muitas tentativas. Espere um pouco.',
};

/** Erros de conta (login, senha, e-mail) em português. */
export function erroDeConta(e: { message: string; code?: string }): string {
  const t = `${e.code ?? ''} ${e.message}`;
  if (/invalid.login|invalid_credentials/i.test(t)) return 'E-mail ou senha incorretos.';
  if (/not.confirmed/i.test(t)) return 'Confirme seu e-mail pelo link que enviamos e tente de novo.';
  if (/already.registered|already_exists/i.test(t)) return 'Já existe conta com esse e-mail. Toque em Entrar.';
  if (/same_password|different from the old/i.test(t)) return 'Essa já é a sua senha atual. Escolha outra.';
  if (/weak_password/i.test(t)) return 'Senha fraca. Use uma mais longa ou misture letras e números.';
  if (/rate.limit|security purposes/i.test(t)) return 'Muitos e-mails enviados. Espere um pouco e tente de novo.';
  if (/session.missing|session_not_found/i.test(t)) return 'O link venceu. Peça outro em "Esqueci minha senha".';
  if (/network|fetch/i.test(t)) return 'Sem conexão. Tente de novo.';
  return e.message;
}

export function mensagemDeErro(e: unknown): string {
  const texto = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  const cod = texto.match(/ERR_[A-Z_]+/)?.[0];
  if (cod && ERROS[cod]) return ERROS[cod];
  if (/network|fetch/i.test(texto)) return 'Sem conexão. Tente de novo.';
  relatar(texto);   // não previsto: precisa chegar até nós
  return cod ? `Não deu certo (${cod}).` : 'Não deu certo. Tente de novo.';
}
