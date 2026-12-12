// Raiz: fontes, tema, sessão, notificações e a pilha de telas.
import { useEffect } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { Stack, router } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import * as Notifications from 'expo-notifications';
import { useFonts, Figtree_400Regular, Figtree_600SemiBold, Figtree_700Bold } from '@expo-google-fonts/figtree';
import { ProvedorSessao, useSessao } from '../sessao';
import { useOrientacao } from '../orientacao';
import { pegarConvitePendente } from '../convite';
import { conferirAoAbrir } from '../chegadaAutomatica';
import { verificarAtualizacoes } from '../atualizacao';
import { supabase } from '../supabase';
import { fonte, useCores } from '../tema';
import {
  apresentarDoPush, configurarNotificacoes, extrairDadosDoPush, registrarToken, responderAcao,
} from '../notificacoes';

SplashScreen.preventAutoHideAsync();

export default function Raiz() {
  const [fontes, erroFontes] = useFonts({ Figtree_400Regular, Figtree_600SemiBold, Figtree_700Bold });
  const pronto = fontes || !!erroFontes;
  useOrientacao();

  useEffect(() => {
    configurarNotificacoes();
  }, []);

  if (!pronto) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ProvedorSessao>
        <Navegacao />
      </ProvedorSessao>
    </GestureHandlerRootView>
  );
}

function Navegacao() {
  const sessao = useSessao();
  const c = useCores();
  const logado = !!sessao;

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.fundo);
  }, [c.fundo]);

  useEffect(() => {
    if (sessao !== undefined) SplashScreen.hideAsync();
  }, [sessao]);

  // Com login: registra o token de push (silencioso; o Perfil mostra se falhar).
  useEffect(() => {
    if (!logado) return;
    registrarToken().catch(() => undefined);
    // Abriu um convite (evento ou grupo) antes de entrar: volta para ele
    const link = pegarConvitePendente();
    if (link) router.push({ pathname: link.tipo === 'grupo' ? '/grupo/[codigo]' : link.tipo === 'amigo' ? '/amigo/[codigo]' : '/convite/[codigo]', params: { codigo: link.codigo } });
  }, [logado]);

  useEffect(() => {
    if (!logado) return;
    // Toque na notificação: botão grava o status; corpo abre o painel do evento.
    const abrir = (r: Notifications.NotificationResponse) => {
      if (r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const dados = extrairDadosDoPush(r.notification);
      const evento = typeof dados.event_id === 'string' && dados.event_id ? dados.event_id : null;
      const grupo = typeof dados.group_id === 'string' && dados.group_id ? dados.group_id : null;
      if (dados.kind === 'emergency_view') router.push('/emergencia');
      else if (evento) router.push({ pathname: '/evento/[id]', params: { id: evento } });
      else if (grupo) router.push({ pathname: '/grupos/[id]', params: { id: grupo } });
    };
    const ultima = Notifications.getLastNotificationResponse();
    if (ultima) abrir(ultima);

    const resposta = Notifications.addNotificationResponseReceivedListener((r) => {
      // Em segundo plano no Android quem trata os botões é a tarefa (src/tarefaNotificacao.ts).
      if (r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
        if (Platform.OS === 'android' && AppState.currentState !== 'active') return;
        responderAcao(r, 'app');
        return;
      }
      abrir(r);
    });
    // Push só com dados com o app aberto: mostra a notificação (com botões, se tiver).
    const recebida = Notifications.addNotificationReceivedListener((n) => {
      apresentarDoPush(extrairDadosDoPush(n), 'app');
    });
    return () => { resposta.remove(); recebida.remove(); };
  }, [logado]);

  // Versão nova (APK ou código pelo EAS Update): ao abrir e ao voltar para o app.
  useEffect(() => {
    verificarAtualizacoes();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') verificarAtualizacoes(); });
    return () => sub.remove();
  }, []);

  // Chegada e fim automáticos (SPEC P19): ao abrir o app, confere a posição.
  const eu = sessao?.user.id;
  useEffect(() => {
    if (!eu) return;
    let rodando = false;
    const conferir = async () => {
      if (rodando) return;
      rodando = true;
      try {
        for (const p of await conferirAoAbrir(eu)) perguntarFim(p.eventoId, p.titulo);
      } catch { /* sem posição ou sem rede: tenta na próxima vez */ }
      rodando = false;
    };
    conferir();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') conferir(); });
    return () => sub.remove();
  }, [eu]);

  if (sessao === undefined) return null;

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.fundo },
          headerTintColor: c.destaque,
          headerTitleStyle: { fontFamily: fonte.semi, color: c.texto },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: c.fundo },
        }}
      >
        <Stack.Protected guard={logado}>
          <Stack.Screen name="(abas)" options={{ headerShown: false }} />
          <Stack.Screen name="evento/[id]" options={{ title: '' }} />
          <Stack.Screen name="grupos/[id]" options={{ title: 'Grupo' }} />
          <Stack.Screen name="votacao/nova" options={{ presentation: 'modal', title: 'Nova votação' }} />
          <Stack.Screen name="emergencia/index" options={{ title: 'Dados de emergência' }} />
          <Stack.Screen name="emergencia/ver" options={{ title: 'Emergência' }} />
          <Stack.Screen name="novo-evento" options={{ presentation: 'modal', title: 'Novo evento' }} />
        </Stack.Protected>
        <Stack.Protected guard={!logado}>
          <Stack.Screen name="entrar" options={{ headerShown: false }} />
        </Stack.Protected>
        {/* Com ou sem login: quem não entrou vê o convite e entra para responder */}
        <Stack.Screen name="convite/[codigo]" options={{ title: 'Convite' }} />
        <Stack.Screen name="grupo/[codigo]" options={{ title: 'Convite de grupo' }} />
        <Stack.Screen name="amigo/[codigo]" options={{ title: 'Amizade' }} />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}

/** Voltou ao lugar de saída, mas a saída não foi vista (app fechado): pergunta. */
function perguntarFim(eventoId: string, titulo: string) {
  Alert.alert(`Finalizou ${titulo}?`, 'Parece que você voltou para o lugar de onde saiu.', [
    { text: 'Agora não', style: 'cancel' },
    {
      text: 'Finalizar', onPress: async () => {
        await supabase.rpc('set_readiness', { p_event: eventoId, p_status: 'finished' });
        router.push({ pathname: '/evento/[id]', params: { id: eventoId } });
      },
    },
  ]);
}
