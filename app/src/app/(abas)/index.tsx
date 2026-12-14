// T4 · Início: convites, próximos eventos e passados.
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { router, useFocusEffect } from 'expo-router';
import { Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { situacaoDe } from '../../fimRegras';
import { encerrado, eventosGuardados, listarEventos, resumo, type Evento } from '../../eventos';
import { dia, hora, mensagemDeErro } from '../../formato';
import { Aviso, Avatar, Botao, Cartao, Secao, Tela, Texto, Vazio } from '../../componentes/ui';
import { SeloStatus } from '../../componentes/status';
import { esp, fonte, raio, useCores } from '../../tema';

type Aba = 'proximos' | 'passados';

export default function Eventos() {
  const c = useCores();
  const eu = useMeuId();
  const [aba, setAba] = useState<Aba>('proximos');
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());

  const carregar = useCallback(async () => {
    setCarregando(true);
    // Os guardados aparecem já; a lista completa vem do servidor
    eventosGuardados(eu).then((g) => { if (g.length) setEventos((l) => l ?? g); });
    try {
      setEventos(await listarEventos(eu));
      setAgora(Date.now());
      setErro('');
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
    setCarregando(false);
  }, [eu]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const grupos = useMemo(() => {
    const lista = (eventos ?? []).filter((e) => (aba === 'proximos') !== encerrado(e, agora));
    if (aba === 'passados') lista.reverse();
    const porDia = new Map<string, Evento[]>();
    for (const e of lista) {
      const d = dia(e.starts_at);
      porDia.set(d, [...(porDia.get(d) ?? []), e]);
    }
    return [...porDia.entries()];
  }, [eventos, aba, agora]);

  function editar(e: Evento) {
    router.push({ pathname: '/novo-evento', params: { editar: e.id } });
  }

  // "Excluir" não apaga: tira da minha lista. Antes do início, o organizador
  // cancela (avisa todos) e o convidado responde "Não vou".
  function excluir(e: Evento) {
    const comecou = agora >= new Date(e.starts_at).getTime();
    const aberto = !comecou && e.status === 'scheduled';
    const organizador = e.organizer_id === eu;
    const meu = e.event_participants.find((p) => p.user_id === eu);
    const esconder = () => supabase.rpc('set_event_hidden', { p_event: e.id, p_hidden: true });

    let titulo: string, texto: string, botao: string;
    let passos: (() => PromiseLike<{ error: unknown }>)[];
    if (aberto && organizador) {
      titulo = 'Excluir o evento?';
      texto = 'O evento será cancelado e todos os convidados recebem um aviso.';
      botao = 'Cancelar e excluir';
      passos = [() => supabase.rpc('cancel_event', { p_event: e.id }), esconder];
    } else if (aberto && meu?.rsvp !== 'declined') {
      titulo = 'Tirar da sua lista?';
      texto = 'Você responde "Não vou" e o organizador fica sabendo.';
      botao = 'Não vou e excluir';
      passos = [() => supabase.rpc('set_rsvp', { p_event: e.id, p_rsvp: 'declined' }), esconder];
    } else {
      titulo = 'Tirar da sua lista?';
      texto = 'O evento some só para você. Os outros participantes continuam vendo.';
      botao = 'Excluir';
      passos = [esconder];
    }
    Alert.alert(titulo, texto, [
      { text: 'Voltar', style: 'cancel' },
      {
        text: botao, style: 'destructive', onPress: async () => {
          for (const p of passos) {
            const { error } = await p();
            if (error) { setErro(mensagemDeErro(error)); return; }
          }
          setEventos((l) => l && l.filter((x) => x.id !== e.id));
        },
      },
    ]);
  }

  // Toque longo: as mesmas ações do deslizar (também para leitor de tela)
  function opcoes(e: Evento) {
    const podeEditar = e.organizer_id === eu && e.status === 'scheduled' && agora < new Date(e.starts_at).getTime();
    Alert.alert(e.title, undefined, [
      { text: 'Voltar', style: 'cancel' },
      ...(podeEditar ? [{ text: 'Editar', onPress: () => editar(e) }] : []),
      { text: 'Excluir', style: 'destructive' as const, onPress: () => excluir(e) },
    ]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.fundo }}>
      <Tela titulo="Eventos" refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}>
        <Abas aba={aba} onTrocar={setAba} />
        {erro ? <Aviso texto={erro} erro /> : null}
        {eventos && grupos.length === 0 ? (
          <Vazio texto={aba === 'proximos'
            ? 'Nenhum evento marcado. Crie um e convide seu grupo.'
            : 'Nenhum evento nos últimos 30 dias.'} />
        ) : null}
        {grupos.map(([d, lista]) => (
          <View key={d} style={{ gap: esp[3] }}>
            <Secao>{d}</Secao>
            {lista.map((e) => {
              const podeEditar = e.organizer_id === eu && e.status === 'scheduled' && agora < new Date(e.starts_at).getTime();
              return (
                <Swipeable
                  key={e.id}
                  friction={2}
                  overshootLeft={false}
                  overshootRight={false}
                  containerStyle={{ borderRadius: raio.md }}
                  renderLeftActions={podeEditar ? (_p, _t, m) => (
                    <AcaoDeslizar texto="Editar" Icone={Pencil} cor={c.destaque} corTexto={c.sobreDestaque}
                      onPress={() => { m.close(); editar(e); }} />
                  ) : undefined}
                  renderRightActions={(_p, _t, m) => (
                    <AcaoDeslizar texto="Excluir" Icone={Trash2} cor={c.perigo} corTexto={c.fundo}
                      onPress={() => { m.close(); excluir(e); }} />
                  )}
                >
                  <CartaoEvento evento={e} eu={eu} agora={agora} onLongPress={() => opcoes(e)} />
                </Swipeable>
              );
            })}
          </View>
        ))}
      </Tela>
      <View style={{ position: 'absolute', right: esp[4], bottom: esp[4] }}>
        <Botao titulo="Novo evento" Icone={Plus} onPress={() => router.push('/novo-evento')}
          style={{ shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4 }} />
      </View>
    </View>
  );
}

