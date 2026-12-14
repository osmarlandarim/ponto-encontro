// T8 · Painel do evento: contagem, resumo, meu status e a lista em tempo real.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Pressable, RefreshControl, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Ban, Bell, BellOff, Flag, HeartPulse, MapPin, Navigation, Pencil, Plus, Share2 } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { comMeuStatus, encerrado, eventosGuardados, lerEvento, nomeDe, resumo, type Evento, type Participante } from '../../eventos';
import { contagem, dia, ha, hora, mensagemDeErro } from '../../formato';
import { enviarPendentes, enviarStatus, useFila } from '../../fila';
import { ORDEM, type Escolhivel, type Prontidao, type Rsvp } from '../../status';
import { Aviso, Botao, Campo, Cartao, ItemLista, Lista, Secao, Tela, Texto, Vazio } from '../../componentes/ui';
import { compartilharConvite } from '../../convite';
import { EscolhaStatus, SeloStatus } from '../../componentes/status';
import { CartaoLista, confirmarObrigatorios, confirmarSaida } from '../../componentes/lista';
import { Votacoes } from '../../componentes/votacoes';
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

  // Sem esperar a rede: a cópia guardada no celular
  useEffect(() => {
    eventosGuardados(eu).then((g) => {
      const e = g.find((x) => x.id === id);
      if (e) setEvento((atual) => atual ?? e);
    });
  }, [id, eu]);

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
    const canal = supabase.channel(`evento:${id}`)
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
  async function mandar(s: Prontidao, extra?: { km?: number | null; atrasado?: boolean }) {
    if (!evento || !eu_) return;
    trocarMeu({
      readiness: s, readiness_updated_at: new Date().toISOString(), readiness_source: 'user',
      distance_km: s === 'finished' ? extra?.km ?? eu_.distance_km : null,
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

  function encerrarEvento() {
    if (!evento) return;
    Alert.alert('Encerrar o evento?', 'O painel fica só para leitura e ninguém muda mais o status.', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Encerrar', style: 'destructive', onPress: () => acao(() => supabase.rpc('finish_event', { p_event: evento.id })) },
    ]);
  }

  // Estende a duração em 1 h (máximo de 24 h no banco)
  function estender() {
    if (!evento) return;
    acao(() => supabase.rpc('update_event', {
      p_event: evento.id, p_patch: { duration_minutes: Math.min(1440, evento.duration_minutes + 60) },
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
  const depoisDoPrazo = agora >= new Date(evento.timeout_at).getTime();
  const saiuAtrasado = !fim && !!eu_ && depoisDoPrazo
    && !(eu_.rsvp === 'confirmed' && eu_.readiness && ['on_the_way', 'arrived', 'finished'].includes(eu_.readiness));
  const obrigatorios = (levar ?? []).filter((i) => i.obrigatorio).map((i) => i.label);
  const janelaAberta = !fim && (agora >= new Date(evento.alert_at).getTime() || !!eu_?.readiness);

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
        : fim ? <Aviso texto={`Evento encerrado. O painel fica só para leitura.`} />
        : null}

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
            ? <EscolhaStatus atual={eu_.readiness} onEscolher={escolherStatus} />
            : <Texto suave>Você poderá marcar seu status a partir das {hora(evento.alert_at)}, quando chega o alerta.</Texto>}
          <DicaAutomatico evento={evento} status={eu_.readiness} eu={eu} />
          {janelaAberta && eu_.readiness && ['on_the_way', 'arrived', 'finished'].includes(eu_.readiness)
            ? <Finalizei participante={eu_} enviando={enviando}
                onEnviar={(km) => mandar('finished', { km })} />
            : null}
        </View>
      ) : null}

      {levar && eu_ && !fim && (eu_.rsvp === 'confirmed' || eu_.rsvp === 'maybe') ? (
        <View style={{ gap: esp[3] }}>
          <Secao>O que levar</Secao>
          <CartaoLista evento={id} itens={levar} />
        </View>
      ) : null}

      <Participantes evento={evento} agora={agora} eu={eu} />

      <Votacoes eventoId={evento.id} inicio={evento.starts_at} eu={eu} podeVotar={!!eu_ && eu_.rsvp !== 'declined'} encerrado={fim} agora={agora} />

      <Emergencia evento={evento} minuto={Math.floor(agora / 60000)} />

      {organizador && !fim ? (
        <View style={{ gap: esp[3] }}>
          <Secao>Organização</Secao>
          {agora < inicio ? (
            <>
              <Botao titulo="Editar evento" Icone={Pencil} tipo="secundario" largo
                onPress={() => router.push({ pathname: '/novo-evento', params: { editar: evento.id } })} />
              <Botao titulo="Cancelar evento" Icone={Ban} tipo="perigo" largo disabled={enviando} onPress={cancelarEvento} />
            </>
          ) : (
            <>
              <Texto estilo="legenda" suave>
                Termina às {hora(evento.ends_at)}{evento.end_mode === 'manual' ? ' se você não encerrar antes' : ''}.
              </Texto>
              {evento.duration_minutes < 1440 ? (
                <Botao titulo="Estender 1 h" Icone={Plus} tipo="secundario" largo disabled={enviando} onPress={estender} />
              ) : null}
              <Botao titulo="Encerrar evento" Icone={Flag} tipo="perigo" largo disabled={enviando} onPress={encerrarEvento} />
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

/** "Finalizei" (R-ST3), com a distância opcional. Reenviar corrige o km. */
function Finalizei({ participante: p, enviando, onEnviar }: {
  participante: Participante; enviando: boolean; onEnviar: (km: number | null) => void;
}) {
  const feito = p.readiness === 'finished';
  const [aberto, setAberto] = useState(false);
  const [km, setKm] = useState(p.distance_km != null ? String(p.distance_km).replace('.', ',') : '');
  const valor = km.trim() ? Number(km.replace(',', '.')) : null;
  const invalido = valor !== null && (!Number.isFinite(valor) || valor <= 0 || valor > 500);

  if (!aberto) {
    return feito ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        <SeloStatus status="finished" texto={p.distance_km != null ? `Finalizei · ${String(p.distance_km).replace('.', ',')} km` : 'Finalizei'} />
        <Botao titulo={p.distance_km != null ? 'Corrigir km' : 'Informar km'} tipo="discreto" compacto onPress={() => setAberto(true)} />
      </View>
    ) : <Botao titulo="Finalizei" tipo="secundario" largo onPress={() => setAberto(true)} />;
  }
  return (
    <Cartao>
      <View style={{ gap: esp[3] }}>
        <Campo rotulo="Distância em km (opcional)" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="42,5"
          ajuda={invalido ? 'Digite um número entre 0 e 500.' : undefined} />
        <View style={{ flexDirection: 'row', gap: esp[2] }}>
          <View style={{ flex: 1 }}><Botao titulo="Voltar" tipo="secundario" largo onPress={() => setAberto(false)} /></View>
          <View style={{ flex: 1 }}>
            <Botao titulo={feito ? 'Salvar' : 'Finalizei'} largo carregando={enviando} disabled={invalido}
              onPress={() => { onEnviar(valor); setAberto(false); }} />
          </View>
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
  const r = resumo(e);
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
          <Texto estilo="titulo" cor={c.destaque}>Começou às {hora(e.starts_at)}</Texto>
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
        {(['arrived', 'on_the_way', 'preparing', 'pending', 'no_response', 'cannot_go'] as Prontidao[])
          .filter((s) => r[s])
          .map((s) => <SeloStatus key={s} status={s} numero={r[s]} />)}
        {Object.keys(r).length === 0
          ? <Texto estilo="legenda" suave>Os status aparecem aqui a partir das {hora(e.alert_at)}.</Texto> : null}
      </View>
    </View>
  );
}

function Participantes({ evento: e, agora, eu }: { evento: Evento; agora: number; eu: string }) {
  const grupos = useMemo(() => {
    const ps = e.event_participants;
    const confirmados = ps.filter((p) => p.rsvp === 'confirmed').sort((a, b) => {
      const oa = ORDEM.indexOf(a.readiness ?? 'pending'), ob = ORDEM.indexOf(b.readiness ?? 'pending');
      if (oa !== ob) return oa - ob;
      return (b.readiness_updated_at ?? '').localeCompare(a.readiness_updated_at ?? '');
    });
    return [
      { titulo: 'Quem vem', lista: confirmados, comStatus: true },
      { titulo: 'Talvez', lista: ps.filter((p) => p.rsvp === 'maybe'), comStatus: false },
      { titulo: 'Ainda não responderam', lista: ps.filter((p) => p.rsvp === 'invited'), comStatus: false },
      { titulo: 'Não vão', lista: ps.filter((p) => p.rsvp === 'declined'), comStatus: false },
    ].filter((g) => g.lista.length > 0);
  }, [e.event_participants]);

  return (
    <>
      {grupos.map((g) => (
        <View key={g.titulo} style={{ gap: esp[3] }}>
          <Secao>{`${g.titulo} · ${g.lista.length}`}</Secao>
          <Lista>
            {g.lista.map((p, i) => (
              <ItemLista
                key={p.user_id}
                primeiro={i === 0}
                nome={p.user_id === eu ? `${nomeDe(p)} (você)` : nomeDe(p)}
                url={p.profiles?.avatar_url}
                info={g.comStatus && p.readiness_updated_at
                  ? ha(p.readiness_updated_at, agora) + (p.readiness_source === 'geofence' ? ' · automático' : '')
                  : p.user_id === e.organizer_id ? 'Organizador' : undefined}
                direita={g.comStatus && p.readiness ? <SeloStatus status={p.readiness} /> : null}
              />
            ))}
          </Lista>
        </View>
      ))}
    </>
  );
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
