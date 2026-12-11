// Dados de emergência (migration 012): tipos e textos compartilhados.

export interface Contato { name: string; phone: string; relation?: string }

export type Compartilhar = 'confirmed' | 'organizer' | 'nobody';

export interface DadosEmergencia {
  user_id: string;
  contacts: Contato[];
  blood_type: string | null;
  allergies: string | null;
  medications: string | null;
  health_plan: string | null;
  notes: string | null;
  share_with: Compartilhar;
}

export const TIPOS_SANGUINEOS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const COMPARTILHAR: { valor: Compartilhar; texto: string; descricao: string }[] = [
  { valor: 'confirmed', texto: 'Quem confirmou no mesmo evento', descricao: 'Quem está com você no encontro consegue ajudar, mesmo que o organizador não esteja junto.' },
  { valor: 'organizer', texto: 'Só o organizador do evento', descricao: 'Só quem criou o evento pode abrir.' },
  { valor: 'nobody', texto: 'Ninguém', descricao: 'Os dados ficam guardados só para você.' },
];

/** Telefone para o discador: mantém só dígitos e o + inicial. */
export function telefoneParaLigar(tel: string): string {
  return tel.trim().replace(/(?!^\+)\D/g, '');
}
