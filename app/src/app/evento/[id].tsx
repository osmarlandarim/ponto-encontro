// T8 · Painel do evento: contagem, resumo, meu status e a lista em tempo real.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Pressable, RefreshControl, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Ban, Bell, BellOff, Flag, HeartPulse, MapPin, Navigation, Pencil, Plus, Share2 } from 'lucide-react-native';
import { nomeCanal, supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { comMeuStatus, encerrado, eventosGuardados, lerEvento, nomeDe, resumo, type Evento, type Participante } from '../../eventos';
import { contagem, dia, ha, hora, mensagemDeErro } from '../../formato';
import { enviarPendentes, enviarStatus, useFila } from '../../fila';
import { duracaoEstendida, podeConfirmarFim, situacaoDe } from '../../fimRegras';
import { ORDEM, STATUS, type Escolhivel, type Marcacao, type Prontidao, type Rsvp, type Situacao } from '../../status';
import { Aviso, Botao, Cartao, ItemLista, Lista, Secao, Tela, Texto, Vazio } from '../../componentes/ui';
import { compartilharConvite } from '../../convite';
import { EscolhaStatus, SeloStatus } from '../../componentes/status';
import { CartaoLista, confirmarObrigatorios, confirmarSaida } from '../../componentes/lista';
import { Finalizei, FolhaEncerrar, ParouNoCaminho, ResumoFim } from '../../componentes/fim';
import { Votacoes } from '../../componentes/votacoes';
import { CartaoPrevisao } from '../../componentes/previsao';
import { carregarLista, useLista } from '../../lista';
import { esp, raio, useCores } from '../../tema';
import {
  chegadaAutoLigada, depoisDoStatus, ligarChegadaAuto, temPermissaoSegundoPlano,
} from '../../chegadaAutomatica';

export default function Painel() {
  // confirmar=1: tocou em "Vou" na notificação de um evento com itens obrigatórios
  const { id, confirmar } = useLocalSearchParams<{ id: string; confirmar?: string }>();
  const c = useCores();
  const eu = useMeuId();
  const { itens: levar, recarregar: recarregarLista } = useLista(id, eu);
  const [lido, setEvento] = useState<Evento | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());
  const [enviando, setEnviando] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  // O organizador e, em evento de grupo, o dono e os admins dele que participam
  const [podeEncerrar, setPodeEncerrar] = useState(false);
  useEffect(() => {
    supabase.rpc('can_decide_polls', { p_event: id }).then(({ data }) => setPodeEncerrar(data === true));
  }, [id]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setEvento(await lerEvento(id, eu));
      setErro('');
      enviarPendentes();   // a leitura deu certo: tem rede
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
    setCarregando(false);
  }, [id, eu]);

  // Sem esperar a rede: a cópia guardada no celular. E já lê do banco, porque o
  // evento encerrado não fica guardado e o tempo real pode demorar a conectar.
  useEffect(() => {
    eventosGuardados(eu).then((g) => {
      const e = g.find((x) => x.id === id);
      if (e) setEvento((atual) => atual ?? e);
      return carregar();
    });
  }, [id, eu, carregar]);

  // Meu status que ainda não chegou ao servidor
  const fila = useFila();
  const meus = fila.itens.filter((i) => i.evento === id);
  const naFila = meus.length;
  // Parado há 15 s já conta: sem rede, a resposta pode levar meio minuto
  const semInternet = naFila > 0 && (fila.semRede || agora - Date.parse(meus[0].quando) > 15_000);
  const evento = lido && naFila > 0 ? comMeuStatus(lido, eu) : lido;
  const antes = useRef(0);
  useEffect(() => {
    if (naFila < antes.current) carregar();
    antes.current = naFila;
  }, [naFila, carregar]);

  // Tempo real (SPEC 7.4): ao conectar ou reconectar, recarrega tudo.
  useEffect(() => {
    const canal = supabase.channel(nomeCanal(`evento:${id}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_participants', filter: `event_id=eq.${id}` }, carregar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: `id=eq.${id}` }, carregar)
      .subscribe(() => { carregar(); });   // conectou, reconectou ou falhou: lê do banco
    return () => { supabase.removeChannel(canal); };
  }, [id, carregar]);

  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const eu_ = evento?.event_participants.find((p) => p.user_id === eu);

  // Veio do botão "Vou" da notificação: mostra os obrigatórios e confirma, uma vez
  const podeConfirmar = confirmar === '1' && !!evento && !encerrado(evento) && !!eu_ && eu_.rsvp !== 'confirmed' && agora < Date.parse(evento.starts_at);
  const jaPerguntou = useRef(false);
  useEffect(() => {
    if (!podeConfirmar || jaPerguntou.current) return;
    jaPerguntou.current = true;
    responderConvite('confirmed');
  });

  async function escolherStatus(s: Escolhivel) {
    if (s === 'on_the_way' && eu_?.readiness !== s && !(await confirmarSaida(id, levar ?? []))) return;
    await mandar(s);
  }

  // A tela muda na hora; sem rede, o status fica guardado e vai depois.
  async function mandar(s: Marcacao, extra?: { km?: number | null; atrasado?: boolean; nota?: string }) {
    if (!evento || !eu_) return;
    trocarMeu(s === 'stopped' ? { stopped_at: eu_.stopped_at ?? new Date().toISOString(), stop_note: extra?.nota || null } : {
      readiness: s, readiness_updated_at: new Date().toISOString(), readiness_source: 'user',
      distance_km: s === 'finished' ? extra?.km ?? eu_.distance_km : null,
      stopped_at: null, stop_note: null, confirmed_by: null,
      ...(extra?.atrasado ? { rsvp: 'confirmed' as const } : {}),
    });
    const r = await enviarStatus(evento.id, s, extra);
    if (r.estado === 'recusado') {
      await carregar();   // volta ao que está no servidor
      setErro(mensagemDeErro(r.erro));
      return;
    }
    setErro('');
    // Marcação automática (P19): onde a pessoa se prepara e de onde ela sai
    depoisDoStatus(evento.id, eu, s).catch(() => undefined);
  }

  async function responderConvite(r: Rsvp) {
    if (!evento) return;
    if (r === 'confirmed') {
      const lista = levar ?? await carregarLista(id, eu).catch(() => []);
      if (!(await confirmarObrigatorios(lista.filter((i) => i.obrigatorio).map((i) => i.label)))) return;
    }
    setEnviando(true);
    const { error } = await supabase.rpc('set_rsvp', { p_event: evento.id, p_rsvp: r });
    setEnviando(false);
    if (error) setErro(mensagemDeErro(error));
    else carregar();
  }

  // RPC simples com erro na tela; recarrega no fim
  async function acao(fn: () => PromiseLike<{ error: unknown }>) {
    setEnviando(true);
    const { error } = await fn();
    setEnviando(false);
    if (error) setErro(mensagemDeErro(error));
    else { setErro(''); carregar(); }
  }

  function cancelarEvento() {
    if (!evento) return;
    Alert.alert('Cancelar o evento?', 'Todos os convidados recebem um aviso de cancelamento. Isso não pode ser desfeito.', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Cancelar evento', style: 'destructive', onPress: () => acao(() => supabase.rpc('cancel_event', { p_event: evento.id })) },
    ]);
  }

  // Saída do grupo (022): o líder avisa na mão, quando o GPS não pegou
  function marcarGrupoSaiu() {
    if (!evento) return;
    Alert.alert('O grupo saiu do ponto?', 'Quem ainda não chegou recebe um aviso para encontrar vocês no caminho.', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Avisar', onPress: () => acao(() => supabase.rpc('mark_group_departed', { p_event: evento.id })) },
    ]);
  }

  function encerrarEvento(chegaram: string[]) {
    if (!evento) return;
    setEncerrando(false);
    acao(() => supabase.rpc('finish_event', { p_event: evento.id, p_arrived: chegaram }));
  }

  // Empurra a previsão em 1 h (máximo de 24 h no banco)
  function estender() {
    if (!evento) return;
    acao(() => supabase.rpc('update_event', {
      p_event: evento.id, p_patch: { duration_minutes: duracaoEstendida(Date.parse(evento.starts_at), evento.duration_minutes, Date.now()) },
    }));
  }

  // Avisos do grupo deste evento (SPEC 9.1.2): silenciar ou voltar a receber
  async function trocarSilencio() {
    if (!evento || !eu_) return;
    const muted = !eu_.muted;
    trocarMeu({ muted });   // otimista
    const { error } = await supabase.rpc('set_event_muted', { p_event: evento.id, p_muted: muted });
    if (error) {
      trocarMeu({ muted: !muted });
      setErro(mensagemDeErro(error));
    } else setErro('');
  }

  function trocarMeu(p: Partial<Participante>) {
    setEvento((e) => e && {
      ...e, event_participants: e.event_participants.map((x) => (x.user_id === eu ? { ...x, ...p } : x)),
    });
  }

  if (evento === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }
  if (evento === null) {
    return <Tela semTopo><Vazio texto={erro || 'Evento não encontrado ou você não participa dele.'} /></Tela>;
  }

  const inicio = new Date(evento.starts_at).getTime();
  const fim = encerrado(evento, agora);
  const cancelado = evento.status === 'cancelled';
  const podeSilenciar = !fim && !!eu_ && (eu_.rsvp === 'confirmed' || eu_.rsvp === 'maybe');
  const organizador = evento.organizer_id === eu;
  const previsto = inicio + evento.duration_minutes * 60_000;
  // Na rua; quem esqueceu no "Me preparando", só depois do término previsto
  const saiu = !!eu_ && (eu_.readiness === 'on_the_way' || eu_.readiness === 'arrived'
    || (eu_.readiness === 'preparing' && agora >= previsto));
  const faltaMeuFim = !!eu_ && podeConfirmarFim(evento, eu_, agora);
  const depoisDoPrazo = agora >= new Date(evento.timeout_at).getTime();
  const saiuAtrasado = !fim && !!eu_ && !eu_.stopped_at && depoisDoPrazo
    && !(eu_.rsvp === 'confirmed' && eu_.readiness && ['on_the_way', 'arrived', 'finished'].includes(eu_.readiness));
  const obrigatorios = (levar ?? []).filter((i) => i.obrigatorio).map((i) => i.label);
  const janelaAberta = !fim && (agora >= new Date(evento.alert_at).getTime() || !!eu_?.readiness);
  // Saída do grupo (022). Líder: organizador, ou dono/admin do grupo, confirmado.
  const grupoSaiu = !fim && !cancelado && evento.group_departed_at ? evento.group_departed_at : null;
  const podeMarcarSaida = !fim && !cancelado && !grupoSaiu && podeEncerrar && eu_?.rsvp === 'confirmed'
    && agora >= new Date(evento.alert_at).getTime();

  return (
    <Tela semTopo refreshControl={<RefreshControl refreshing={carregando} onRefresh={() => { carregar(); recarregarLista(); }} />}>
      <Stack.Screen
        options={{
          title: evento.title,
          headerRight: podeSilenciar
            ? () => <BotaoSino silenciado={!!eu_?.muted} onPress={trocarSilencio} />
            : undefined,
        }}
      />

      <Cabecalho evento={evento} agora={agora} />

      {semInternet
        ? <Aviso texto="Sem internet. Seu status está guardado neste celular e vai sozinho quando a conexão voltar. Se puder, deixe o app aberto." />
        : erro ? <Aviso texto={erro} erro /> : null}
      {podeSilenciar && eu_?.muted ? <Aviso texto="Avisos do grupo silenciados neste evento. Toque no sino para voltar a receber." /> : null}

      {cancelado ? <Aviso texto="Este evento foi cancelado pelo organizador." erro />
        : fim ? <ResumoFim evento={evento} agora={agora} />
        : null}

      {grupoSaiu ? <FaixaGrupoSaiu evento={evento} quando={grupoSaiu} agora={agora} eu={eu_} /> : null}

      {eu_ && faltaMeuFim ? (
        <View style={{ gap: esp[3] }}>
          <Secao>E você, finalizou?</Secao>
          <Finalizei participante={eu_} onEnviar={(km) => mandar('finished', { km })} />
          <ParouNoCaminho participante={eu_} onEnviar={(nota) => mandar('stopped', { nota })} />
        </View>
      ) : null}

      {organizador && !fim && agora < inicio ? (
        <Botao titulo="Compartilhar convite" Icone={Share2} largo onPress={() => compartilharConvite(evento).catch(() => undefined)} />
      ) : null}

      {saiuAtrasado ? (
        <Cartao>
          <View style={{ gap: esp[3] }}>
            <Texto>O prazo para responder passou. Se você ainda vai, avise o grupo para combinarem onde se encontrar.</Texto>
            <Botao titulo="Saí atrasado" Icone={Navigation} largo onPress={async () => {
              if (await confirmarSaida(id, levar ?? [])) mandar('on_the_way', { atrasado: true });
            }} />
          </View>
        </Cartao>
      ) : null}

      {!fim && eu_ && eu_.rsvp !== 'confirmed' && agora < inicio ? (
        <View style={{ gap: esp[3] }}>
          <Secao>{eu_.rsvp === 'invited' ? 'Você vai?' : 'Sua resposta'}</Secao>
          {obrigatorios.length ? <Texto>{`Obrigatório levar: ${obrigatorios.join(', ')}`}</Texto> : null}
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            <Botao titulo="Vou" onPress={() => responderConvite('confirmed')} disabled={enviando} />
            <Botao titulo="Talvez" tipo={eu_.rsvp === 'maybe' ? 'principal' : 'secundario'} onPress={() => responderConvite('maybe')} disabled={enviando} />
            <Botao titulo="Não vou" tipo={eu_.rsvp === 'declined' ? 'principal' : 'secundario'} onPress={() => responderConvite('declined')} disabled={enviando} />
          </View>
        </View>
      ) : null}

      {eu_?.rsvp === 'confirmed' && !fim ? (
        <View style={{ gap: esp[3] }}>
          <Secao>Como você está?</Secao>
          {janelaAberta
            ? <EscolhaStatus atual={eu_.stopped_at ? null : eu_.readiness} onEscolher={escolherStatus} />
            : <Texto suave>Você poderá marcar seu status a partir das {hora(evento.alert_at)}, quando chega o alerta.</Texto>}
          <DicaAutomatico evento={evento} status={eu_.readiness} eu={eu} />
          {saiu || eu_.readiness === 'finished'
            ? <Finalizei participante={eu_} onEnviar={(km) => mandar('finished', { km })} /> : null}
          {saiu || eu_.stopped_at
            ? <ParouNoCaminho participante={eu_} onEnviar={(nota) => mandar('stopped', { nota })} /> : null}
          {eu_.stopped_at ? <Texto estilo="legenda" suave>Voltou para o encontro? Escolha um status acima.</Texto> : null}
        </View>
      ) : null}

      {levar && eu_ && !fim && (eu_.rsvp === 'confirmed' || eu_.rsvp === 'maybe') ? (
        <View style={{ gap: esp[3] }}>
          <Secao>O que levar</Secao>
          <CartaoLista evento={id} itens={levar} />
        </View>
      ) : null}

      {!fim && !cancelado ? <CartaoPrevisao evento={evento} /> : null}

      <Participantes evento={evento} agora={agora} eu={eu} podeLembrar={podeEncerrar && !cancelado && !fim && agora < inicio} />

      <Votacoes eventoId={evento.id} inicio={evento.starts_at} eu={eu} podeVotar={!!eu_ && eu_.rsvp !== 'declined'} encerrado={fim} agora={agora} />

      <Emergencia evento={evento} minuto={Math.floor(agora / 60000)} />

      {!fim && (organizador || (podeEncerrar && (agora >= inicio || podeMarcarSaida))) ? (
        <View style={{ gap: esp[3] }}>
          <Secao>Organização</Secao>
          {podeMarcarSaida ? (
            <>
              <Texto estilo="legenda" suave>
                Com a marcação automática, a saída é avisada sozinha quando você se afasta 1 km do ponto.
              </Texto>
              <Botao titulo="Grupo saiu" Icone={Navigation} tipo="secundario" largo disabled={enviando} onPress={marcarGrupoSaiu} />
            </>
          ) : null}
          {agora < inicio ? (organizador ? (
            <>
              <Botao titulo="Editar evento" Icone={Pencil} tipo="secundario" largo
                onPress={() => router.push({ pathname: '/novo-evento', params: { editar: evento.id } })} />
              <Botao titulo="Cancelar evento" Icone={Ban} tipo="perigo" largo disabled={enviando} onPress={cancelarEvento} />
            </>
          ) : null) : (
            <>
              <Texto estilo="legenda" suave>
                Encerra sozinho 30 min depois que todos finalizarem, ou no máximo às {hora(evento.ends_at)}.
              </Texto>
              {organizador && evento.duration_minutes < 1440 ? (
                <Botao titulo="Adiar a previsão em 1 h" Icone={Plus} tipo="secundario" largo disabled={enviando} onPress={estender} />
              ) : null}
              <Botao titulo="Encerrar evento" Icone={Flag} tipo="perigo" largo disabled={enviando} onPress={() => setEncerrando(true)} />
              <FolhaEncerrar evento={evento} eu={eu} visivel={encerrando} onFechar={() => setEncerrando(false)} onEncerrar={encerrarEvento} />
            </>
          )}
        </View>
      ) : null}
    </Tela>
  );
}

/**
 * Dados de emergência de quem está no evento (migration 012). Só aparece
 * quem tem dados e permite que eu abra agora (janela, confirmação e escolha
 * da pessoa); recalcula a cada minuto e quando o evento muda.
 */
function Emergencia({ evento: e, minuto }: { evento: Evento; minuto: number }) {
  const c = useCores();
  const [ids, setIds] = useState<string[]>([]);
  const chave = e.event_participants.map((p) => p.user_id + p.rsvp).join();

  useEffect(() => {
    let vivo = true;
    supabase.rpc('list_emergency_available', { p_event: e.id }).then(({ data }) => {
      if (vivo) setIds(((data ?? []) as { user_id: string }[]).map((x) => x.user_id));
    });
    return () => { vivo = false; };
  }, [e.id, e.status, e.ends_at, chave, minuto]);

  const pessoas = e.event_participants.filter((p) => ids.includes(p.user_id));
  if (pessoas.length === 0) return null;

  function abrir(p: Participante) {
    const nome = nomeDe(p);
    Alert.alert(`Dados de emergência de ${nome.split(' ')[0]}`, `Use só se for preciso. ${nome.split(' ')[0]} recebe um aviso de que você abriu.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Abrir', onPress: () => router.push({ pathname: '/emergencia/ver', params: { evento: e.id, pessoa: p.user_id } }) },
    ]);
  }

  return (
    <View style={{ gap: esp[3] }}>
      <Secao>Emergência</Secao>
      <Lista>
        {pessoas.map((p, i) => (
          <ItemLista key={p.user_id} primeiro={i === 0} nome={nomeDe(p)} url={p.profiles?.avatar_url}
            info="Contatos e dados de saúde" onPress={() => abrir(p)}
            direita={<HeartPulse size={20} color={c.perigo} />} />
        ))}
      </Lista>
    </View>
  );
}

