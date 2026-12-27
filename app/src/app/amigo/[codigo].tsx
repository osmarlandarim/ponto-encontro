// T14 · Link de amizade recebido (ponto://amigo/<codigo>).
// Quem abre vira amigo na hora, sem pedido: quem compartilhou já concordou
// (SPEC 4.4). Fica fora do login, como os outros convites.
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { guardarConvitePendente } from '../../convite';
import { mensagemDeErro } from '../../formato';
import { Aviso, Avatar, Botao, Tela, Texto, Vazio } from '../../componentes/ui';
import { esp, useCores } from '../../tema';

interface ConviteAmizade { display_name: string; avatar_url: string | null; is_me: boolean; is_friend: boolean }

export default function AmigoRecebido() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const c = useCores();
  const sessao = useSessao();
  const logado = !!sessao;
  const [pessoa, setPessoa] = useState<ConviteAmizade | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState(false);

  // Recarrega ao entrar na conta: is_me e is_friend dependem de quem pergunta
  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_friend_invite', { p_code: codigo }).then(({ data: linhas, error }) => {
      if (!vivo) return;
      if (error) {
        setPessoa(null);
        setErro(mensagemDeErro(error));
        return;
      }
      setPessoa(((linhas ?? []) as ConviteAmizade[])[0] ?? null);
    });
    return () => { vivo = false; };
  }, [codigo, logado]);

  async function adicionar() {
    setEnviando(true);
    setErro('');
    const { error } = await supabase.rpc('add_friend_by_code', { p_code: codigo });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    setPronto(true);
  }

  function entrarNaConta() {
    guardarConvitePendente({ tipo: 'amigo', codigo });
    router.replace('/entrar');
  }

  if (pessoa === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }

  const primeiro = pessoa?.display_name.split(' ')[0] ?? '';

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Amizade' }} />
      {pessoa === null ? <Vazio texto={erro || 'Link de amizade não encontrado. Ele pode ter sido trocado.'} /> : (
        <>
          <View style={{ alignItems: 'center', gap: esp[3], paddingVertical: esp[4] }}>
            <Avatar nome={pessoa.display_name} url={pessoa.avatar_url} />
            <Texto estilo="titulo" style={{ textAlign: 'center' }}>{pessoa.display_name}</Texto>
            <Texto suave style={{ textAlign: 'center' }}>
              {pessoa.is_me ? 'Este é o seu link de amizade. Mande para quem você quer adicionar.'
                : pronto || pessoa.is_friend ? `Você e ${primeiro} são amigos no GIRO LR.`
                : `${primeiro} quer ser seu amigo no GIRO LR. Amigos se convidam para eventos e grupos.`}
            </Texto>
          </View>

          {erro ? <Aviso texto={erro} erro /> : null}

          {pessoa.is_me ? null : pronto || pessoa.is_friend ? (
            <Botao titulo="Ver meus amigos" largo tipo="secundario" onPress={() => router.replace('/pessoas')} />
          ) : !logado ? (
            <View style={{ gap: esp[3] }}>
              <Texto suave>Entre ou crie sua conta para adicionar. Depois você volta para este link.</Texto>
              <Botao titulo="Entrar para adicionar" largo onPress={entrarNaConta} />
            </View>
          ) : (
            <Botao titulo={`Adicionar ${primeiro}`} largo carregando={enviando} disabled={enviando} onPress={adicionar} />
          )}
        </>
      )}
    </Tela>
  );
}
