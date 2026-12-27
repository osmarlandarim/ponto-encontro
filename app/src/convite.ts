// Links de convite (SPEC 11). Enquanto não há domínio próprio, o link aponta
// para a Edge Function "convite", que no Android abre o app em
// ponto://convite/<codigo> (evento), ponto://grupo/<codigo> (grupo) ou
// ponto://amigo/<codigo> (amizade).
// Com o domínio, basta definir EXPO_PUBLIC_CONVITE_URL.
import { Share } from 'react-native';
import { SUPABASE_URL } from './config';
import { data, hora } from './formato';

const BASE = process.env.EXPO_PUBLIC_CONVITE_URL || `${SUPABASE_URL}/functions/v1/convite`;

export function linkDoConvite(codigo: string): string {
  return `${BASE}/e/${codigo}`;
}

export function linkDoGrupo(codigo: string): string {
  return `${BASE}/g/${codigo}`;
}

export function linkDeAmizade(codigo: string): string {
  return `${BASE}/a/${codigo}`;
}

/** Abre o compartilhar do sistema (WhatsApp aparece entre as opções). */
export async function compartilharConvite(e: { title: string; starts_at: string; location_name: string | null; invite_code: string }) {
  const onde = e.location_name ? `\n📍 Encontro: ${e.location_name}` : '';
  await Share.share({
    message: `${e.title} · ${data(e.starts_at)} às ${hora(e.starts_at)}${onde}\nConfirme sua presença no GIRO LR: ${linkDoConvite(e.invite_code)}`,
  });
}

export async function compartilharGrupo(nome: string, codigo: string) {
  await Share.share({ message: `Entre no grupo "${nome}" no GIRO LR: ${linkDoGrupo(codigo)}` });
}

export async function compartilharMeuLink(codigo: string) {
  await Share.share({ message: `Me adicione no GIRO LR para combinarmos os encontros: ${linkDeAmizade(codigo)}` });
}

// Link aberto sem login: guardado para voltar a ele depois de entrar.
export type LinkPendente = { tipo: 'convite' | 'grupo' | 'amigo'; codigo: string };
let pendente: LinkPendente | null = null;
export function guardarConvitePendente(link: LinkPendente | null) { pendente = link; }
export function pegarConvitePendente(): LinkPendente | null {
  const c = pendente;
  pendente = null;
  return c;
}
