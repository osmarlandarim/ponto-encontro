// Votações do evento (migration 013): tipos e textos compartilhados.

export type TipoVotacao = 'route' | 'meeting_point' | 'stop' | 'other';

export interface OpcaoVotacao {
  id: string; label: string; url: string | null; distance_km: number | null; elevation_m: number | null; position: number;
}
export interface Sugestao { id: string; text: string; created_by: string | null }
export interface Voto { user_id: string; option_id: string | null; suggestion_id: string | null }

export interface Votacao {
  id: string;
  kind: TipoVotacao;
  title: string;
  allow_other: boolean;
  closes_at: string;
  status: 'open' | 'closed';
  winner_option_id: string | null;
  decided_by: string | null;
  poll_options: OpcaoVotacao[];
  poll_suggestions: Sugestao[];
  poll_votes: Voto[];
}

export const TIPOS: { valor: TipoVotacao; texto: string; titulo: string }[] = [
  { valor: 'route', texto: 'Rota', titulo: 'Rota' },
  { valor: 'meeting_point', texto: 'Ponto de encontro', titulo: 'Ponto de encontro' },
  { valor: 'stop', texto: 'Parada', titulo: 'Parada do café' },
  { valor: 'other', texto: 'Outra decisão', titulo: '' },
];

/** "62 km · 900 m de subida" */
export function infoOpcao(o: Pick<OpcaoVotacao, 'distance_km' | 'elevation_m'>): string {
  const partes: string[] = [];
  if (o.distance_km != null) partes.push(`${String(o.distance_km).replace('.', ',')} km`);
  if (o.elevation_m != null) partes.push(`${o.elevation_m} m de subida`);
  return partes.join(' · ');
}

/** Prazos oferecidos ao criar: horas antes do início (4 h é o mais tarde possível). */
export const PRAZOS_HORAS = [4, 8, 12, 24, 48] as const;

export function textoPrazo(h: number): string {
  return h < 24 ? `${h} h antes` : h === 24 ? '1 dia antes' : `${h / 24} dias antes`;
}