/**
 * Saída do grupo (022): "O grupo saiu do ponto às 06:12 · há 10 min". Quem
 * ainda não chegou vê o convite para encontrar o grupo no caminho.
 */
function FaixaGrupoSaiu({ evento: e, quando, agora, eu }: { evento: Evento; quando: string; agora: number; eu?: Participante }) {
  const c = useCores();
  const lider = e.group_departed_by ? e.event_participants.find((p) => p.user_id === e.group_departed_by) : undefined;
  const quem = e.group_departed_by
    ? `Saída de ${lider ? nomeDe(lider).split(' ')[0] : 'quem organiza'}`
    : 'Metade de quem chegou já saiu';
  const faltaChegar = !!eu && eu.rsvp === 'confirmed' && !eu.stopped_at
    && !(eu.readiness && ['arrived', 'finished', 'cannot_go'].includes(eu.readiness));
  return (
    <Cartao>
      <View accessibilityRole="summary" style={{ flexDirection: 'row', gap: esp[3], alignItems: 'flex-start' }}>
        <Navigation size={22} color={c.destaque} />
        <View style={{ flex: 1, gap: esp[1] }}>
          <Texto estilo="titulo" cor={c.destaque}>{`O grupo saiu do ponto às ${hora(quando)}`}</Texto>
          <Texto estilo="legenda" suave>{`${ha(quando, agora)} · ${quem}`}</Texto>
          {faltaChegar ? <Texto>Combine com o grupo onde encontrar no caminho.</Texto> : null}
        </View>
      </View>
    </Cartao>
  );
}

