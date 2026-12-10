// T10 (primeira versão): nome, notificações, sair e excluir conta.
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Bell, LogOut } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { mensagemDeErro } from '../../formato';
import { desregistrarToken, registrarToken } from '../../notificacoes';
import { Aviso, Avatar, Botao, Campo, Secao, Tela, Texto } from '../../componentes/ui';
import { esp } from '../../tema';

export default function Perfil() {
  const sessao = useSessao();
  const id = sessao?.user.id ?? '';
  const [nome, setNome] = useState('');
  const [nomeSalvo, setNomeSalvo] = useState('');
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [push, setPush] = useState<'ok' | 'negado' | 'erro' | '...'>('...');

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('display_name').eq('id', id).single();
    if (data) { setNome(data.display_name); setNomeSalvo(data.display_name); }
    const { status } = await Notifications.getPermissionsAsync();
    setPush(status === 'granted' ? 'ok' : 'negado');
  }, [id]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  async function salvarNome() {
    const { error } = await supabase.from('profiles').update({ display_name: nome.trim() }).eq('id', id);
    if (error) setMsg({ texto: mensagemDeErro(error), erro: true });
    else { setNomeSalvo(nome.trim()); setMsg({ texto: 'Nome salvo.' }); }
  }

  async function ativarPush() {
    try {
      await registrarToken();
      setPush('ok');
    } catch (e) {
      setPush('erro');
      setMsg({ texto: e instanceof Error ? e.message : String(e), erro: true });
    }
  }

  async function sair() {
    await desregistrarToken().catch(() => undefined);
    await supabase.auth.signOut();
  }

  function excluirConta() {
    Alert.alert(
      'Excluir sua conta?',
      'Seu perfil, amizades e grupos que só você administra serão apagados. Isso não pode ser desfeito.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir', style: 'destructive', onPress: async () => {
            await desregistrarToken().catch(() => undefined);
            const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
            if (error) setMsg({ texto: 'Não deu para excluir agora. Tente de novo.', erro: true });
            else await supabase.auth.signOut();
          },
        },
      ],
    );
  }

  return (
    <Tela titulo="Perfil">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        <Avatar nome={nomeSalvo || '?'} />
        <View style={{ flex: 1 }}>
          <Texto estilo="subtitulo">{nomeSalvo}</Texto>
          <Texto estilo="legenda" suave>{sessao?.user.email}</Texto>
        </View>
      </View>

      <Campo rotulo="Seu nome" value={nome} onChangeText={setNome} maxLength={60} />
      <Botao titulo="Salvar nome" tipo="secundario" disabled={!nome.trim() || nome.trim() === nomeSalvo} onPress={salvarNome} />

      <Secao>Notificações</Secao>
      <Texto suave>
        {push === 'ok' ? 'Ativadas. Você recebe a pergunta "Como você está?" antes de cada encontro.'
          : push === 'negado' ? 'Desativadas. Sem elas você não recebe o alerta antes do encontro.'
          : push === 'erro' ? 'Não deu para ativar neste aparelho.' : ' '}
      </Texto>
      {push !== 'ok' ? <Botao titulo="Ativar notificações" Icone={Bell} onPress={ativarPush} /> : null}

      {msg ? <Aviso texto={msg.texto} erro={msg.erro} /> : null}

      <Secao>Conta</Secao>
      <Botao titulo="Sair" Icone={LogOut} tipo="secundario" onPress={sair} />
      <Botao titulo="Excluir conta" tipo="perigo" onPress={excluirConta} />
    </Tela>
  );
}
