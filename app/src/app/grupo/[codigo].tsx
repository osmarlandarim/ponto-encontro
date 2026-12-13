// T14 · Link do grupo recebido (ponto://grupo/<codigo>).
// Fica fora do login, como o convite de evento: quem não entrou vê o grupo
// e entra na conta; o código fica guardado e a tela volta depois (_layout.tsx).
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { guardarConvitePendente } from '../../convite';
import { mensagemDeErro } from '../../formato';
import { urlDaFoto } from '../../fotos';
import { Aviso, Avatar, Botao, Cartao, Tela, Texto, Vazio } from '../../componentes/ui';
import { esp, tamanho, useCores } from '../../tema';

interface ConviteGrupo {
  group_name: string;
  owner_name: string;
  owner_avatar_url: string | null;
  member_count: number;
  is_member: boolean;
  group_photo_path: string | null;
}

export default function GrupoRecebido() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const c = useCores();
  const sessao = useSessao();
  const logado = !!sessao;
  const [grupo, setGrupo] = useState<ConviteGrupo | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  // Recarrega ao entrar na conta: is_member depende de quem pergunta
  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_group_invite', { p_code: codigo }).then(({ data: linhas, error }) => {
      if (!vivo) return;
      if (error) {
        setGrupo(null);
        setErro(mensagemDeErro(error));
        return;
      }
      setGrupo(((linhas ?? []) as ConviteGrupo[])[0] ?? null);
    });
    return () => { vivo = false; };
  }, [codigo, logado]);

  async function participar() {
    setEnviando(true);
    setErro('');
    const { error } = await supabase.rpc('join_group', { p_code: codigo });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    router.replace('/pessoas');
  }

  function entrarNaConta() {
    guardarConvitePendente({ tipo: 'grupo', codigo });
    router.replace('/entrar');
  }

  if (grupo === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Convite de grupo' }} />
      {grupo === null ? <Vazio texto={erro || 'Convite não encontrado. O link pode ter sido trocado pelo dono do grupo.'} /> : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
            <Avatar nome={grupo.owner_name} url={grupo.owner_avatar_url} />
            <Texto suave style={{ flex: 1 }}>{grupo.owner_name} chamou você para o grupo</Texto>
          </View>

          <Cartao>
            <View style={{ gap: esp[2] }}>
              {grupo.group_photo_path ? <Avatar nome={grupo.group_name} url={urlDaFoto(grupo.group_photo_path)} lado={tamanho.foto} /> : null}
              <Texto estilo="titulo">{grupo.group_name}</Texto>
              <Texto suave>{grupo.member_count === 1 ? '1 pessoa' : `${grupo.member_count} pessoas`}</Texto>
            </View>
          </Cartao>

          {erro ? <Aviso texto={erro} erro /> : null}

          {grupo.is_member ? (
            <View style={{ gap: esp[3] }}>
              <Aviso texto="Você já está neste grupo." />
              <Botao titulo="Ver meus grupos" largo tipo="secundario" onPress={() => router.replace('/pessoas')} />
            </View>
          ) : !logado ? (
            <View style={{ gap: esp[3] }}>
              <Texto suave>Entre ou crie sua conta para participar. Depois você volta para este convite.</Texto>
              <Botao titulo="Entrar para participar" largo onPress={entrarNaConta} />
            </View>
          ) : (
            <View style={{ gap: esp[3] }}>
              <Texto suave>No grupo, qualquer membro pode chamar todos de uma vez ao criar um evento.</Texto>
              <Botao titulo="Entrar no grupo" largo carregando={enviando} disabled={enviando} onPress={participar} />
            </View>
          )}
        </>
      )}
    </Tela>
  );
}