function AcaoDeslizar({ texto, Icone, cor, corTexto, onPress }: {
  texto: string; Icone: LucideIcon; cor: string; corTexto: string; onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={texto}
      style={({ pressed }) => ({
        width: 96, alignItems: 'center', justifyContent: 'center', gap: esp[1],
        backgroundColor: cor, opacity: pressed ? 0.8 : 1,
      })}>
      <Icone size={22} color={corTexto} />
      <Texto estilo="rotulo" cor={corTexto}>{texto}</Texto>
    </Pressable>
  );
}

function Abas({ aba, onTrocar }: { aba: Aba; onTrocar: (a: Aba) => void }) {
  const c = useCores();
  const itens: [Aba, string][] = [['proximos', 'Próximos'], ['passados', 'Passados']];
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.superficieFunda, borderRadius: raio.md, padding: 4 }}>
      {itens.map(([id, texto]) => {
        const sel = aba === id;
        return (
          <Pressable key={id} onPress={() => onTrocar(id)} accessibilityRole="tab" accessibilityState={{ selected: sel }}
            style={{
              flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
              backgroundColor: sel ? c.superficie : 'transparent', elevation: sel ? 1 : 0,
            }}>
            <Texto estilo="rotulo" cor={sel ? c.texto : c.textoSuave}>{texto}</Texto>
          </Pressable>
        );
      })}
    </View>
  );
}