function BotaoSino({ silenciado, onPress }: { silenciado: boolean; onPress: () => void }) {
  const c = useCores();
  const Icone = silenciado ? BellOff : Bell;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={silenciado ? 'Voltar a receber avisos deste evento' : 'Silenciar avisos deste evento'}
      style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Icone size={22} color={silenciado ? c.textoSuave : c.destaque} />
    </Pressable>
  );
}

function Cabecalho({ evento: e, agora }: { evento: Evento; agora: number }) {
  const c = useCores();
  const inicio = new Date(e.starts_at).getTime();
  const falta = inicio - agora;
  const r = resumo(e, agora);
  const previsto = inicio + e.duration_minutes * 60_000;
  const temLocal = !!(e.location_name || (e.latitude != null && e.longitude != null));

  function abrirMapa(app: 'google' | 'waze') {
    const coord = e.latitude != null && e.longitude != null ? `${e.latitude},${e.longitude}` : null;
    const busca = encodeURIComponent(coord ?? e.location_name ?? '');
    const url = app === 'google'
      ? `https://www.google.com/maps/search/?api=1&query=${busca}`
      : coord ? `https://waze.com/ul?ll=${coord}&navigate=yes` : `https://waze.com/ul?q=${busca}&navigate=yes`;
    Linking.openURL(url);
  }

  return (
    <View style={{ gap: esp[3] }}>
      <Cartao style={{ borderRadius: raio.lg }}>
        <Texto estilo="legenda" suave>{dia(e.starts_at)} · {hora(e.starts_at)}</Texto>
        {e.status === 'scheduled' && falta > 0 ? (
          <View>
            <Texto estilo="contagem" cor={c.destaque} accessibilityLabel={`Começa em ${Math.ceil(falta / 60000)} minutos`}>
              {falta > 86_400_000 ? `${Math.floor(falta / 86_400_000)} d` : contagem(falta)}
            </Texto>
            <Texto estilo="legenda" suave>para começar</Texto>
          </View>
        ) : e.status === 'scheduled' && !encerrado(e, agora) ? (
          <View>
            <Texto estilo="titulo" cor={c.destaque}>Começou às {hora(e.starts_at)}</Texto>
            <Texto estilo="legenda" suave>
              {agora < previsto ? 'Término previsto' : 'O término previsto já passou'}: {hora(new Date(previsto))}
            </Texto>
          </View>
        ) : null}
        {e.location_name ? <Texto><Texto estilo="legenda" suave>Encontro: </Texto>{e.location_name}</Texto> : null}
        {e.description ? <Texto suave>{e.description}</Texto> : null}
        {temLocal ? (
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            <Botao titulo="Google Maps" tipo="secundario" compacto Icone={MapPin} onPress={() => abrirMapa('google')} />
            <Botao titulo="Waze" tipo="secundario" compacto onPress={() => abrirMapa('waze')} />
          </View>
        ) : null}
      </Cartao>
      <View accessibilityLabel="Resumo" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: esp[2], backgroundColor: c.superficieFunda, borderRadius: raio.md, padding: esp[3] }}>
        {(['unconfirmed', 'stopped', 'arrived', 'on_the_way', 'preparing', 'finished', 'pending', 'no_response', 'cannot_go'] as Situacao[])
          .filter((s) => r[s])
          .map((s) => <SeloStatus key={s} status={s} numero={r[s]} />)}
        {Object.keys(r).length === 0
          ? <Texto estilo="legenda" suave>Os status aparecem aqui a partir das {hora(e.alert_at)}.</Texto> : null}
      </View>
    </View>
  );
}

