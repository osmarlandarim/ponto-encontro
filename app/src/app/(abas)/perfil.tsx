// T10 (primeira versão): nome, notificações, sair e excluir conta.
import { useCallback, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Bell, HeartPulse, LogOut } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { mensagemDeErro } from '../../formato';
import { desregistrarToken, registrarToken } from '../../notificacoes';
import { Aviso, Avatar, Botao, Campo, Chave, Secao, Tela, Texto } from '../../componentes/ui';
import { esp } from '../../tema';
import { textoVersao, verificarAtualizacoes } from '../../atualizacao';
import { chegadaAutoLigada, desligarChegadaAuto, ligarChegadaAuto, sincronizarCercas, temPermissaoSegundoPlano } from '../../chegadaAutomatica';

export default function Perfil() {
  const sessao = useSessao();
  const id = sessao?.user.id ?? '';
  const [nome, setNome] = useState('');
  const [nomeSalvo, setNomeSalvo] = useState('');
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [push, setPush] = useState<'ok' | 'negado' | 'erro' | '...'>('...');
  const [avisosGrupo, setAvisosGrupo] = useState(true);
  const [auto, setAuto] = useState<'off' | 'ok' | 'parcial'>('off');

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('display_name, notify_group_updates').eq('id', id).single();
    if (data) {
      setNome(data.display_name);
      setNomeSalvo(data.display_name);
      setAvisosGrupo(data.notify_group_updates);
    }
    const { status } = await Notifications.getPermissionsAsync();
    setPush(status === 'granted' ? 'ok' : 'negado');
    if (!(await chegadaAutoLigada())) setAuto('off');
    else setAuto((await temPermissaoSegundoPlano()) ? 'ok' : 'parcial');
  }, [id]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  async function salvarNome() {
    const { error } = await supabase.from('profiles').update({ display_name: nome.trim() }).eq('id', id);
    if (error) setMsg({ texto: mensagemDeErro(error), erro: true });
    else { setNomeSalvo(nome.trim()); setMsg({ texto: 'Nome salvo.' }); }
  }

  async function trocarAvisosGrupo(v: boolean) {
    setAvisosGrupo(v);   // otimista
    const { error } = await supabase.from('profiles').update({ notify_group_updates: v }).eq('id', id);
    if (error) {
      setAvisosGrupo(!v);
      setMsg({ texto: mensagemDeErro(error), erro: true });
    }
  }

  // Marcação automática (SPEC P19)
  async function trocarAuto(v: boolean) {
    if (!v) {
      setAuto('off');
      await desligarChegadaAuto();
      return;
    }
    const r = await ligarChegadaAuto();
    if (r === 'negado') {
      setMsg({ texto: 'Sem permissão de localização o app não consegue ver a chegada. Libere nas configurações do celular.', erro: true });
      return;
    }
    setAuto(r === 'ok' ? 'ok' : 'parcial');
    sincronizarCercas(id).catch(() => undefined);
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
      <Chave
        rotulo="Avisos do grupo"
        descricao="Saber quando alguém do encontro se prepara, sai, chega ou desiste. Dá para silenciar um evento só no painel dele."
        valor={avisosGrupo}
        onTrocar={trocarAvisosGrupo}
      />

      <Secao>Localização</Secao>
      <Chave
        rotulo="Marcação automática"
        descricao={'Marca "A caminho" se você esquecer, quando se afasta 500 m de onde marcou "Me preparando"; "No ponto" quando você chega a um encontro com pino no mapa; e "Finalizei" quando volta para o lugar de onde saiu. Sua localização fica só no celular: o servidor recebe só o status.'}
        valor={auto !== 'off'}
        onTrocar={trocarAuto}
      />
      {auto === 'parcial' ? (
        <>
          <Texto estilo="legenda" suave>
            {'Sem a permissão "Permitir o tempo todo", o app só confere quando você abre. Para funcionar com o app fechado, escolha essa opção em Localização, nas configurações do app.'}
          </Texto>
          <Botao titulo="Abrir configurações" tipo="secundario" compacto onPress={() => Linking.openSettings()} />
        </>
      ) : null}

      {msg ? <Aviso texto={msg.texto} erro={msg.erro} /> : null}

      <Secao>Emergência</Secao>
      <Texto suave>Contatos e dados de saúde que quem está com você no encontro pode ver se algo acontecer.</Texto>
      <Botao titulo="Dados de emergência" Icone={HeartPulse} tipo="secundario" onPress={() => router.push('/emergencia')} />

      <Secao>Conta</Secao>
      <Botao titulo="Sair" Icone={LogOut} tipo="secundario" onPress={sair} />
      <Botao titulo="Excluir conta" tipo="perigo" onPress={excluirConta} />

      <Texto estilo="legenda" suave>{textoVersao()}</Texto>
      <Botao titulo="Procurar atualização" tipo="discreto" compacto onPress={async () => {
        const r = await verificarAtualizacoes(true);
        if (r === 'nada') setMsg({ texto: 'Você já está com a versão mais nova.' });
        else if (r === 'erro') setMsg({ texto: 'Não deu para procurar agora. Confira a internet.', erro: true });
      }} />
    </Tela>
  );
}
