// Link de convite (SPEC 11). Enquanto não há domínio próprio, o link aponta
// para a Edge Function "convite", que no Android abre o app em
// ponto://convite/<codigo>. Com o domínio, basta definir EXPO_PUBLIC_CONVITE_URL.
import { Share } from 'react-native';
import { SUPABASE_URL } from './config';
import { data, hora } from './formato';

const BASE = process.env.EXPO_PUBLIC_CONVITE_URL || `${SUPABASE_URL}/functions/v1/convite`;

export function linkDoConvite(codigo: string): string {
  return `${BASE}/e/${codigo}`;
}

/** Abre o compartilhar do sistema (WhatsApp aparece entre as opções). */
export async function compartilharConvite(e: { title: string; starts_at: string; location_name: string | null; invite_code: string }) {
  const onde = e.location_name ? `\n📍 ${e.location_name}` : '';
  await Share.share({
    message: `${e.title} · ${data(e.starts_at)} às ${hora(e.starts_at)}${onde}\nConfirme sua presença no Ponto: ${linkDoConvite(e.invite_code)}`,
  });
}

// Convite aberto sem login: guardado para voltar a ele depois de entrar.
let pendente: string | null = null;
export function guardarConvitePendente(codigo: string | null) { pendente = codigo; }
export function pegarConvitePendente(): string | null {
  const c = pendente;
  pendente = null;
  return c;
}
