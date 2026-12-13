// Foto do perfil e do grupo (migration 019): escolhe, corta em quadrado,
// reduz para 512 x 512 e envia para o bucket "fotos".
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from './supabase';

const LADO = 512;
const fotos = () => supabase.storage.from('fotos');

export type Origem = 'galeria' | 'camera';
export const SEM_CAMERA = 'Sem permissão para usar a câmera. Libere nas configurações do celular ou escolha da galeria.';

/** Endereço público de um caminho do bucket. */
export const urlDaFoto = (caminho?: string | null) => (caminho ? fotos().getPublicUrl(caminho).data.publicUrl : null);

/** O caminho no bucket de uma foto nossa; null se for de fora (conta Google). */
export function caminhoDaUrl(url?: string | null): string | null {
  const base = fotos().getPublicUrl('').data.publicUrl.replace(/\/?$/, '/');
  return url?.startsWith(base) ? decodeURIComponent(url.slice(base.length)) : null;
}

/** Abre a galeria ou a câmera. Null se a pessoa desistir. */
export async function escolherFoto(origem: Origem): Promise<string | null> {
  if (origem === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error(SEM_CAMERA);
  const opcoes: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const r = origem === 'camera'
    ? await ImagePicker.launchCameraAsync({ ...opcoes, cameraType: ImagePicker.CameraType.front })
    : await ImagePicker.launchImageLibraryAsync(opcoes);   // o seletor do Android não pede permissão
  const foto = r.canceled ? null : r.assets[0];
  if (!foto) return null;

  // O corte já vem quadrado; se algum aparelho pular essa tela, corta no meio
  const lado = Math.min(foto.width, foto.height);
  const img = ImageManipulator.manipulate(foto.uri);
  if (foto.width !== foto.height) {
    img.crop({ originX: Math.floor((foto.width - lado) / 2), originY: Math.floor((foto.height - lado) / 2), width: lado, height: lado });
  }
  if (lado > LADO) img.resize({ width: LADO, height: LADO });
  return (await (await img.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri;
}

/** Envia e devolve o caminho. Nome sorteado: a foto nova aparece na hora, sem cache da antiga. */
export async function enviarFoto(pasta: `pessoas/${string}` | `grupos/${string}`, uri: string): Promise<string> {
  const bytes = await (await fetch(uri)).arrayBuffer();
  const nome = Date.now().toString(36) + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  const caminho = `${pasta}/${nome}.jpg`;
  const { error } = await fotos().upload(caminho, bytes, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return caminho;
}

/** Apaga o arquivo. Se falhar, só sobra um arquivo que ninguém mais mostra. */
export async function apagarFoto(caminho: string | null): Promise<void> {
  if (caminho) await fotos().remove([caminho]).catch(() => undefined);
}
