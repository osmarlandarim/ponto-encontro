// T13 · Detalhe do grupo: membros e papéis, convites, link, renomear, sair.
// Ações conforme o papel (SPEC R-22):
//   dono   tudo de admin + tornar/tirar admin, passar a posse, remover admin, apagar;
//   admin  convidar amigos, link do grupo, renomear, trocar a foto, remover membros comuns e convites;
//   membro só vê os membros e pode sair.
// Convidado (ainda não entrou) vê só o convite, com Entrar e Recusar.
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Link2, LogOut, Share2, Trash2, UserPlus } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { compartilharGrupo } from '../../convite';
import { mensagemDeErro } from '../../formato';
import { apagarFoto, urlDaFoto } from '../../fotos';
import { FotoEditavel } from '../../componentes/foto';
import {
  Aviso, Avatar, Botao, Campo, Chip, ItemLista, Lista, Opcoes, Secao, Tela, Texto, Vazio, type Opcao,
} from '../../componentes/ui';
import { esp, tamanho, useCores } from '../../tema';

type Papel = 'owner' | 'admin' | 'member';
interface Membro {
  user_id: string;
  role: Papel;
  status: 'invited' | 'active';
  profiles: { display_name: string; avatar_url: string | null } | null;
}
interface Grupo { id: string; name: string; photo_path: string | null; group_members: Membro[] }
interface Amigo { user_id: string; display_name: string; avatar_url: string | null; state: string }

const ORDEM: Record<Papel, number> = { owner: 0, admin: 1, member: 2 };
const NOME_PAPEL: Record<Papel, string> = { owner: 'Dono', admin: 'Admin', member: 'Membro' };

