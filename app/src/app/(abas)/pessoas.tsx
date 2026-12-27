// T12 + T13 (primeira versão): amigos, pedidos, grupos e convites de grupo.
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronRight, EllipsisVertical, Link2, Share2, UserPlus, Users } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { mensagemDeErro } from '../../formato';
import { urlDaFoto } from '../../fotos';
import { compartilharGrupo, compartilharMeuLink } from '../../convite';
import { Aviso, Botao, Campo, Chip, ItemLista, Lista, Secao, Tela, Texto, Vazio } from '../../componentes/ui';
import { esp, raio, useCores } from '../../tema';

interface Amigo { user_id: string; display_name: string; avatar_url: string | null; state: 'friend' | 'incoming' | 'outgoing' }
interface Sugestao { user_id: string; display_name: string; avatar_url: string | null; shared_events: number }
interface Membro { status: 'invited' | 'active'; role: string; groups: { id: string; name: string; photo_path: string | null; group_members: { count: number }[] } | null }

export default function Pessoas() {
  const c = useCores();
  const eu = useMeuId();
  const [aba, setAba] = useState<'amigos' | 'grupos'>('amigos');
  const [amigos, setAmigos] = useState<Amigo[]>([]);
  const [grupos, setGrupos] = useState<Membro[]>([]);
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [email, setEmail] = useState('');
  const [nomeGrupo, setNomeGrupo] = useState('');
  const [membros, setMembros] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    const [a, g, s] = await Promise.all([
      supabase.rpc('list_friends'),
      supabase.from('group_members').select('status, role, groups(id, name, photo_path, group_members(count))').eq('user_id', eu),
      supabase.rpc('list_friend_suggestions', { p_limit: 10 }),
    ]);
    if (a.error || g.error) setErro(mensagemDeErro(a.error ?? g.error));
    else setErro('');
    setAmigos((a.data ?? []) as Amigo[]);
    setSugestoes((s.data ?? []) as Sugestao[]);
    setGrupos(((g.data ?? []) as unknown as Membro[]).filter((m) => m.groups));
    setCarregando(false);
  }, [eu]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  // "3 grupos" no Perfil abre direto na aba. Limpa o pedido para valer de novo.
  const { aba: pedida } = useLocalSearchParams<{ aba?: string }>();
  useFocusEffect(useCallback(() => {
    if (pedida !== 'amigos' && pedida !== 'grupos') return;
    setAba(pedida);
    router.setParams({ aba: undefined });
  }, [pedida]));

  async function rodar(fn: () => PromiseLike<{ error: unknown }>, ok?: string) {
    setAviso(''); setErro('');
    const { error } = await fn();
    if (error) setErro(mensagemDeErro(error));
    else { if (ok) setAviso(ok); carregar(); }
  }

  // Desfazer amizade: vocês continuam nos grupos e eventos em comum.
  function desfazerAmizade(a: Amigo) {
    Alert.alert(
      `Desfazer amizade com ${a.display_name}?`,
      'Vocês continuam nos grupos e eventos em comum, mas um não poderá mais convidar o outro diretamente.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Desfazer', style: 'destructive', onPress: () => rodar(() => supabase.rpc('remove_friend', { p_user: a.user_id }), `Você e ${a.display_name} não são mais amigos.`) },
      ],
    );
  }

  // Link do grupo pelo WhatsApp (ou outro app): quem abre entra direto.
  // Só dono e admin pegam o link (SPEC R-22).
  async function convidarPorLink(id: string, nome: string) {
    setAviso(''); setErro('');
    const { data, error } = await supabase.rpc('get_group_invite_link', { p_group: id });
    if (error) return setErro(mensagemDeErro(error));
    await compartilharGrupo(nome, data as string).catch(() => undefined);
  }

  const abrirGrupo = (id: string) => router.push({ pathname: '/grupos/[id]', params: { id } });

  async function criarGrupo() {
    setAviso(''); setErro('');
    const nome = nomeGrupo.trim();
    const { data, error } = await supabase.rpc('create_group', { p_name: nome, p_members: [...membros] });
    if (error) return setErro(mensagemDeErro(error));
    setAviso(membros.size ? 'Grupo criado. Os amigos recebem o convite para entrar.' : 'Grupo criado.');
    setNomeGrupo(''); setMembros(new Set());
    carregar();
    const id = (data as { id: string } | null)?.id;
    if (id) {
      Alert.alert('Chamar mais gente?', 'Mande o link do grupo pelo WhatsApp. Quem abrir entra no grupo, mesmo sem ser seu amigo no GIRO LR.', [
        { text: 'Agora não', style: 'cancel' },
        { text: 'Compartilhar link', onPress: () => convidarPorLink(id, nome) },
      ]);
    }
  }

  // Meu link de amizade: quem abrir vira amigo na hora (SPEC 4.4)
  async function compartilharLinkDeAmizade() {
    setAviso(''); setErro('');
    const { data, error } = await supabase.rpc('get_my_friend_code');
    if (error) return setErro(mensagemDeErro(error));
    await compartilharMeuLink(data as string).catch(() => undefined);
  }

  function trocarLinkDeAmizade() {
    Alert.alert('Trocar seu link de amizade?', 'Os links que você já mandou deixam de funcionar. Quem já é seu amigo continua.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Trocar', style: 'destructive', onPress: () => rodar(() => supabase.rpc('reset_friend_code'), 'Link trocado. Os links antigos não funcionam mais.') },
    ]);
  }

  async function adicionarPorEmail() {
    setAviso(''); setErro('');
    const { data, error } = await supabase.rpc('find_user_by_email', { p_email: email });
    const achado = (data as { user_id: string; display_name: string }[] | null)?.[0];
    if (error) return setErro(mensagemDeErro(error));
    if (!achado) return setErro('Ninguém com esse e-mail usa o GIRO LR ainda.');
    await rodar(() => supabase.rpc('send_friend_request', { p_user: achado.user_id }), `Pedido enviado para ${achado.display_name}.`);
    setEmail('');
  }

  const recebidos = amigos.filter((a) => a.state === 'incoming');
  const enviados = amigos.filter((a) => a.state === 'outgoing');
  const meusAmigos = amigos.filter((a) => a.state === 'friend');
  const convitesGrupo = grupos.filter((g) => g.status === 'invited');
  const meusGrupos = grupos.filter((g) => g.status === 'active');

  return (
    <Tela titulo="Pessoas" refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.superficieFunda, borderRadius: raio.md, padding: 4 }}>
        {([['amigos', 'Amigos'], ['grupos', 'Grupos']] as const).map(([id, texto]) => (
          <Pressable key={id} onPress={() => setAba(id)} accessibilityRole="tab" accessibilityState={{ selected: aba === id }}
            style={{ flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: aba === id ? c.superficie : 'transparent' }}>
            <Texto estilo="rotulo" cor={aba === id ? c.texto : c.textoSuave}>
              {texto}{id === 'amigos' && recebidos.length ? ` · ${recebidos.length}` : id === 'grupos' && convitesGrupo.length ? ` · ${convitesGrupo.length}` : ''}
            </Texto>
          </Pressable>
        ))}
      </View>
      {erro ? <Aviso texto={erro} erro /> : null}
      {aviso ? <Aviso texto={aviso} /> : null}

      {aba === 'amigos' ? (
        <>
          {recebidos.length > 0 ? (
            <>
              <Secao>Pedidos de amizade</Secao>
              <Lista>
                {recebidos.map((a, i) => (
                  <ItemLista key={a.user_id} primeiro={i === 0} nome={a.display_name} url={a.avatar_url}
                    direita={
                      <View style={{ flexDirection: 'row', gap: esp[2] }}>
                        <Botao titulo="Aceitar" compacto onPress={() => rodar(() => supabase.rpc('respond_friend_request', { p_user: a.user_id, p_accept: true }))} />
                        <Botao titulo="Recusar" compacto tipo="secundario" onPress={() => rodar(() => supabase.rpc('respond_friend_request', { p_user: a.user_id, p_accept: false }))} />
                      </View>
                    } />
                ))}
              </Lista>
            </>
          ) : null}

          {sugestoes.length > 0 ? (
            <>
              <Secao>Sugestões</Secao>
              <Lista>
                {sugestoes.map((p, i) => (
                  <ItemLista key={p.user_id} primeiro={i === 0} nome={p.display_name} url={p.avatar_url}
                    info={p.shared_events === 1 ? 'Esteve em 1 evento com você' : `Esteve em ${p.shared_events} eventos com você`}
                    direita={<Botao titulo="Adicionar" compacto tipo="secundario"
                      onPress={() => rodar(() => supabase.rpc('send_friend_request', { p_user: p.user_id }), `Pedido enviado para ${p.display_name}.`)} />} />
                ))}
              </Lista>
            </>
          ) : null}

          <Secao>Adicionar amigo</Secao>
          <Botao titulo="Compartilhar meu link de amizade" Icone={Share2} largo onPress={compartilharLinkDeAmizade} />
          <Texto estilo="legenda" suave>Mande pelo WhatsApp: quem abrir o link vira seu amigo na hora.</Texto>
          <Botao titulo="Trocar meu link" Icone={Link2} tipo="discreto" onPress={trocarLinkDeAmizade} />
          <Campo rotulo="E-mail da pessoa" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
            ajuda="Ela recebe um pedido e precisa aceitar." />
          <Botao titulo="Enviar pedido" Icone={UserPlus} tipo="secundario" disabled={!email.includes('@')} onPress={adicionarPorEmail} />

          <Secao>{`Amigos · ${meusAmigos.length}`}</Secao>
          {meusAmigos.length === 0 ? <Vazio texto="Seus amigos aparecem aqui. Com amigos fica fácil montar grupos e convidar." /> : (
            <Lista>
              {meusAmigos.map((a, i) => (
                <ItemLista key={a.user_id} primeiro={i === 0} nome={a.display_name} url={a.avatar_url}
                  onPress={() => desfazerAmizade(a)} direita={<EllipsisVertical size={20} color={c.textoSuave} />} />
              ))}
            </Lista>
          )}

          {enviados.length > 0 ? (
            <>
              <Secao>Pedidos enviados</Secao>
              <Lista>
                {enviados.map((a, i) => (
                  <ItemLista key={a.user_id} primeiro={i === 0} nome={a.display_name} url={a.avatar_url} info="Aguardando aceite"
                    direita={<Botao titulo="Cancelar" compacto tipo="discreto" onPress={() => rodar(() => supabase.rpc('remove_friend', { p_user: a.user_id }))} />} />
                ))}
              </Lista>
            </>
          ) : null}
        </>
      ) : (
        <>
          {convitesGrupo.length > 0 ? (
            <>
              <Secao>Convites de grupo</Secao>
              <Lista>
                {convitesGrupo.map((g, i) => (
                  <ItemLista key={g.groups!.id} primeiro={i === 0} nome={g.groups!.name} url={urlDaFoto(g.groups!.photo_path)} onPress={() => abrirGrupo(g.groups!.id)}
                    direita={
                      <View style={{ flexDirection: 'row', gap: esp[2] }}>
                        <Botao titulo="Entrar" compacto onPress={() => rodar(() => supabase.rpc('respond_group_invite', { p_group: g.groups!.id, p_accept: true }))} />
                        <Botao titulo="Recusar" compacto tipo="secundario" onPress={() => rodar(() => supabase.rpc('respond_group_invite', { p_group: g.groups!.id, p_accept: false }))} />
                      </View>
                    } />
                ))}
              </Lista>
            </>
          ) : null}

          <Secao>{`Meus grupos · ${meusGrupos.length}`}</Secao>
          {meusGrupos.length === 0 ? <Vazio texto="Crie um grupo com quem sai sempre com você. Ao criar um evento, é só escolher o grupo." /> : (
            <Lista>
              {meusGrupos.map((g, i) => (
                <ItemLista key={g.groups!.id} primeiro={i === 0} nome={g.groups!.name} url={urlDaFoto(g.groups!.photo_path)}
                  info={`${g.groups!.group_members[0]?.count ?? 0} pessoas · ${g.role === 'owner' ? 'dono' : g.role === 'admin' ? 'admin' : 'membro'}`}
                  onPress={() => abrirGrupo(g.groups!.id)}
                  direita={
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      {g.role === 'owner' || g.role === 'admin' ? (
                        <Pressable onPress={() => convidarPorLink(g.groups!.id, g.groups!.name)} hitSlop={4}
                          accessibilityRole="button" accessibilityLabel={`Compartilhar link do grupo ${g.groups!.name}`}
                          style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                          <Share2 size={20} color={c.destaque} />
                        </Pressable>
                      ) : null}
                      <ChevronRight size={20} color={c.textoSuave} />
                    </View>
                  } />
              ))}
            </Lista>
          )}

          <Secao>Novo grupo</Secao>
          <Campo rotulo="Nome do grupo" value={nomeGrupo} onChangeText={setNomeGrupo} maxLength={60} placeholder="Pedal de domingo" />
          {meusAmigos.length > 0 ? (
            <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
              {meusAmigos.map((a) => (
                <Chip key={a.user_id} texto={a.display_name.split(' ')[0]} avatar={{ nome: a.display_name, url: a.avatar_url }}
                  selecionado={membros.has(a.user_id)}
                  onPress={() => setMembros((m) => {
                    const n = new Set(m);
                    if (n.has(a.user_id)) n.delete(a.user_id); else n.add(a.user_id);
                    return n;
                  })} />
              ))}
            </View>
          ) : <Texto estilo="legenda" suave>Depois de criar, mande o link do grupo pelo WhatsApp.</Texto>}
          <Botao titulo={membros.size ? `Criar grupo e convidar ${membros.size}` : 'Criar grupo'} Icone={Users} tipo="secundario"
            disabled={!nomeGrupo.trim()}
            onPress={criarGrupo} />
        </>
      )}
    </Tela>
  );
}
