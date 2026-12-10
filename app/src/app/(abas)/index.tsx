// T4 · Início: convites, próximos eventos e passados.
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useMeuId } from '../../sessao';
import { encerrado, listarEventos, resumo, type Evento } from '../../eventos';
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
    try {
      setEventos(await listarEventos());
      setAgora(Date.now());
      setErro('');
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
    setCarregando(false);
  }, []);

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
            {lista.map((e) => <CartaoEvento key={e.id} evento={e} eu={eu} agora={agora} />)}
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

function CartaoEvento({ evento: e, eu, agora }: { evento: Evento; eu: string; agora: number }) {
  const c = useCores();
  const meu = e.event_participants.find((p) => p.user_id === eu);
  const outros = e.event_participants.filter((p) => p.user_id !== eu && p.rsvp === 'confirmed');
  const r = resumo(e);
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
      </Texto>
    );
  } else if (meu?.readiness) rodape = <SeloStatus status={meu.readiness} texto={`Você: ${textoMeu(meu.readiness)}`} />;
  else if (meu) rodape = <Texto estilo="legenda" suave>{rotuloRsvp(meu.rsvp)}</Texto>;

  return (
    <Cartao onPress={() => router.push({ pathname: '/evento/[id]', params: { id: e.id } })}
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
     cannot_go: 'não vou', pending: 'responda', no_response: 'sem resposta' } as Record<string, string>)[s] ?? s;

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