/** Situação do convite de quem não respondeu (invite_reminders, migration 025). */
type Lembrete = { user_id: string; last_sent_at: string | null; reminders: number; next_at: string | null };

function Participantes({ evento: e, agora, eu, podeLembrar }: { evento: Evento; agora: number; eu: string; podeLembrar: boolean }) {
  const fechado = encerrado(e, agora);
  // Lembrar o convite (R-27): organizador e dono/admins do grupo, antes do início
  const [lembretes, setLembretes] = useState<Record<string, Lembrete>>({});
  const [lembrando, setLembrando] = useState<string | null>(null);   // user_id, ou '*' para todos
  const pendentes = e.event_participants.filter((p) => p.rsvp === 'invited').map((p) => p.user_id).join(',');
  const [leitura, setLeitura] = useState(0);   // sobe para ler de novo depois de lembrar
  useEffect(() => {
    if (!podeLembrar || !pendentes) return;   // a lista já não usa o que ficou
    supabase.rpc('invite_reminders', { p_event: e.id }).then(({ data }) =>
      setLembretes(Object.fromEntries(((data ?? []) as Lembrete[]).map((l) => [l.user_id, l]))));
  }, [e.id, podeLembrar, pendentes, leitura]);
  const lerLembretes = () => setLeitura((n) => n + 1);

  const podeLembrarAgora = (p: Participante) => {
    const l = lembretes[p.user_id];
    return podeLembrar && !!l?.next_at && new Date(l.next_at).getTime() <= agora;
  };

  async function lembrar(p?: Participante) {
    setLembrando(p ? p.user_id : '*');
    const { data, error } = await supabase.rpc('remind_invite', { p_event: e.id, ...(p ? { p_user: p.user_id } : {}) });
    setLembrando(null);
    if (error) Alert.alert('Não deu para lembrar', mensagemDeErro(error));
    else if (!data) Alert.alert('Nenhum lembrete enviado', 'Quem ainda não respondeu foi lembrado há menos de 1 h ou já recebeu 3 lembretes.');
    else if (!p) Alert.alert('Lembrete enviado', data === 1 ? '1 pessoa recebeu o convite de novo.' : `${data} pessoas receberam o convite de novo.`);
    lerLembretes();
  }

  function lembrarTodos(n: number) {
    Alert.alert('Lembrar quem não respondeu?', n === 1 ? '1 pessoa recebe o convite de novo.' : `${n} pessoas recebem o convite de novo.`, [
      { text: 'Agora não', style: 'cancel' },
      { text: 'Lembrar', onPress: () => lembrar() },
    ]);
  }

  // Na lista "Ainda não responderam", para quem pode lembrar
  function infoConvite(p: Participante): string | undefined {
    const l = lembretes[p.user_id];
    if (!podeLembrar || !l?.last_sent_at) return undefined;
    const partes = [l.reminders > 0
      ? `${l.reminders === 1 ? 'Lembrado' : `Lembrado ${l.reminders}x`} ${ha(l.last_sent_at, agora)}`
      : `Convidado ${ha(l.last_sent_at, agora)}`];
    if (!l.next_at) partes.push('sem mais lembretes');
    else if (new Date(l.next_at).getTime() > agora) partes.push(`lembrar de novo às ${hora(l.next_at)}`);
    return partes.join(' · ');
  }
  const grupos = useMemo(() => {
    const ps = e.event_participants;
    const ordem = (p: Participante) => ORDEM.indexOf(situacaoDe(p, fechado) ?? 'pending');
    const confirmados = ps.filter((p) => p.rsvp === 'confirmed').sort((a, b) => {
      const oa = ordem(a), ob = ordem(b);
      if (oa !== ob) return oa - ob;
      return (b.readiness_updated_at ?? '').localeCompare(a.readiness_updated_at ?? '');
    });
    return [
      { titulo: 'Quem vem', lista: confirmados, comStatus: true, convite: false },
      { titulo: 'Talvez', lista: ps.filter((p) => p.rsvp === 'maybe'), comStatus: false, convite: false },
      { titulo: 'Ainda não responderam', lista: ps.filter((p) => p.rsvp === 'invited'), comStatus: false, convite: true },
      { titulo: 'Não vão', lista: ps.filter((p) => p.rsvp === 'declined'), comStatus: false, convite: false },
    ].filter((g) => g.lista.length > 0);
  }, [e.event_participants, fechado]);

  // Com o evento aberto, há quanto tempo; encerrado, a hora em que marcou
  function detalhe(p: Participante): string | undefined {
    const quando = p.stopped_at ?? p.readiness_updated_at;
    if (!quando) return undefined;
    if (p.readiness && situacaoDe(p, fechado) === 'unconfirmed') return `${STATUS[p.readiness].texto} às ${hora(quando)}`;
    const partes = [fechado ? hora(quando) : ha(quando, agora)];
    if (p.stopped_at) {
      if (p.stop_note) partes.push(p.stop_note);
    } else if (p.confirmed_by) {
      const quem = e.event_participants.find((x) => x.user_id === p.confirmed_by);
      partes.push(`confirmado por ${quem ? nomeDe(quem).split(' ')[0] : 'quem encerrou'}`);
    } else if (p.readiness_source === 'geofence') partes.push('automático');
    return partes.join(' · ');
  }

  return (
    <>
      {grupos.map((g) => (
        <View key={g.titulo} style={{ gap: esp[3] }}>
          <Secao>{`${g.titulo} · ${g.lista.length}`}</Secao>
          {g.convite && g.lista.filter(podeLembrarAgora).length > 1 ? (
            <Botao titulo="Lembrar todos" Icone={Bell} tipo="secundario" compacto carregando={lembrando === '*'}
              disabled={lembrando !== null} onPress={() => lembrarTodos(g.lista.filter(podeLembrarAgora).length)} />
          ) : null}
          <Lista>
            {g.lista.map((p, i) => (
              <ItemLista
                key={p.user_id}
                primeiro={i === 0}
                nome={p.user_id === eu ? `${nomeDe(p)} (você)` : nomeDe(p)}
                url={p.profiles?.avatar_url}
                linhas={p.stopped_at ? 5 : 2}
                info={(g.comStatus && detalhe(p)) || (g.convite && infoConvite(p))
                  || (p.user_id === e.organizer_id ? 'Organizador' : undefined)}
                direita={g.comStatus ? <Selo p={p} fechado={fechado} />
                  : g.convite && podeLembrarAgora(p) ? (
                    <Botao titulo="Lembrar" Icone={Bell} tipo="secundario" compacto carregando={lembrando === p.user_id}
                      disabled={lembrando !== null} accessibilityLabel={`Lembrar ${nomeDe(p)} do convite`} onPress={() => lembrar(p)} />
                  ) : null}
              />
            ))}
          </Lista>
        </View>
      ))}
    </>
  );
}

