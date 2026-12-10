// Prova de conceito do push (SPEC 15.4): login, token, evento de teste e os
// 3 botões da notificação gravando o status sem abrir o app.
// As telas de verdade (seção 12) vêm depois, com Expo Router.
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, AppState, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/supabase';
import {
  apresentarProntidao, configurarNotificacoes, desregistrarToken, extrairDadosDoPush, lerRegistro,
  registrarToken, responderAcao,
  type Registro,
} from './src/notificacoes';

const NOMES: Record<string, string> = {
  pending: 'Aguardando resposta', preparing: 'Me preparando', on_the_way: 'A caminho',
  arrived: 'No ponto', cannot_go: 'Não vou', no_response: 'Sem resposta', finished: 'Finalizei',
};

interface Linha {
  readiness: string | null;
  readiness_updated_at: string | null;
  events: { id: string; title: string; starts_at: string; alert_at: string; timeout_at: string; status: string };
}

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Botao({ titulo, onPress, desativado }: { titulo: string; onPress: () => void; desativado?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={desativado}
      style={({ pressed }) => [estilos.botao, (pressed || desativado) && { opacity: 0.6 }]}
    >
      <Text style={estilos.botaoTexto}>{titulo}</Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ login
function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function entrar(criar: boolean) {
    setOcupado(true);
    setMsg('');
    const { error } = criar
      ? await supabase.auth.signUp({ email: email.trim(), password: senha })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setOcupado(false);
    if (error) setMsg(error.message);
    else if (criar) setMsg('Conta criada. Abra o e-mail de confirmação e depois toque em Entrar.');
  }

  return (
    <View style={estilos.secao}>
      <Text style={estilos.titulo}>Ponto · teste de push</Text>
      <TextInput style={estilos.campo} placeholder="E-mail" autoCapitalize="none"
        keyboardType="email-address" value={email} onChangeText={setEmail} />
      <TextInput style={estilos.campo} placeholder="Senha (mínimo 8)" secureTextEntry
        value={senha} onChangeText={setSenha} />
      <Botao titulo="Entrar" onPress={() => entrar(false)} desativado={ocupado} />
      <Botao titulo="Criar conta" onPress={() => entrar(true)} desativado={ocupado} />
      {!!msg && <Text style={estilos.aviso}>{msg}</Text>}
    </View>
  );
}

// ------------------------------------------------------------------ teste
function Teste({ sessao }: { sessao: Session }) {
  const [token, setToken] = useState<string | null>(null);
  const [erroToken, setErroToken] = useState('');
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [registro, setRegistro] = useState<Registro[]>([]);
  const [msg, setMsg] = useState('');
  const [carregando, setCarregando] = useState(false);

  const atualizar = useCallback(async () => {
    setCarregando(true);
    const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
    const { data, error } = await supabase
      .from('event_participants')
      .select('readiness, readiness_updated_at, events!inner(id, title, starts_at, alert_at, timeout_at, status)')
      .eq('user_id', sessao.user.id)
      .gte('events.starts_at', desde);
    if (error) setMsg(error.message);
    else {
      const lista = (data ?? []) as unknown as Linha[];
      lista.sort((a, b) => b.events.starts_at.localeCompare(a.events.starts_at));
      setLinhas(lista);
    }
    setRegistro(await lerRegistro());
    setCarregando(false);
  }, [sessao.user.id]);

  const pegarToken = useCallback(async () => {
    setErroToken('');
    try {
      setToken(await registrarToken());
    } catch (e) {
      setErroToken(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    pegarToken();
    atualizar();
    // Atualiza ao voltar para o app e a cada 10 s com ele aberto
    const sub = AppState.addEventListener('change', (s) => s === 'active' && atualizar());
    const intervalo = setInterval(atualizar, 10_000);
    return () => { sub.remove(); clearInterval(intervalo); };
  }, [pegarToken, atualizar]);

  async function criarEvento() {
    setMsg('');
    // Começa em 11 min, alerta 5 min antes (daqui ~6 min), prazo de 5 min
    const { data, error } = await supabase.rpc('create_event', {
      p_title: 'Teste de push',
      p_starts_at: new Date(Date.now() + 11 * 60_000).toISOString(),
      p_alert_lead_minutes: 5,
      p_response_timeout_minutes: 5,
    });
    if (error) setMsg(error.message);
    else setMsg(`Evento criado. O push chega por volta de ${hhmm((data as { alert_at: string }).alert_at)}. Pode fechar o app.`);
    atualizar();
  }

  async function sair() {
    await desregistrarToken(token);
    await supabase.auth.signOut();
  }

  return (
    <ScrollView contentContainerStyle={estilos.secao}
      refreshControl={<RefreshControl refreshing={carregando} onRefresh={atualizar} />}>
      <Text style={estilos.titulo}>Ponto · teste de push</Text>
      <Text style={estilos.pequeno}>{sessao.user.email}</Text>

      <Text style={estilos.subtitulo}>Notificações</Text>
      {token
        ? <Text style={estilos.pequeno} selectable>Token registrado: {token}</Text>
        : <Text style={estilos.aviso}>{erroToken || 'Registrando…'}</Text>}
      {!token && <Botao titulo="Tentar de novo" onPress={pegarToken} />}

      <Text style={estilos.subtitulo}>Teste</Text>
      <Botao titulo="Criar evento de teste" onPress={criarEvento} />
      {!!msg && <Text style={estilos.aviso}>{msg}</Text>}

      <Text style={estilos.subtitulo}>Meus eventos (status no servidor)</Text>
      {linhas.length === 0 && <Text style={estilos.pequeno}>Nenhum evento nas últimas 6 horas.</Text>}
      {linhas.map((l) => (
        <View key={l.events.id} style={estilos.cartao}>
          <Text style={estilos.negrito}>{l.events.title} · {hhmm(l.events.starts_at)}</Text>
          <Text style={estilos.pequeno}>Alerta {hhmm(l.events.alert_at)} · prazo {hhmm(l.events.timeout_at)}</Text>
          <Text>
            {l.readiness ? NOMES[l.readiness] ?? l.readiness : 'Antes do alerta'}
            {l.readiness_updated_at ? ` (às ${hhmm(l.readiness_updated_at)})` : ''}
          </Text>
        </View>
      ))}

      <Text style={estilos.subtitulo}>Toques nos botões (neste aparelho)</Text>
      {registro.length === 0 && <Text style={estilos.pequeno}>Nenhum ainda.</Text>}
      {registro.map((r) => (
        <Text key={r.quando} style={estilos.pequeno}>
          {hhmm(r.quando)} · {NOMES[r.acao] ?? r.acao} · {r.origem === 'tarefa' ? 'app fechado/segundo plano' : 'app aberto'} · {r.ms} ms · {r.resultado}
        </Text>
      ))}

      <View style={{ height: 16 }} />
      <Botao titulo="Sair" onPress={sair} />
    </ScrollView>
  );
}

// ------------------------------------------------------------------ app
export default function App() {
  const [sessao, setSessao] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    configurarNotificacoes();
    supabase.auth.getSession().then(({ data }) => setSessao(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSessao(s));

    // Renova o token de acesso só com o app em primeiro plano
    const estado = AppState.addEventListener('change', (s) => {
      if (s === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    });

    // Toque em botão com o app aberto. Em segundo plano no Android quem
    // trata é a tarefa (src/tarefaNotificacao.ts); aqui evita tratar duas vezes.
    const resposta = Notifications.addNotificationResponseReceivedListener((r) => {
      if (Platform.OS === 'android' && AppState.currentState !== 'active') return;
      responderAcao(r, 'app');
    });

    // Push só com dados com o app aberto: mostra a notificação com os botões
    const recebida = Notifications.addNotificationReceivedListener((n) => {
      apresentarProntidao(extrairDadosDoPush(n), 'app');
    });

    return () => {
      sub.subscription.unsubscribe(); estado.remove(); resposta.remove(); recebida.remove();
    };
  }, []);

  return (
    <View style={estilos.tela}>
      {sessao === undefined ? <ActivityIndicator style={{ marginTop: 64 }} />
        : sessao ? <Teste sessao={sessao} /> : <Login />}
      <StatusBar style="auto" />
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: '#fff', paddingTop: 32 },
  secao: { padding: 20, gap: 10 },
  titulo: { fontSize: 22, fontWeight: '700' },
  subtitulo: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  negrito: { fontWeight: '600' },
  pequeno: { fontSize: 13, color: '#555' },
  aviso: { fontSize: 14, color: '#8a4b00' },
  campo: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, fontSize: 16 },
  botao: { backgroundColor: '#1f5f8b', borderRadius: 8, padding: 14, alignItems: 'center', minHeight: 44 },
  botaoTexto: { color: '#fff', fontSize: 16, fontWeight: '600' },
  cartao: { borderWidth: 1, borderColor: '#e2e2e2', borderRadius: 8, padding: 12, gap: 4 },
});
