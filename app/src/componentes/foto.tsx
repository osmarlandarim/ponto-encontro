// Foto que a pessoa pode trocar: a dela, no Perfil, e a do grupo (dono e admin).
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Camera } from 'lucide-react-native';
import { apagarFoto, enviarFoto, escolherFoto, SEM_CAMERA, type Origem } from '../fotos';
import { mensagemDeErro } from '../formato';
import { Avatar, Opcoes } from './ui';
import { tamanho, useCores } from '../tema';

export function FotoEditavel({ nome, url, caminho, pasta, rotulo, salvar, onMsg }: {
  nome: string;
  url?: string | null;
  /** Onde a foto atual está no bucket, para apagar depois de trocar. */
  caminho: string | null;
  pasta: `pessoas/${string}` | `grupos/${string}`;
  rotulo: string;
  /** Grava o caminho novo (ou null, para remover) no perfil ou no grupo. */
  salvar: (caminho: string | null) => Promise<{ error: unknown }>;
  onMsg: (m: { texto: string; erro?: boolean } | null) => void;
}) {
  const c = useCores();
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function trocar(origem: Origem | null) {
    onMsg(null);
    let novo: string | null = null;
    try {
      const uri = origem ? await escolherFoto(origem) : null;
      if (origem && !uri) return;   // desistiu
      setOcupado(true);
      novo = uri ? await enviarFoto(pasta, uri) : null;
      const { error } = await salvar(novo);
      if (error) throw error;
      await apagarFoto(caminho);
      onMsg({ texto: novo ? 'Foto salva.' : 'Foto removida.' });
    } catch (e) {
      await apagarFoto(novo);   // subiu, mas não ficou valendo
      onMsg({ texto: e instanceof Error && e.message === SEM_CAMERA ? SEM_CAMERA : mensagemDeErro(e), erro: true });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Pressable onPress={() => setAberta(true)} disabled={ocupado} accessibilityRole="button" accessibilityLabel={rotulo}
        accessibilityState={{ busy: ocupado }} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        <Avatar nome={nome} url={url} lado={tamanho.foto} />
        <View style={{
          position: 'absolute', right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14, backgroundColor: c.destaque,
          borderWidth: 2, borderColor: c.fundo, alignItems: 'center', justifyContent: 'center',
        }}>
          {ocupado ? <ActivityIndicator size={14} color={c.sobreDestaque} /> : <Camera size={14} color={c.sobreDestaque} />}
        </View>
      </Pressable>
      <Opcoes visivel={aberta} titulo={rotulo} onFechar={() => setAberta(false)} opcoes={[
        { texto: 'Escolher da galeria', onPress: () => trocar('galeria') },
        { texto: 'Tirar foto', onPress: () => trocar('camera') },
        ...(url ? [{ texto: 'Remover foto', perigo: true, onPress: () => trocar(null) }] : []),
      ]} />
    </>
  );
}
