// Dados de emergência de alguém do evento (painel → Emergência).
// Abrir registra o acesso e avisa a pessoa (get_emergency_info, migration 012).
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Phone } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { mensagemDeErro } from '../../formato';
import { Botao, Cartao, Secao, Tela, Texto, Vazio } from '../../componentes/ui';
import { esp, useCores } from '../../tema';
import { telefoneParaLigar, type Contato } from '../../emergencia';

interface Dados {
  display_name: string; contacts: Contato[]; blood_type: string | null; allergies: string | null;
  medications: string | null; health_plan: string | null; notes: string | null;
}

export default function VerEmergencia() {
  const { evento, pessoa } = useLocalSearchParams<{ evento: string; pessoa: string }>();
  const c = useCores();
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_emergency_info', { p_event: evento, p_user: pessoa }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) { setErro(mensagemDeErro(error)); setDados(null); return; }
      setDados(((data ?? []) as Dados[])[0] ?? null);
    });
    return () => { vivo = false; };
  }, [evento, pessoa]);

  if (dados === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center' }}><ActivityIndicator color={c.destaque} /></View>;
  }
  if (dados === null) {
    return (
      <Tela semTopo>
        <Stack.Screen options={{ title: 'Emergência' }} />
        <Vazio texto={erro || 'Os dados de emergência não estão disponíveis.'} />
      </Tela>
    );
  }

  const saude: [string, string | null][] = [
    ['Tipo sanguíneo', dados.blood_type],
    ['Alergias', dados.allergies],
    ['Remédios de uso contínuo', dados.medications],
    ['Plano de saúde', dados.health_plan],
    ['Observações', dados.notes],
  ];
  const comSaude = saude.filter(([, v]) => v);

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: dados.display_name }} />
      <Texto suave>Em caso de emergência grave, ligue primeiro para o SAMU (192) ou os Bombeiros (193).</Texto>
      <View style={{ flexDirection: 'row', gap: esp[2] }}>
        <View style={{ flex: 1 }}><Botao titulo="SAMU 192" Icone={Phone} tipo="perigo" largo onPress={() => Linking.openURL('tel:192')} /></View>
        <View style={{ flex: 1 }}><Botao titulo="Bombeiros 193" Icone={Phone} tipo="perigo" largo onPress={() => Linking.openURL('tel:193')} /></View>
      </View>

      {dados.contacts.length > 0 ? (
        <>
          <Secao>Contatos de emergência</Secao>
          {dados.contacts.map((ct, i) => (
            <Cartao key={i}>
              <View style={{ gap: esp[2] }}>
                <Texto estilo="subtitulo">{ct.name}{ct.relation ? ` · ${ct.relation}` : ''}</Texto>
                <Texto suave>{ct.phone}</Texto>
                <Botao titulo={`Ligar para ${ct.name.split(' ')[0]}`} Icone={Phone} largo
                  onPress={() => Linking.openURL(`tel:${telefoneParaLigar(ct.phone)}`)} />
              </View>
            </Cartao>
          ))}
        </>
      ) : null}

      {comSaude.length > 0 ? (
        <>
          <Secao>Saúde</Secao>
          <Cartao>
            <View style={{ gap: esp[3] }}>
              {comSaude.map(([rotulo, valor]) => (
                <View key={rotulo} style={{ gap: 2 }}>
                  <Texto estilo="legenda" suave>{rotulo}</Texto>
                  <Texto>{valor}</Texto>
                </View>
              ))}
            </View>
          </Cartao>
        </>
      ) : null}

      <Texto estilo="legenda" suave>{`${dados.display_name.split(' ')[0]} foi avisado de que você abriu estes dados.`}</Texto>
    </Tela>
  );
}
