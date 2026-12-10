// T5 + T6 · Criar evento e convidar (grupo e/ou amigos).
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { router } from 'expo-router';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Users } from 'lucide-react-native';
import { supabase } from '../supabase';
import { useMeuId } from '../sessao';
import { dia, hora, mensagemDeErro } from '../formato';
import { Aviso, Botao, Campo, CampoToque, Chip, Secao, Tela, Texto } from '../componentes/ui';
import { esp } from '../tema';

interface Amigo { user_id: string; display_name: string; avatar_url: string | null }
interface Grupo { id: string; name: string }

const ANTECEDENCIAS = [15, 30, 60];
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
  const [titulo, setTitulo] = useState('');
  const [quando, setQuando] = useState(horarioInicial);
  const [local, setLocal] = useState('');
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
    if (quando.getTime() < Date.now() + 10 * 60_000) return setErro('Escolha um horário daqui a pelo menos 10 minutos.');
    setSalvando(true);
    try {
      const { data, error } = await supabase.rpc('create_event', {
        p_title: titulo.trim(),
        p_starts_at: quando.toISOString(),
        p_location_name: local.trim() || null,
        p_description: descricao.trim() || null,
        p_alert_lead_minutes: antecedencia,
        p_response_timeout_minutes: Math.min(15, antecedencia),
        p_duration_minutes: duracao * 60,
      });
      if (error) throw error;
      const evento = (data as { id: string }).id;
      if (grupo || escolhidos.size) {
        const { error: e2 } = await supabase.rpc('invite_to_event', {
          p_event: evento, p_users: [...escolhidos], p_group: grupo,
        });
        if (e2) throw e2;
      }
      router.dismissTo({ pathname: '/evento/[id]', params: { id: evento } });
    } catch (e) {
      setErro(mensagemDeErro(e));
      setSalvando(false);
    }
  }

  return (
    <Tela semTopo>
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
      <Campo rotulo="Local" value={local} onChangeText={setLocal} placeholder="Endereço ou nome do lugar" />
      <Campo rotulo="Detalhes (opcional)" value={descricao} onChangeText={setDescricao} multiline
        style={{ minHeight: 72, textAlignVertical: 'top' }} />

      <Secao>Alerta</Secao>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {ANTECEDENCIAS.map((m) => (
          <Chip key={m} texto={m < 60 ? `${m} min antes` : '1 h antes'} selecionado={antecedencia === m} onPress={() => setAntecedencia(m)} />
        ))}
      </View>
      <Texto estilo="legenda" suave>
        Às {hora(alerta)} cada confirmado recebe a pergunta &quot;Como você está?&quot; e tem até{' '}
        {Math.min(15, antecedencia)} min para responder.
      </Texto>

      <Secao>Duração estimada</Secao>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {DURACOES.map((h) => <Chip key={h} texto={`${h} h`} selecionado={duracao === h} onPress={() => setDuracao(h)} />)}
      </View>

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

      {erro ? <Aviso texto={erro} erro /> : null}
      <Botao largo carregando={salvando} onPress={criar}
        titulo={convidados === 0 ? 'Criar evento' : grupo && escolhidos.size === 0 ? 'Criar e convidar o grupo'
          : `Criar e convidar ${grupo ? 'grupo e ' : ''}${escolhidos.size} ${escolhidos.size === 1 ? 'amigo' : 'amigos'}`} />
    </Tela>
  );
}
