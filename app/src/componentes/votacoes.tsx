// Votações do evento no painel (SPEC P17, migration 013).
// Resultado em tempo real; quem decide (organizador, dono ou admin do grupo)
// encerra, escolhe a final, promove sugestões e apaga.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Check, ExternalLink, Plus, Trophy, Vote } from 'lucide-react-native';
import { nomeCanal, supabase } from '../supabase';
import { dia, hora, mensagemDeErro } from '../formato';
import { infoOpcao, type Votacao } from '../votacoes';
import { Aviso, Botao, Campo, Cartao, Opcoes, Secao, Texto, type Opcao } from './ui';
import { esp, raio, useCores } from '../tema';

// polls aponta duas vezes para poll_options (opções e vencedora): diz qual ligação usar
const CAMPOS = '*, poll_options!poll_options_poll_id_fkey(*), poll_suggestions(*), poll_votes(user_id, option_id, suggestion_id)';

export function Votacoes({ eventoId, inicio, eu, podeVotar, encerrado, agora }: {
  eventoId: string; inicio: string; eu: string; podeVotar: boolean; encerrado: boolean; agora: number;
}) {
  const [lista, setLista] = useState<Votacao[]>([]);
  const [decide, setDecide] = useState(false);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    const [v, d] = await Promise.all([
      supabase.from('polls').select(CAMPOS).eq('event_id', eventoId).order('created_at'),
      supabase.rpc('can_decide_polls', { p_event: eventoId }),
    ]);
    if (v.error) setErro(mensagemDeErro(v.error));
    else setLista((v.data ?? []) as unknown as Votacao[]);
    setDecide(!!d.data);
  }, [eventoId]);

  // Tempo real: qualquer voto, opção, sugestão ou mudança na votação recarrega
  useEffect(() => {
    const canal = supabase.channel(nomeCanal(`votacoes:${eventoId}`));
    for (const tabela of ['polls', 'poll_options', 'poll_suggestions', 'poll_votes']) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table: tabela, filter: `event_id=eq.${eventoId}` }, carregar);
    }
    canal.subscribe(() => { carregar(); });
    return () => { supabase.removeChannel(canal); };
  }, [eventoId, carregar]);

  async function rodar(fn: () => PromiseLike<{ error: unknown }>) {
    setErro('');
    const { error } = await fn();
    if (error) setErro(mensagemDeErro(error));
    carregar();
  }

  // Criar: até 3 votações e até 4 h (mais 5 min de folga) antes do início
  const ultimoPrazo = new Date(inicio).getTime() - 4 * 3600_000 - 5 * 60_000;
  const podeCriar = decide && !encerrado && lista.length < 3 && agora < ultimoPrazo;
  if (lista.length === 0 && !podeCriar) return null;

  return (
    <View style={{ gap: esp[3] }}>
      <Secao>Votações</Secao>
      {erro ? <Aviso texto={erro} erro /> : null}
      {lista.map((v) => (
        <CartaoVotacao key={v.id} v={v} eu={eu} agora={agora} decide={decide && !encerrado} podeVotar={podeVotar} rodar={rodar} />
      ))}
      {podeCriar ? (
        <Botao titulo="Criar votação" Icone={Vote} tipo="secundario" largo
          onPress={() => router.push({ pathname: '/votacao/nova', params: { evento: eventoId } })} />
      ) : null}
      {decide && lista.length === 0 ? (
        <Texto estilo="legenda" suave>Deixe o grupo escolher a rota, o ponto de encontro ou a parada. A votação fecha até 4 h antes do início.</Texto>
      ) : null}
    </View>
  );
}

