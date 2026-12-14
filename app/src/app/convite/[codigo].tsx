// T7 · Convite recebido por link (ponto://convite/<codigo>).
// Fica fora do login: quem não entrou vê o evento e entra para responder;
// o código fica guardado e a tela volta depois do login (_layout.tsx).
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Backpack, CalendarClock, MapPin } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useSessao } from '../../sessao';
import { guardarConvitePendente } from '../../convite';
import { data, hora, mensagemDeErro } from '../../formato';
import type { Rsvp } from '../../status';
import { Aviso, Avatar, Botao, Cartao, Tela, Texto, Vazio } from '../../componentes/ui';
import { confirmarObrigatorios } from '../../componentes/lista';
import { esp, useCores } from '../../tema';

interface Convite {
  event_id: string | null;
  title: string;
  description: string | null;
  starts_at: string;
  location_name: string | null;
  organizer_name: string;
  organizer_avatar_url: string | null;
  is_cancelled: boolean;
  is_past: boolean;
  is_ended: boolean;
  my_rsvp: Rsvp | null;
  required_items?: string[];   // obrigatório levar (P16)
}

export default function ConviteRecebido() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const c = useCores();
  const sessao = useSessao();
  const logado = !!sessao;
  const [convite, setConvite] = useState<Convite | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState<Rsvp | null>(null);

  // Recarrega ao entrar na conta: my_rsvp e event_id dependem de quem pergunta
  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_invite', { p_invite_code: codigo }).then(({ data: linhas, error }) => {
      if (!vivo) return;
      if (error) {
        setConvite(null);
        setErro(mensagemDeErro(error));
        return;
      }
      const cv = ((linhas ?? []) as Convite[])[0] ?? null;
      setConvite(cv);
      // Já participa: vai direto ao painel
      if (cv?.event_id && cv.my_rsvp) router.replace({ pathname: '/evento/[id]', params: { id: cv.event_id } });
    });
    return () => { vivo = false; };
  }, [codigo, logado]);

  async function responder(r: Rsvp) {
    if (r === 'confirmed' && !(await confirmarObrigatorios(convite?.required_items ?? []))) return;
    setEnviando(r);
    setErro('');
    const { data: evento, error } = await supabase.rpc('join_event', { p_invite_code: codigo, p_rsvp: r });
    setEnviando(null);
    if (error) return setErro(mensagemDeErro(error));
    router.replace({ pathname: '/evento/[id]', params: { id: evento as string } });
  }

  function entrar() {
    guardarConvitePendente({ tipo: 'convite', codigo });
    router.replace('/entrar');
  }

  if (convite === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Convite' }} />
      {convite === null ? <Vazio texto={erro || 'Convite não encontrado. Confira se o link veio completo.'} /> : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
            <Avatar nome={convite.organizer_name} url={convite.organizer_avatar_url} />
            <Texto suave style={{ flex: 1 }}>{convite.organizer_name} convidou você</Texto>
          </View>

          <Cartao>
            <View style={{ gap: esp[3] }}>
              <Texto estilo="titulo">{convite.title}</Texto>
              <Linha Icone={CalendarClock} texto={`${data(convite.starts_at)} às ${hora(convite.starts_at)}`} />
              {convite.location_name ? <Linha Icone={MapPin} texto={`Encontro: ${convite.location_name}`} /> : null}
              {convite.description ? <Texto suave>{convite.description}</Texto> : null}
              {convite.required_items?.length ? <Linha Icone={Backpack} texto={`Obrigatório levar: ${convite.required_items.join(', ')}`} /> : null}
            </View>
          </Cartao>

          {erro ? <Aviso texto={erro} erro /> : null}

          {convite.is_cancelled ? <Aviso texto="Este evento foi cancelado pelo organizador." erro />
            : convite.is_ended ? <Aviso texto="Este evento já terminou." />
            : convite.is_past ? <Aviso texto="Este evento já começou e não aceita mais respostas." />
            : !logado ? (
              <View style={{ gap: esp[3] }}>
                <Texto suave>Entre ou crie sua conta para responder. Depois você volta para este convite.</Texto>
                <Botao titulo="Entrar para responder" largo onPress={entrar} />
              </View>
            ) : (
              <View style={{ gap: esp[3] }}>
                <Texto estilo="subtitulo">Você vai?</Texto>
                <Botao titulo="Vou" largo carregando={enviando === 'confirmed'} disabled={!!enviando} onPress={() => responder('confirmed')} />
                <View style={{ flexDirection: 'row', gap: esp[2] }}>
                  <View style={{ flex: 1 }}>
                    <Botao titulo="Talvez" tipo="secundario" largo carregando={enviando === 'maybe'} disabled={!!enviando} onPress={() => responder('maybe')} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Botao titulo="Não vou" tipo="secundario" largo carregando={enviando === 'declined'} disabled={!!enviando} onPress={() => responder('declined')} />
                  </View>
                </View>
              </View>
            )}
        </>
      )}
    </Tela>
  );
}

function Linha({ Icone, texto }: { Icone: typeof MapPin; texto: string }) {
  const c = useCores();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[2] }}>
      <Icone size={18} color={c.textoSuave} />
      <Texto style={{ flex: 1 }}>{texto}</Texto>
    </View>
  );
}