export default function DetalheGrupo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useCores();
  const eu = useMeuId();
  const [grupo, setGrupo] = useState<Grupo | null | undefined>(undefined);
  const [amigos, setAmigos] = useState<Amigo[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [nome, setNome] = useState('');
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set());
  const [folha, setFolha] = useState<{ titulo: string; descricao?: string; opcoes: Opcao[] } | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    const [g, a] = await Promise.all([
      supabase.from('groups')
        .select('id, name, photo_path, group_members(user_id, role, status, profiles!group_members_user_id_fkey(display_name, avatar_url))')
        .eq('id', id).maybeSingle(),
      supabase.rpc('list_friends'),
    ]);
    setCarregando(false);
    if (g.error) { setErro(mensagemDeErro(g.error)); setGrupo((x) => x ?? null); return; }
    const dados = g.data as unknown as Grupo | null;
    setGrupo(dados);
    if (dados) setNome(dados.name);
    setAmigos(((a.data ?? []) as Amigo[]).filter((x) => x.state === 'friend'));
  }, [id]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  async function rodar(fn: () => PromiseLike<{ error: unknown }>, ok?: string) {
    setAviso(''); setErro('');
    const { error } = await fn();
    if (error) { setErro(mensagemDeErro(error)); return false; }
    if (ok) setAviso(ok);
    carregar();
    return true;
  }

  if (grupo === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }
  if (grupo === null) {
    return (
      <Tela semTopo>
        <Stack.Screen options={{ title: 'Grupo' }} />
        <Vazio texto={erro || 'Grupo não encontrado. Ele pode ter sido apagado ou você saiu dele.'} />
      </Tela>
    );
  }

  const g = grupo;
  const eu_ = g.group_members.find((m) => m.user_id === eu);
  const meuPapel = eu_?.role ?? 'member';
  const souDono = meuPapel === 'owner';
  const gerencio = eu_?.status === 'active' && (souDono || meuPapel === 'admin');
  const nomeDe = (m: Membro) => m.profiles?.display_name ?? 'Alguém';
  const ativos = g.group_members.filter((m) => m.status === 'active')
    .sort((a, b) => ORDEM[a.role] - ORDEM[b.role] || nomeDe(a).localeCompare(nomeDe(b)));
  const convidados = g.group_members.filter((m) => m.status === 'invited');
  const noGrupo = new Set(g.group_members.map((m) => m.user_id));
  const amigosFora = amigos.filter((a) => !noGrupo.has(a.user_id));

  // ---------------------------------------------------------------- convidado
  if (eu_?.status === 'invited') {
    return (
      <Tela semTopo>
        <Stack.Screen options={{ title: g.name }} />
        <Texto estilo="titulo">{g.name}</Texto>
        <Texto suave>Você foi convidado para este grupo. No grupo, qualquer membro pode chamar todos de uma vez ao criar um evento.</Texto>
        {erro ? <Aviso texto={erro} erro /> : null}
        <Botao titulo="Entrar no grupo" largo onPress={() => rodar(() => supabase.rpc('respond_group_invite', { p_group: g.id, p_accept: true }))} />
        <Botao titulo="Recusar" largo tipo="secundario" onPress={async () => {
          if (await rodar(() => supabase.rpc('respond_group_invite', { p_group: g.id, p_accept: false }))) router.back();
        }} />
      </Tela>
    );
  }

  // ---------------------------------------------------------------- ações
  function confirmar(titulo: string, msg: string, botao: string, fn: () => void, perigo = true) {
    Alert.alert(titulo, msg, [
      { text: 'Cancelar', style: 'cancel' },
      { text: botao, style: perigo ? 'destructive' : 'default', onPress: fn },
    ]);
  }

  function opcoesDoMembro(m: Membro) {
    const n = nomeDe(m);
    const primeiro = n.split(' ')[0];
    const ops: Opcao[] = [];
    if (souDono && m.status === 'active') {
      if (m.role === 'member') {
        ops.push({ texto: 'Tornar admin', onPress: () => rodar(() => supabase.rpc('set_group_role', { p_group: g.id, p_user: m.user_id, p_role: 'admin' }), `${primeiro} agora é admin.`) });
      } else {
        ops.push({ texto: 'Tirar de admin', onPress: () => rodar(() => supabase.rpc('set_group_role', { p_group: g.id, p_user: m.user_id, p_role: 'member' }), `${primeiro} voltou a ser membro.`) });
      }
      ops.push({
        texto: 'Passar a posse', onPress: () => confirmar(
          `Passar o grupo para ${primeiro}?`,
          `${primeiro} vira dono do grupo e você passa a ser admin. Só ${primeiro} pode desfazer.`,
          'Passar', () => rodar(() => supabase.rpc('set_group_role', { p_group: g.id, p_user: m.user_id, p_role: 'owner' }), `${primeiro} agora é o dono do grupo.`), false),
      });
    }
    if (souDono || (meuPapel === 'admin' && m.role === 'member')) {
      ops.push(m.status === 'invited'
        ? { texto: 'Cancelar convite', perigo: true, onPress: () => rodar(() => supabase.rpc('remove_group_member', { p_group: g.id, p_user: m.user_id }), `Convite de ${primeiro} cancelado.`) }
        : {
          texto: 'Remover do grupo', perigo: true, onPress: () => confirmar(
            `Remover ${primeiro}?`, 'A pessoa sai do grupo. Os eventos em que ela já está continuam.',
            'Remover', () => rodar(() => supabase.rpc('remove_group_member', { p_group: g.id, p_user: m.user_id }), `${primeiro} saiu do grupo.`)),
        });
    }
    if (ops.length) setFolha({ titulo: n, descricao: m.status === 'invited' ? 'Convite pendente' : NOME_PAPEL[m.role], opcoes: ops });
  }

  async function compartilhar() {
    setAviso(''); setErro('');
    const { data, error } = await supabase.rpc('get_group_invite_link', { p_group: g.id });
    if (error) return setErro(mensagemDeErro(error));
    await compartilharGrupo(g.name, data as string).catch(() => undefined);
  }

  function trocarLink() {
    confirmar('Trocar o link do grupo?', 'Os links já enviados deixam de funcionar. Quem já entrou continua no grupo.', 'Trocar', async () => {
      setAviso(''); setErro('');
      const { data, error } = await supabase.rpc('reset_group_invite_link', { p_group: g.id });
      if (error) return setErro(mensagemDeErro(error));
      Alert.alert('Link trocado', 'Quer compartilhar o novo link agora?', [
        { text: 'Agora não', style: 'cancel' },
        { text: 'Compartilhar', onPress: () => compartilharGrupo(g.name, data as string).catch(() => undefined) },
      ]);
    });
  }

  /** O grupo vai sumir: tira a foto antes, enquanto ainda há permissão. */
  async function tirarFoto() {
    if (!g.photo_path) return;
    const { error } = await supabase.rpc('set_group_photo', { p_group: g.id, p_path: null });
    if (!error) await apagarFoto(g.photo_path);
  }

  async function sair() {
    setAviso(''); setErro('');
    if (g.group_members.filter((m) => m.status === 'active').length === 1) await tirarFoto();
    const { data, error } = await supabase.rpc('leave_group', { p_group: g.id });
    if (error) return setErro(mensagemDeErro(error));
    Alert.alert(data === 'handed_over' ? 'Você saiu do grupo' : data === 'deleted' ? 'Grupo apagado' : 'Você saiu do grupo',
      data === 'handed_over' ? 'A posse passou para outra pessoa do grupo.'
        : data === 'deleted' ? 'Você era a última pessoa, então o grupo foi apagado.' : undefined);
    router.back();
  }

  function apagar() {
    confirmar(`Apagar ${g.name}?`, 'O grupo some para todos. Os eventos já criados continuam.', 'Apagar', async () => {
      await tirarFoto();
      if (await rodar(() => supabase.rpc('delete_group', { p_group: g.id }))) router.back();
    });
  }

  const nomeMudou = nome.trim() !== g.name && nome.trim().length > 0;

  return (
    <Tela semTopo refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}>
      <Stack.Screen options={{ title: g.name }} />
      {erro ? <Aviso texto={erro} erro /> : null}
      {aviso ? <Aviso texto={aviso} /> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        {gerencio ? (
          <FotoEditavel nome={g.name} url={urlDaFoto(g.photo_path)} caminho={g.photo_path} pasta={`grupos/${g.id}`} rotulo="Foto do grupo"
            salvar={async (caminho) => {
              const { error } = await supabase.rpc('set_group_photo', { p_group: g.id, p_path: caminho });
              if (!error) await carregar();
              return { error };
            }}
            onMsg={(m) => { setErro(m?.erro ? m.texto : ''); setAviso(m && !m.erro ? m.texto : ''); }} />
        ) : <Avatar nome={g.name} url={urlDaFoto(g.photo_path)} lado={tamanho.foto} />}
        <Texto estilo="titulo" style={{ flex: 1 }}>{g.name}</Texto>
      </View>

      <Secao>{`Membros · ${ativos.length}`}</Secao>
      <Lista>
        {ativos.map((m, i) => {
          const podeMexer = m.user_id !== eu && (souDono || (meuPapel === 'admin' && m.role === 'member'));
          return (
            <ItemLista key={m.user_id} primeiro={i === 0} nome={nomeDe(m)} url={m.profiles?.avatar_url}
              info={m.user_id === eu ? `${NOME_PAPEL[m.role]} · você` : NOME_PAPEL[m.role]}
              onPress={podeMexer ? () => opcoesDoMembro(m) : undefined} />
          );
        })}
      </Lista>
      {souDono ? <Texto estilo="legenda" suave>Toque num membro para torná-lo admin, passar a posse ou remover. O grupo pode ter quantos admins você quiser.</Texto>
        : meuPapel === 'admin' ? <Texto estilo="legenda" suave>Toque num membro comum para removê-lo.</Texto> : null}

      {convidados.length > 0 ? (
        <>
          <Secao>{`Convidados · ${convidados.length}`}</Secao>
          <Lista>
            {convidados.map((m, i) => (
              <ItemLista key={m.user_id} primeiro={i === 0} nome={nomeDe(m)} url={m.profiles?.avatar_url} info="Ainda não entrou"
                onPress={gerencio ? () => opcoesDoMembro(m) : undefined} />
            ))}
          </Lista>
        </>
      ) : null}

      {gerencio ? (
        <>
          <Secao>Convidar</Secao>
          <Botao titulo="Compartilhar link do grupo" Icone={Share2} largo onPress={compartilhar} />
          <Texto estilo="legenda" suave>Quem abrir o link entra no grupo, mesmo sem ser seu amigo no GIRO LR.</Texto>
          <Botao titulo="Trocar link" Icone={Link2} tipo="discreto" onPress={trocarLink} />

          {amigosFora.length > 0 ? (
            <>
              <Texto estilo="rotulo">Amigos que ainda não estão no grupo</Texto>
              <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
                {amigosFora.map((a) => (
                  <Chip key={a.user_id} texto={a.display_name.split(' ')[0]} avatar={{ nome: a.display_name, url: a.avatar_url }}
                    selecionado={escolhidos.has(a.user_id)}
                    onPress={() => setEscolhidos((s) => {
                      const n = new Set(s);
                      if (n.has(a.user_id)) n.delete(a.user_id); else n.add(a.user_id);
                      return n;
                    })} />
                ))}
              </View>
              <Botao titulo={escolhidos.size ? `Convidar ${escolhidos.size}` : 'Convidar amigos'} Icone={UserPlus} tipo="secundario"
                disabled={escolhidos.size === 0}
                onPress={async () => {
                  if (await rodar(() => supabase.rpc('invite_to_group', { p_group: g.id, p_users: [...escolhidos] }), 'Convite enviado. Eles recebem um aviso para entrar.')) setEscolhidos(new Set());
                }} />
            </>
          ) : null}

          <Secao>Nome</Secao>
          <Campo rotulo="Nome do grupo" value={nome} onChangeText={setNome} maxLength={60} />
          {nomeMudou ? <Botao titulo="Salvar nome" tipo="secundario" onPress={() => rodar(() => supabase.rpc('rename_group', { p_group: g.id, p_name: nome.trim() }), 'Nome salvo.')} /> : null}
        </>
      ) : null}

      <Secao>Sair</Secao>
      <Botao titulo="Sair do grupo" Icone={LogOut} tipo="perigo" largo onPress={() => confirmar(
        `Sair de ${g.name}?`,
        souDono && ativos.length > 1 ? 'Você é o dono. A posse passa para um admin ou, se não houver, para o membro mais antigo.'
          : souDono ? 'Você é a única pessoa do grupo, então ele será apagado.'
          : 'Você deixa de ver o grupo. Os eventos em que você já está continuam.',
        'Sair', sair)} />
      {souDono ? <Botao titulo="Apagar grupo" Icone={Trash2} tipo="perigo" largo onPress={apagar} /> : null}

      <Opcoes visivel={!!folha} titulo={folha?.titulo} descricao={folha?.descricao} opcoes={folha?.opcoes ?? []} onFechar={() => setFolha(null)} />
    </Tela>
  );
}