function CartaoEvento({ evento: e, eu, agora, onLongPress }: { evento: Evento; eu: string; agora: number; onLongPress?: () => void }) {
  const c = useCores();
  const meu = e.event_participants.find((p) => p.user_id === eu);
  const outros = e.event_participants.filter((p) => p.user_id !== eu && p.rsvp === 'confirmed');
  const r = resumo(e, agora);
  const minha = meu ? situacaoDe(meu, encerrado(e, agora)) : null;
  const comecou = agora >= new Date(e.starts_at).getTime();
  const cancelado = e.status === 'cancelled';

  let rodape;
  if (cancelado) rodape = <Texto estilo="legenda" cor={c.perigo}>Cancelado</Texto>;
  else if (meu?.rsvp === 'invited') rodape = <SeloStatus status="pending" texto="Convite: responda" />;
  else if (comecou && !encerrado(e, agora)) {
    rodape = (
      <Texto estilo="legenda" suave>
        <Texto estilo="legenda" style={{ fontFamily: fonte.semi }}>{r.arrived ?? 0}</Texto> no ponto ·{' '}
        <Texto estilo="legenda" style={{ fontFamily: fonte.semi }}>{r.on_the_way ?? 0}</Texto> a caminho
        {r.finished ? <> · <Texto estilo="legenda" style={{ fontFamily: fonte.semi }}>{r.finished}</Texto> {r.finished === 1 ? 'finalizou' : 'finalizaram'}</> : null}
      </Texto>
    );
  } else if (minha) rodape = <SeloStatus status={minha} texto={`Você: ${textoMeu(minha)}`} />;
  else if (meu) rodape = <Texto estilo="legenda" suave>{rotuloRsvp(meu.rsvp)}</Texto>;

  return (
    <Cartao onPress={() => router.push({ pathname: '/evento/[id]', params: { id: e.id } })}
      onLongPress={onLongPress} accessibilityHint="Toque longo para editar ou excluir"
      style={cancelado ? { opacity: 0.7 } : undefined}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: esp[3] }}>
        <View style={{ flex: 1 }}>
          <Texto estilo="subtitulo" numberOfLines={2}>{e.title}</Texto>
          {e.location_name ? <Texto estilo="legenda" suave numberOfLines={1}>{e.location_name}</Texto> : null}
        </View>
        <Texto estilo="titulo" cor={c.destaque} style={{ fontVariant: ['tabular-nums'] }}>{hora(e.starts_at)}</Texto>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: esp[2] }}>
        <PilhaAvatares pessoas={outros.map((p) => ({ nome: p.profiles?.display_name ?? '?', url: p.profiles?.avatar_url }))} />
        <View style={{ flexShrink: 1 }}>{rodape}</View>
      </View>
    </Cartao>
  );
}

const textoMeu = (s: string) =>
  ({ preparing: 'me preparando', on_the_way: 'a caminho', arrived: 'no ponto', finished: 'finalizei',
     stopped: 'parei no caminho', unconfirmed: 'sem confirmação', cannot_go: 'não vou', pending: 'responda', no_response: 'sem resposta' } as Record<string, string>)[s] ?? s;

const rotuloRsvp = (r: string) =>
  ({ confirmed: 'Você confirmou', maybe: 'Você: talvez', declined: 'Você recusou', invited: 'Convite' } as Record<string, string>)[r] ?? '';

function PilhaAvatares({ pessoas }: { pessoas: { nome: string; url?: string | null }[] }) {
  const c = useCores();
  if (pessoas.length === 0) return <View />;
  const mostra = pessoas.slice(0, 3);
  const resto = pessoas.length - mostra.length;
  return (
    <View style={{ flexDirection: 'row' }} accessibilityLabel={`${pessoas.length} confirmados`}>
      {mostra.map((p, i) => (
        <View key={i} style={{ marginLeft: i ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: c.superficie }}>
          <Avatar nome={p.nome} url={p.url} pequeno />
        </View>
      ))}
      {resto > 0 ? (
        <View style={{ marginLeft: -8, borderRadius: 16, borderWidth: 2, borderColor: c.superficie }}>
          <Avatar nome={`+ ${resto}`} pequeno />
        </View>
      ) : null}
    </View>
  );
}
