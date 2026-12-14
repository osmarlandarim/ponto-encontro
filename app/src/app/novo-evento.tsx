// T5 + T6 · Criar ou editar evento (?editar=<id>) e convidar (grupo e/ou amigos).
import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Users, Vote, X } from 'lucide-react-native';
import { supabase } from '../supabase';
import { useMeuId } from '../sessao';
import { dia, hora, mensagemDeErro } from '../formato';
import { lerEvento, prazoPara, type Evento } from '../eventos';
import { Aviso, Botao, Campo, CampoToque, Cartao, Chip, Secao, Tela, Texto } from '../componentes/ui';
import { FormVotacao, argumentosDaVotacao, novoRascunho, prazosPossiveis, type RascunhoVotacao } from '../componentes/formVotacao';
import { EditorItens, useEditorItens } from '../componentes/lista';
import { OBRIGATORIOS_COMUNS, juntarItens, mesmosItens } from '../listaRegras';
import { esp } from '../tema';
import { ERRO_LINK, PinoEncontro, SEM_RASCUNHO, resolverLink, type Rascunho } from '../componentes/pino';
import type { Coordenadas } from '../localizacao';

interface Amigo { user_id: string; display_name: string; avatar_url: string | null }
interface Grupo { id: string; name: string }

// P14: num pedal o ponto pode ficar a 1 h de casa, então o alerta vai até 3 h antes
const ANTECEDENCIAS = [15, 30, 60, 90, 120, 180];