function Selo({ p, fechado }: { p: Participante; fechado: boolean }) {
  const s = situacaoDe(p, fechado);
  return s ? <SeloStatus status={s} /> : null;
}

async function estadoAutomatico(): Promise<'off' | 'parcial' | 'ok'> {
  if (!(await chegadaAutoLigada())) return 'off';
  return (await temPermissaoSegundoPlano()) ? 'ok' : 'parcial';
}

/** Marcação automática (P19): liga aqui mesmo e diz o que esperar neste evento. */
function DicaAutomatico({ evento, status, eu }: { evento: Evento; status: Prontidao | null; eu: string }) {
  const temPino = evento.latitude != null;
  const [estado, setEstado] = useState<'carregando' | 'off' | 'parcial' | 'ok'>('carregando');
  const [negado, setNegado] = useState(false);
  useEffect(() => {
    const ler = () => { estadoAutomatico().then(setEstado); };
    ler();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') ler(); });   // voltou das configurações
    return () => sub.remove();
  }, []);

  async function ligar() {
    const r = await ligarChegadaAuto();
    setNegado(r === 'negado');
    setEstado(await estadoAutomatico());
    // Já estava se preparando: vigia a saída a partir daqui
    if (r !== 'negado') depoisDoStatus(evento.id, eu, status === 'preparing' ? status : '').catch(() => undefined);
  }

  if (estado === 'carregando') return null;
  if (estado === 'off') {
    return (
      <View style={{ gap: esp[2], alignItems: 'flex-start' }}>
        <Texto estilo="legenda" suave>
          {temPino ? 'O app pode marcar sozinho quando você sai, chega e volta.'
            : 'O app pode marcar sozinho quando você sai e quando volta.'}
          {' Ligue antes de sair. Sua localização fica só no celular.'}
        </Texto>
        <Botao titulo="Ligar marcação automática" tipo="secundario" compacto Icone={MapPin} onPress={ligar} />
        {negado ? <Aviso texto="Sem permissão de localização. Libere nas configurações do celular." erro /> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: esp[2], alignItems: 'flex-start' }}>
      <Texto estilo="legenda" suave>
        {temPino ? 'Marcação automática ligada: saída (depois de "Me preparando"), chegada e fim.'
          : 'Marcação automática ligada para a saída e o fim. Este encontro não tem pino no mapa: marque "No ponto" ao chegar.'}
        {estado === 'parcial' ? ' Falta permitir a localização "o tempo todo"; sem isso, o app só confere quando você abre.' : ''}
      </Texto>
      {estado === 'parcial' ? <Botao titulo="Abrir configurações" tipo="secundario" compacto onPress={() => Linking.openSettings()} /> : null}
    </View>
  );
}
