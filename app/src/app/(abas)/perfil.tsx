// T10 (primeira versão): nome, notificações, sair e excluir conta.
import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Backpack, Bell, Check, HeartPulse, KeyRound, LogOut } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { mensagemDeErro } from '../../formato';
import { desregistrarToken, registrarToken } from '../../notificacoes';
import { Aviso, Botao, Campo, Chave, Secao, Tela, Texto } from '../../componentes/ui';
import { FotoEditavel } from '../../componentes/foto';
import { caminhoDaUrl, urlDaFoto } from '../../fotos';
import {
  coresDestaque, esp, raio, trocarCorDestaque, useCorDestaque, useCores, useEscuro, type CorDestaque,
} from '../../tema';
import { textoVersao, verificarAtualizacoes } from '../../atualizacao';
import { conectarGoogle, googleDisponivel, sairDoGoogle } from '../../google';
import { chegadaAutoLigada, desligarChegadaAuto, ligarChegadaAuto, sincronizarCercas, temPermissaoSegundoPlano } from '../../chegadaAutomatica';

// Bolinhas com as cores de destaque; a escolhida tem um check. Troca na hora, sem "Salvar".
function EscolhaCor() {
  const c = useCores();
  const escuro = useEscuro();
  const atual = useCorDestaque();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {(Object.keys(coresDestaque) as CorDestaque[]).map((k) => {
        const p = coresDestaque[k][escuro ? 'escuro' : 'claro'];
        const sel = k === atual;
        return (
          <Pressable key={k} onPress={() => trocarCorDestaque(k)}
            accessibilityRole="radio" accessibilityState={{ checked: sel }} accessibilityLabel={coresDestaque[k].nome}
            style={({ pressed }) => ({ alignItems: 'center', gap: esp[1], minWidth: 56, opacity: pressed ? 0.7 : 1 })}>
            <View style={{
              width: 48, height: 48, borderRadius: raio.pilula, alignItems: 'center', justifyContent: 'center',
              borderWidth: 3, borderColor: sel ? c.texto : 'transparent',
            }}>
              <View style={{
                width: 38, height: 38, borderRadius: raio.pilula, backgroundColor: p.destaque,
                alignItems: 'center', justifyContent: 'center',
              }}>
                {sel ? <Check size={22} color={p.sobreDestaque} strokeWidth={3} /> : null}
              </View>
            </View>
            <Texto estilo="legenda" cor={sel ? c.texto : c.textoSuave}>{coresDestaque[k].nome}</Texto>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function Perfil() {
  const sessao = useSessao();
  const id = sessao?.user.id ?? '';
  const c = useCores();
  const [nome, setNome] = useState('');
  const [nomeSalvo, setNomeSalvo] = useState('');
  const [foto, setFoto] = useState<string | null>(null);
  const [msgFoto, setMsgFoto] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [push, setPush] = useState<'ok' | 'negado' | 'erro' | '...'>('...');
  const [avisosGrupo, setAvisosGrupo] = useState(true);
  // Respostas aos meus eventos (026); null até ler, e some se o banco ainda não tiver a coluna
  const [avisosRespostas, setAvisosRespostas] = useState<boolean | null>(null);
  const [auto, setAuto] = useState<'off' | 'ok' | 'parcial'>('off');
  const [total, setTotal] = useState<{ amigos: number; grupos: number } | null>(null);
  const [conectando, setConectando] = useState(false);
  const provedores = (sessao?.user.identities ?? []).map((i) => i.provider);
  // Senha criada depois de entrar com o Google não vira identidade 'email'
  const temSenha = provedores.includes('email') || sessao?.user.user_metadata?.tem_senha === true;
  const temGoogle = provedores.includes('google');

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('display_name, avatar_url, notify_group_updates').eq('id', id).single();
    if (data) {
      setNome(data.display_name);
      setNomeSalvo(data.display_name);
      setFoto(data.avatar_url);
      setAvisosGrupo(data.notify_group_updates);
    }
    // Separado: se a coluna não existir, o resto do perfil carrega igual
    supabase.from('profiles').select('notify_rsvp_updates').eq('id', id).single()
      .then(({ data: r, error }) => { if (!error && r) setAvisosRespostas(r.notify_rsvp_updates); });
    Promise.all([
      supabase.rpc('list_friends'),
      supabase.from('group_members').select('group_id', { count: 'exact', head: true }).eq('user_id', id).eq('status', 'active'),
    ]).then(([a, g]) => {
      if (a.error || g.error) return;   // sem rede: mantém o que já estava
      setTotal({ amigos: ((a.data ?? []) as { state: string }[]).filter((x) => x.state === 'friend').length, grupos: g.count ?? 0 });
    });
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

  async function salvarFoto(caminho: string | null) {
    const url = urlDaFoto(caminho);
    const { error } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', id);
    if (!error) setFoto(url);
    return { error };
  }

  async function trocarAvisosGrupo(v: boolean) {
    setAvisosGrupo(v);   // otimista
    const { error } = await supabase.from('profiles').update({ notify_group_updates: v }).eq('id', id);
    if (error) {
      setAvisosGrupo(!v);
      setMsg({ texto: mensagemDeErro(error), erro: true });
    }
  }

  async function trocarAvisosRespostas(v: boolean) {
    setAvisosRespostas(v);   // otimista
    const { error } = await supabase.from('profiles').update({ notify_rsvp_updates: v }).eq('id', id);
    if (error) {
      setAvisosRespostas(!v);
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

  async function ligarGoogle() {
    setMsg(null);
    setConectando(true);
    const r = await conectarGoogle();
    setConectando(false);
    if (r.ok) { setMsg({ texto: 'Google conectado. Agora você pode entrar com ele também.' }); carregar(); }
    else if (r.erro) setMsg({ texto: r.erro, erro: true });
  }

  async function sair() {
    await desregistrarToken().catch(() => undefined);
    await sairDoGoogle();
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
            else { await sairDoGoogle(); await supabase.auth.signOut(); }
          },
        },
      ],
    );
  }

  return (
    <Tela titulo="Perfil">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        <FotoEditavel nome={nomeSalvo || '?'} url={foto} caminho={caminhoDaUrl(foto)} pasta={`pessoas/${id}`} rotulo="Sua foto"
          salvar={salvarFoto} onMsg={setMsgFoto} />
        <View style={{ flex: 1 }}>
          <Texto estilo="subtitulo">{nomeSalvo}</Texto>
          <Texto estilo="legenda" suave>{sessao?.user.email}</Texto>
          {total ? (
            <View style={{ flexDirection: 'row', gap: esp[4] }}>
              {([['amigos', total.amigos, 'amigo', 'amigos'], ['grupos', total.grupos, 'grupo', 'grupos']] as const).map(([aba, n, um, varios]) => (
                <Pressable key={aba} onPress={() => router.navigate({ pathname: '/pessoas', params: { aba } })}
                  accessibilityRole="link" hitSlop={4}
                  style={({ pressed }) => ({ minHeight: 40, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <Texto estilo="rotulo" cor={c.destaque}>{`${n} ${n === 1 ? um : varios}`}</Texto>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      {msgFoto ? <Aviso texto={msgFoto.texto} erro={msgFoto.erro} /> : null}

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
      {avisosRespostas !== null ? (
        <Chave
          rotulo="Respostas aos meus eventos"
          descricao="Saber quando alguém responde Vou, Talvez ou Não vou nos eventos que você organiza ou, como dono ou admin, nos do seu grupo. Respostas seguidas chegam juntas."
          valor={avisosRespostas}
          onTrocar={trocarAvisosRespostas}
        />
      ) : null}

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

      <Secao>O que levar</Secao>
      <Texto suave>Listas para usar nos encontros e não esquecer nada.</Texto>
      <Botao titulo="Minhas listas" Icone={Backpack} tipo="secundario" onPress={() => router.push('/listas')} />

      <Secao>Emergência</Secao>
      <Texto suave>Contatos e dados de saúde que quem está com você no encontro pode ver se algo acontecer.</Texto>
      <Botao titulo="Dados de emergência" Icone={HeartPulse} tipo="secundario" onPress={() => router.push('/emergencia')} />

      <Secao>Tema</Secao>
      <Texto suave>A cor dos botões, das abas e dos destaques. Vale só neste celular.</Texto>
      <EscolhaCor />

      <Secao>Conta</Secao>
      {temGoogle ? <Texto suave>Conta Google conectada.</Texto> : googleDisponivel ? (
        <Botao titulo="Conectar Google" tipo="secundario" carregando={conectando} onPress={ligarGoogle} />
      ) : null}
      {/* Quem entrou só com o Google não tem senha: pode criar uma */}
      <Botao titulo={temSenha ? 'Trocar senha' : 'Criar senha'} Icone={KeyRound} tipo="secundario"
        onPress={() => router.push(temSenha ? '/nova-senha' : { pathname: '/nova-senha', params: { criar: '1' } })} />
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