function textoAntecedencia(m: number): string {
  if (m < 60) return `${m} min antes`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} antes` : `${h} h antes`;
}
const DURACOES = [2, 4, 6, 8];

/** Próxima hora cheia a pelo menos 1 h daqui. */
function horarioInicial(): Date {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

export default function NovoEvento() {
  const eu = useMeuId();
  const { editar } = useLocalSearchParams<{ editar?: string }>();
  const [original, setOriginal] = useState<Evento | null>(null);
  const [titulo, setTitulo] = useState('');
  const [quando, setQuando] = useState(horarioInicial);
  const [local, setLocal] = useState('');
  const [pino, setPino] = useState<Coordenadas | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho>(SEM_RASCUNHO);
  const [descricao, setDescricao] = useState('');
  const [antecedencia, setAntecedencia] = useState(30);
  const [duracao, setDuracao] = useState(6);
  const [amigos, setAmigos] = useState<Amigo[]>([]);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [grupo, setGrupo] = useState<string | null>(null);
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set());
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [pickerIos, setPickerIos] = useState<'date' | 'time' | null>(null);
  // Votações criadas junto com o evento (SPEC P17); no máximo 3
  const [votacoes, setVotacoes] = useState<RascunhoVotacao[]>([]);
  const [agora] = useState(() => Date.now());
  // Itens obrigatórios (SPEC P16). Nulo: na edição, ainda não leu os atuais
  const levar = useEditorItens();
  const [levarAntes, setLevarAntes] = useState<string[] | null>(editar ? null : []);
  const [usados, setUsados] = useState<string[]>([]);
  const { setItens: setLevar } = levar;

  useEffect(() => {
    if (editar) {
      supabase.from('event_required_items').select('label').eq('event_id', editar).order('position').then(({ data }) => {
        if (!data) return;
        const atuais = data.map((i) => i.label as string);
        setLevarAntes(atuais);
        setLevar((i) => juntarItens(atuais, i.join('\n')));
      });
    }
    // Sugestões: o que eu já pedi em outros eventos
    supabase.from('event_required_items').select('label, events!inner(organizer_id)').eq('events.organizer_id', eu)
      .order('created_at', { ascending: false }).limit(60)
      .then(({ data }) => setUsados(juntarItens([], (data ?? []).map((i) => i.label as string).join('\n')).slice(0, 8)));
  }, [editar, eu, setLevar]);

  // Edição: preenche com o evento atual
  useEffect(() => {
    if (!editar) return;
    lerEvento(editar).then((e) => {
      if (!e) return setErro('Evento não encontrado.');
      setOriginal(e);
      setTitulo(e.title);
      setQuando(new Date(e.starts_at));
      setLocal(e.location_name ?? '');
      setPino(e.latitude != null && e.longitude != null ? { lat: e.latitude, lng: e.longitude } : null);
      setDescricao(e.description ?? '');
      setAntecedencia(e.alert_lead_minutes);
      setDuracao(e.duration_minutes / 60);
    }).catch((e) => setErro(mensagemDeErro(e)));
  }, [editar]);

  useEffect(() => {
    supabase.rpc('list_friends').then(({ data }) => {
      setAmigos(((data ?? []) as (Amigo & { state: string })[]).filter((a) => a.state === 'friend'));
    });
    supabase.from('group_members').select('groups(id, name)').eq('user_id', eu).eq('status', 'active')
      .then(({ data }) => {
        const gs = ((data ?? []) as unknown as { groups: Grupo | null }[]).map((m) => m.groups).filter((g): g is Grupo => !!g);
        setGrupos(gs.sort((a, b) => a.name.localeCompare(b.name)));
      });
  }, [eu]);

  function escolher(modo: 'date' | 'time') {
    if (Platform.OS !== 'android') return setPickerIos(pickerIos === modo ? null : modo);
    DateTimePickerAndroid.open({
      value: quando, mode: modo, is24Hour: true, minimumDate: modo === 'date' ? new Date() : undefined,
      onChange: (ev: DateTimePickerEvent, d?: Date) => { if (ev.type === 'set' && d) juntar(modo, d); },
    });
  }

  function juntar(modo: 'date' | 'time', d: Date) {
    const n = new Date(quando);
    if (modo === 'date') n.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
    else n.setHours(d.getHours(), d.getMinutes(), 0, 0);
    setQuando(n);
  }

  function alternar(id: string) {
    setEscolhidos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  const convidados = useMemo(() => escolhidos.size + (grupo ? 1 : 0), [escolhidos, grupo]);
  const alerta = new Date(quando.getTime() - antecedencia * 60_000);

  async function criar() {
    setErro('');
    if (!titulo.trim()) return setErro('Dê um nome ao evento.');
    const mudouHorario = !original || new Date(original.starts_at).getTime() !== quando.getTime();
    if (mudouHorario && quando.getTime() < Date.now() + 10 * 60_000) return setErro('Escolha um horário daqui a pelo menos 10 minutos.');
    // Votações: confere antes de criar o evento, para não deixar nada pela metade
    const argsVotacoes: Record<string, unknown>[] = [];
    for (const v of original ? [] : votacoes) {
      const r = argumentosDaVotacao(v, quando, Date.now());
      if ('erro' in r) return setErro(r.erro);
      argsVotacoes.push(r.args);
    }
    const obrigatorios = levar.todos();
    if (obrigatorios.length > 20) return setErro('No máximo 20 itens obrigatórios.');
    if (!pino && rascunho.achado) return setErro('Confirme o ponto de encontro: toque em "Usar este" ou "Não é".');
    setSalvando(true);
    try {
      // Link colado e ainda não lido: não salva perdendo o pino em silêncio
      let lugar = pino;
      if (!lugar && rascunho.link.trim()) {
        const r = await resolverLink(rascunho.link);
        if (!r.pino) {
          if (r.achado) setRascunho({ link: '', achado: r.achado });
          setErro(r.achado ? 'Confirme o ponto de encontro: toque em "Usar este" ou "Não é".' : ERRO_LINK);
          setSalvando(false);
          return;
        }
        lugar = r.pino;
        setPino(lugar);
        setRascunho(SEM_RASCUNHO);
      }
      const campos = {
        title: titulo.trim(),
        starts_at: quando.toISOString(),
        location_name: local.trim() || null,
        latitude: lugar?.lat ?? null,
        longitude: lugar?.lng ?? null,
        description: descricao.trim() || null,
        alert_lead_minutes: antecedencia,
        response_timeout_minutes: prazoPara(antecedencia),
        duration_minutes: Math.round(duracao * 60),
      };
      let evento: string;
      if (original) {
        // Só o que mudou (mudar o horário avisa os convidados, R-16)
        const patch: Record<string, unknown> = {};
        const antes: Record<string, unknown> = {
          title: original.title, starts_at: new Date(original.starts_at).toISOString(),
          location_name: original.location_name, description: original.description,
          latitude: original.latitude, longitude: original.longitude,
          alert_lead_minutes: original.alert_lead_minutes, response_timeout_minutes: original.response_timeout_minutes,
          duration_minutes: original.duration_minutes,
        };
        for (const [k, v] of Object.entries(campos)) if (antes[k] !== v) patch[k] = v;
        if (Object.keys(patch).length) {
          const { error } = await supabase.rpc('update_event', { p_event: original.id, p_patch: patch });
          if (error) throw error;
        }
        evento = original.id;
      } else {
        const { data, error } = await supabase.rpc('create_event', {
          p_title: campos.title,
          p_starts_at: campos.starts_at,
          p_location_name: campos.location_name,
          p_latitude: campos.latitude,
          p_longitude: campos.longitude,
          p_description: campos.description,
          p_alert_lead_minutes: campos.alert_lead_minutes,
          p_response_timeout_minutes: campos.response_timeout_minutes,
          p_duration_minutes: campos.duration_minutes,
        });
        if (error) throw error;
        evento = (data as { id: string }).id;
      }
      const falhas: string[] = [];
      // Antes dos convites: quem é convidado já vê os obrigatórios
      if (levarAntes && !mesmosItens(levarAntes, obrigatorios)) {
        const { error: e4 } = await supabase.rpc('set_required_items', { p_event: evento, p_items: obrigatorios });
        if (e4 && original) throw e4;
        if (e4) falhas.push(`Itens obrigatórios: ${mensagemDeErro(e4)} Ponha de novo em Editar evento.`);
      }
      if (grupo || escolhidos.size) {
        const { error: e2 } = await supabase.rpc('invite_to_event', {
          p_event: evento, p_users: [...escolhidos], p_group: grupo,
        });
        if (e2) throw e2;
      }
      // Depois dos convites: quem foi convidado recebe "Vote: ..."
      for (const a of argsVotacoes) {
        const { error: e3 } = await supabase.rpc('create_poll', { p_event: evento, ...a });
        if (e3) falhas.push(`Votação ${a.p_title}: ${mensagemDeErro(e3)} Crie de novo pelo painel.`);
      }
      router.dismissTo({ pathname: '/evento/[id]', params: { id: evento } });
      if (falhas.length) Alert.alert('Evento criado, mas faltou uma parte', falhas.join('\n\n'));
    } catch (e) {
      setErro(mensagemDeErro(e));
      setSalvando(false);
    }
  }

  return (
    <Tela semTopo>
      {editar ? <Stack.Screen options={{ title: 'Editar evento' }} /> : null}
      <Campo rotulo="Nome" value={titulo} onChangeText={setTitulo} maxLength={80} placeholder="Pedal de domingo" />
      <View style={{ flexDirection: 'row', gap: esp[3] }}>
        <CampoToque rotulo="Dia" valor={dia(quando)} onPress={() => escolher('date')} />
        <View style={{ width: 120 }}>
          <CampoToque rotulo="Hora" valor={hora(quando)} onPress={() => escolher('time')} />
        </View>
      </View>
      {pickerIos ? (
        <DateTimePicker value={quando} mode={pickerIos} display="spinner" minimumDate={new Date()}
          onChange={(_e, d) => d && juntar(pickerIos, d)} locale="pt-BR" />
      ) : null}
      <Campo rotulo="Ponto de encontro" value={local} onChangeText={setLocal} placeholder="Onde o grupo se reúne (endereço ou nome)" />
      <PinoEncontro nome={local} valor={pino} onTrocar={setPino} rascunho={rascunho} onRascunho={setRascunho} />
      <Campo rotulo="Detalhes (opcional)" value={descricao} onChangeText={setDescricao} multiline
        style={{ minHeight: 72, textAlignVertical: 'top' }} />

      <Secao>Alerta</Secao>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {ANTECEDENCIAS.map((m) => (
          <Chip key={m} texto={textoAntecedencia(m)} selecionado={antecedencia === m} onPress={() => setAntecedencia(m)} />
        ))}
      </View>
      <Texto estilo="legenda" suave>
        Às {hora(alerta)} cada confirmado recebe a pergunta &quot;Como você está?&quot; e tem até{' '}
        {prazoPara(antecedencia)} min para responder.
      </Texto>

      <Secao>Duração prevista</Secao>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {(DURACOES.includes(duracao) ? DURACOES : [...DURACOES, duracao].sort((a, b) => a - b)).map((h) => <Chip key={h} texto={`${String(h).replace('.', ',')} h`} selecionado={duracao === h} onPress={() => setDuracao(h)} />)}
      </View>
      <Texto estilo="legenda" suave>
        É só uma previsão. O evento encerra quando todos finalizarem, quando você encerrar ou, no máximo, 6 h depois do previsto.
      </Texto>

      <Secao>Itens obrigatórios</Secao>
      <Texto estilo="legenda" suave>
        Opcional. Quem confirma vê o que é obrigatório levar, e os itens entram na lista de cada um.
        {original ? ' Item novo avisa quem já confirmou.' : ''}
      </Texto>
      <EditorItens itens={levar.itens} onItens={levar.setItens} texto={levar.texto} onTexto={levar.setTexto} maximo={20}
        sugestoes={juntarItens(usados, OBRIGATORIOS_COMUNS.join('\n')).slice(0, 10)} />

      <Secao>Convidar</Secao>
      {grupos.length === 0 && amigos.length === 0 ? (
        <Texto suave>Você ainda não tem amigos nem grupos. Depois de criar, compartilhe o link do evento.</Texto>
      ) : null}
      {grupos.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
          {grupos.map((g) => (
            <Chip key={g.id} texto={g.name} Icone={Users} selecionado={grupo === g.id}
              onPress={() => setGrupo(grupo === g.id ? null : g.id)} />
          ))}
        </View>
      ) : null}
      {amigos.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
          {amigos.map((a) => (
            <Chip key={a.user_id} texto={a.display_name.split(' ')[0]} avatar={{ nome: a.display_name, url: a.avatar_url }}
              selecionado={escolhidos.has(a.user_id)} onPress={() => alternar(a.user_id)} />
          ))}
        </View>
      ) : null}

      <Secao>Decidir em grupo</Secao>
      {original ? (
        <Texto suave>As votações deste evento ficam no painel dele.</Texto>
      ) : (
        <>
          <Texto estilo="legenda" suave>
            Opcional. Sem votação, a rota e o ponto ficam como você descreveu. Com votação, o grupo escolhe entre as opções até o prazo.
          </Texto>
          {votacoes.map((v, i) => (
            <Cartao key={i}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Texto estilo="subtitulo">{`Votação ${i + 1}`}</Texto>
                <Botao titulo="Tirar" Icone={X} compacto tipo="discreto" onPress={() => setVotacoes((vs) => vs.filter((_, j) => j !== i))} />
              </View>
              <FormVotacao valor={v} inicio={quando} agora={agora}
                onChange={(n) => setVotacoes((vs) => vs.map((x, j) => (j === i ? n : x)))} />
            </Cartao>
          ))}
          {votacoes.length < 3 ? (
            prazosPossiveis(quando, agora).length === 0 ? (
              <Texto estilo="legenda" suave>Para ter votação, o evento precisa começar daqui a mais de 4 h.</Texto>
            ) : (
              <Botao titulo={votacoes.length ? 'Adicionar outra votação' : 'Adicionar votação'} Icone={Vote} tipo="secundario"
                onPress={() => setVotacoes((vs) => [...vs, { ...novoRascunho(), tipo: vs.some((x) => x.tipo === 'route') ? 'meeting_point' : 'route' }])} />
            )
          ) : null}
        </>
      )}

      {erro ? <Aviso texto={erro} erro /> : null}
      <Botao largo carregando={salvando} onPress={criar}
        titulo={original ? (convidados === 0 ? 'Salvar' : 'Salvar e convidar') : convidados === 0 ? 'Criar evento' : grupo && escolhidos.size === 0 ? 'Criar e convidar o grupo'
          : `Criar e convidar ${grupo ? 'grupo e ' : ''}${escolhidos.size} ${escolhidos.size === 1 ? 'amigo' : 'amigos'}`} />
    </Tela>
  );
}
