// Criar votação num evento já criado (painel → Criar votação). SPEC P17.
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../supabase';
import { mensagemDeErro } from '../../formato';
import { Aviso, Botao, Tela } from '../../componentes/ui';
import { FormVotacao, argumentosDaVotacao, novoRascunho, prazosPossiveis } from '../../componentes/formVotacao';
import { useCores } from '../../tema';

export default function NovaVotacao() {
  const { evento } = useLocalSearchParams<{ evento: string }>();
  const c = useCores();
  const [inicio, setInicio] = useState<Date | null>(null);
  const [rascunho, setRascunho] = useState(novoRascunho);
  const [agora] = useState(() => Date.now());
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vivo = true;
    supabase.from('events').select('starts_at').eq('id', evento).single().then(({ data }) => {
      if (vivo && data) setInicio(new Date(data.starts_at as string));
    });
    return () => { vivo = false; };
  }, [evento]);

  if (!inicio) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }

  async function criar() {
    setErro('');
    const r = argumentosDaVotacao(rascunho, inicio!, agora);
    if ('erro' in r) return setErro(r.erro);
    setEnviando(true);
    const { error } = await supabase.rpc('create_poll', { p_event: evento, ...r.args });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    router.back();
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Nova votação' }} />
      <FormVotacao valor={rascunho} onChange={setRascunho} inicio={inicio} agora={agora} />
      {erro ? <Aviso texto={erro} erro /> : null}
      <Botao titulo="Criar votação" largo carregando={enviando} disabled={prazosPossiveis(inicio, agora).length === 0} onPress={criar} />
    </Tela>
  );
}
