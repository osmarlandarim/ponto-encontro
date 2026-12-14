// Status de prontidão: texto, ícone e cores (design system, SeloStatus).
import { Check, CircleDashed, CirclePause, CircleQuestionMark, CircleX, Clock, MapPinCheck, Navigation, type LucideIcon } from 'lucide-react-native';
import type { Cores } from './tema';

export type Prontidao =
  | 'pending' | 'preparing' | 'on_the_way' | 'arrived' | 'finished' | 'cannot_go' | 'no_response';

/** O que a pessoa pode marcar: um status ou "Parei no caminho" (021), que no banco é uma marca à parte. */
export type Marcacao = Prontidao | 'stopped';

/** O que a tela mostra: "Sem confirmação" é calculado (fimRegras.ts). */
export type Situacao = Marcacao | 'unconfirmed';

/** Os 4 status que a pessoa escolhe (R-ST2). "Finalizei" entra à parte (R-ST3). */
export const ESCOLHIVEIS = ['preparing', 'on_the_way', 'arrived', 'cannot_go'] as const;
export type Escolhivel = (typeof ESCOLHIVEIS)[number];

interface InfoStatus {
  texto: string;
  Icone: LucideIcon;
  cor: (c: Cores) => string;
  fundo: (c: Cores) => string | undefined;
  tracejado?: boolean;
}

export const STATUS: Record<Situacao, InfoStatus> = {
  preparing: { texto: 'Me preparando', Icone: Clock, cor: (c) => c.statusPreparando, fundo: (c) => c.statusPreparandoFundo },
  on_the_way: { texto: 'A caminho', Icone: Navigation, cor: (c) => c.statusCaminho, fundo: (c) => c.statusCaminhoFundo },
  arrived: { texto: 'No ponto', Icone: MapPinCheck, cor: (c) => c.statusChegou, fundo: (c) => c.statusChegouFundo },
  finished: { texto: 'Finalizei', Icone: Check, cor: (c) => c.texto, fundo: (c) => c.superficieFunda },
  stopped: { texto: 'Parou no caminho', Icone: CirclePause, cor: (c) => c.statusNaovou, fundo: (c) => c.statusNaovouFundo },
  unconfirmed: { texto: 'Sem confirmação', Icone: CircleQuestionMark, cor: (c) => c.statusPreparando, fundo: (c) => c.statusPreparandoFundo },
  cannot_go: { texto: 'Não vou', Icone: CircleX, cor: (c) => c.statusNaovou, fundo: (c) => c.statusNaovouFundo },
  pending: { texto: 'Aguardando', Icone: CircleDashed, cor: (c) => c.statusPendente, fundo: () => undefined, tracejado: true },
  no_response: { texto: 'Sem resposta', Icone: CircleDashed, cor: (c) => c.statusPendente, fundo: () => undefined, tracejado: true },
};

/** Ordem da lista no painel: quem pode precisar de ajuda, depois quem já chegou. */
export const ORDEM: Situacao[] = ['unconfirmed', 'stopped', 'arrived', 'finished', 'on_the_way', 'preparing', 'pending', 'no_response', 'cannot_go'];

export type Rsvp = 'invited' | 'confirmed' | 'maybe' | 'declined';
export const RSVP_TEXTO: Record<Rsvp, string> = {
  invited: 'Convite', confirmed: 'Confirmado', maybe: 'Talvez', declined: 'Recusado',
};