function CartaoVotacao({ v, eu, agora, decide, podeVotar, rodar }: {
  v: Votacao; eu: string; agora: number; decide: boolean; podeVotar: boolean;
  rodar: (fn: () => PromiseLike<{ error: unknown }>) => void;
}) {
  const c = useCores();
  const [texto, setTexto] = useState('');
  const [folha, setFolha] = useState<{ titulo: string; opcoes: Opcao[] } | null>(null);

  const aberta = v.status === 'open' && agora < new Date(v.closes_at).getTime();
  const opcoes = [...v.poll_options].sort((a, b) => a.position - b.position);
  const total = v.poll_votes.length;
  const meu = v.poll_votes.find((x) => x.user_id === eu);
  const votosDe = (id: string, campo: 'option_id' | 'suggestion_id') => v.poll_votes.filter((x) => x[campo] === id).length;
  const vencedora = opcoes.find((o) => o.id === v.winner_option_id);
  const votar = aberta && podeVotar;

  const estado = aberta ? `Aberta · fecha ${dia(v.closes_at).toLowerCase()} às ${hora(v.closes_at)}`
    : vencedora ? `Decidido${v.decided_by ? ' pela organização' : ''}: ${vencedora.label}`
    : decide ? 'Encerrada sem vencedora: escolha a opção final' : 'Encerrada · aguardando a organização escolher';

  function acoesDeQuemDecide() {
    const ops: Opcao[] = [];
    if (aberta) {
      ops.push({ texto: 'Encerrar agora pela contagem', onPress: () => rodar(() => supabase.rpc('decide_poll', { p_poll: v.id })) });
    }
    for (const o of opcoes) {
      if (o.id === v.winner_option_id) continue;
      ops.push({ texto: `Escolher "${o.label}" como final`, onPress: () => rodar(() => supabase.rpc('decide_poll', { p_poll: v.id, p_option: o.id })) });
    }
    ops.push({
      texto: 'Apagar votação', perigo: true, onPress: () => Alert.alert(`Apagar "${v.title}"?`, 'Os votos serão perdidos.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Apagar', style: 'destructive', onPress: () => rodar(() => supabase.rpc('delete_poll', { p_poll: v.id })) },
      ]),
    });
    setFolha({ titulo: v.title, opcoes: ops });
  }

  return (
    <Cartao>
      <View style={{ gap: 2 }}>
        <Texto estilo="subtitulo">{v.title}</Texto>
        <Texto estilo="legenda" suave>{`${estado} · ${total === 1 ? '1 voto' : `${total} votos`}`}</Texto>
      </View>

      {opcoes.map((o) => {
        const n = votosDe(o.id, 'option_id');
        const meuVoto = meu?.option_id === o.id;
        const venceu = o.id === v.winner_option_id;
        const info = infoOpcao(o);
        return (
          <Pressable key={o.id} disabled={!votar || meuVoto}
            onPress={() => rodar(() => supabase.rpc('vote_poll', { p_poll: v.id, p_option: o.id }))}
            accessibilityRole="radio" accessibilityState={{ checked: meuVoto, disabled: !votar }}
            accessibilityLabel={`${o.label}, ${n} ${n === 1 ? 'voto' : 'votos'}`}
            style={({ pressed }) => ({
              borderWidth: meuVoto || venceu ? 2 : 1, borderColor: meuVoto || venceu ? c.destaque : c.borda,
              borderRadius: raio.sm, padding: esp[3], gap: esp[2], opacity: pressed ? 0.75 : 1,
            })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[2] }}>
              {venceu ? <Trophy size={18} color={c.destaque} /> : meuVoto ? <Check size={18} color={c.destaque} /> : null}
              <Texto estilo="rotulo" style={{ flex: 1 }}>{o.label}</Texto>
              <Texto estilo="rotulo" cor={c.textoSuave}>{n}</Texto>
            </View>
            {info ? <Texto estilo="legenda" suave>{info}</Texto> : null}
            <Barra fracao={total ? n / total : 0} />
            {o.url ? (
              <Pressable onPress={() => Linking.openURL(o.url!)} hitSlop={8} accessibilityRole="link"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 }}>
                <ExternalLink size={16} color={c.destaque} />
                <Texto estilo="legenda" cor={c.destaque}>Abrir rota</Texto>
              </Pressable>
            ) : null}
          </Pressable>
        );
      })}

      {v.poll_suggestions.length > 0 ? (
        <View style={{ gap: esp[2] }}>
          <Texto estilo="legenda" suave>Sugestões</Texto>
          {v.poll_suggestions.map((s) => {
            const n = votosDe(s.id, 'suggestion_id');
            const minha = meu?.suggestion_id === s.id;
            return (
              <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: esp[2] }}>
                <View style={{ flex: 1 }}>
                  <Texto>{s.text}</Texto>
                  <Texto estilo="legenda" suave>{`${n === 1 ? '1 apoio' : `${n} apoios`}${minha ? ' · seu voto' : ''}`}</Texto>
                </View>
                {votar && !minha ? <Botao titulo="Apoiar" compacto tipo="secundario"
                  onPress={() => rodar(() => supabase.rpc('vote_poll', { p_poll: v.id, p_suggestion: s.id }))} /> : null}
                {decide && aberta && opcoes.length < 5 ? <Botao titulo="Promover" compacto tipo="discreto"
                  onPress={() => rodar(() => supabase.rpc('promote_suggestion', { p_suggestion: s.id }))} /> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {votar && v.allow_other && v.poll_suggestions.length < 10 ? (
        <View style={{ gap: esp[2] }}>
          <Campo rotulo="Outra (sugira e vote)" value={texto} onChangeText={setTexto} maxLength={80}
            placeholder={v.kind === 'route' ? 'Ex.: volta do lago, 45 km' : 'Sua sugestão'} />
          {texto.trim() ? <Botao titulo="Sugerir e votar" Icone={Plus} compacto tipo="secundario"
            onPress={() => { rodar(() => supabase.rpc('vote_poll', { p_poll: v.id, p_text: texto.trim() })); setTexto(''); }} /> : null}
        </View>
      ) : null}

      {!podeVotar && aberta ? <Texto estilo="legenda" suave>{'Responda "Vou" ou "Talvez" para votar.'}</Texto> : null}
      {decide ? <Botao titulo="Decidir" compacto tipo="discreto" onPress={acoesDeQuemDecide} /> : null}

      <Opcoes visivel={!!folha} titulo={folha?.titulo} opcoes={folha?.opcoes ?? []} onFechar={() => setFolha(null)} />
    </Cartao>
  );
}

function Barra({ fracao }: { fracao: number }) {
  const c = useCores();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.superficieFunda, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(fracao * 100)}%`, height: '100%', backgroundColor: c.destaque }} />
    </View>
  );
}
