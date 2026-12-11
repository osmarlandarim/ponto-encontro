// Meus dados de emergência (Perfil). Contatos e, se a pessoa quiser, dados de
// saúde. Ela escolhe quem pode abrir durante um evento (migration 012) e vê
// quem já abriu.
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { Plus, Trash2, X } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { dia, hora, mensagemDeErro } from '../../formato';
import { Aviso, Botao, Campo, Chip, ItemLista, Lista, Secao, Tela, Texto } from '../../componentes/ui';
import { esp } from '../../tema';
import {
  COMPARTILHAR, TIPOS_SANGUINEOS, type Compartilhar, type Contato, type DadosEmergencia,
} from '../../emergencia';

interface Acesso { viewer_name: string; viewer_avatar_url: string | null; event_title: string; viewed_at: string }

const VAZIO: Contato = { name: '', phone: '', relation: '' };

export default function MeusDadosDeEmergencia() {
  const eu = useMeuId();
  const [contatos, setContatos] = useState<Contato[]>([{ ...VAZIO }]);
  const [sangue, setSangue] = useState<string | null>(null);
  const [alergias, setAlergias] = useState('');
  const [remedios, setRemedios] = useState('');
  const [plano, setPlano] = useState('');
  const [obs, setObs] = useState('');
  const [quem, setQuem] = useState<Compartilhar>('confirmed');
  const [tem, setTem] = useState(false);
  const [acessos, setAcessos] = useState<Acesso[]>([]);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    const [d, a] = await Promise.all([
      supabase.from('emergency_info').select('*').eq('user_id', eu).maybeSingle(),
      supabase.rpc('list_emergency_access', { p_limit: 30 }),
    ]);
    const dados = d.data as DadosEmergencia | null;
    setTem(!!dados);
    if (dados) {
      setContatos(dados.contacts.length ? dados.contacts.map((x) => ({ relation: '', ...x })) : [{ ...VAZIO }]);
      setSangue(dados.blood_type);
      setAlergias(dados.allergies ?? '');
      setRemedios(dados.medications ?? '');
      setPlano(dados.health_plan ?? '');
      setObs(dados.notes ?? '');
      setQuem(dados.share_with);
    }
    setAcessos((a.data ?? []) as Acesso[]);
  }, [eu]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  function mudarContato(i: number, campo: keyof Contato, valor: string) {
    setContatos((cs) => cs.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
  }

  // Linha toda vazia é ignorada; linha pela metade é erro
  const preenchidos = contatos.filter((x) => x.name.trim() || x.phone.trim());
  const incompleto = preenchidos.some((x) => !x.name.trim() || x.phone.replace(/\D/g, '').length < 8);

  async function salvar() {
    setMsg(null);
    if (incompleto) return setMsg({ texto: 'Cada contato precisa de nome e telefone com DDD.', erro: true });
    setSalvando(true);
    const { error } = await supabase.rpc('set_emergency_info', {
      p_contacts: preenchidos.map((x) => ({ name: x.name.trim(), phone: x.phone.trim(), relation: x.relation?.trim() || undefined })),
      p_blood_type: sangue,
      p_allergies: alergias,
      p_medications: remedios,
      p_health_plan: plano,
      p_notes: obs,
      p_share_with: quem,
    });
    setSalvando(false);
    if (error) return setMsg({ texto: mensagemDeErro(error), erro: true });
    setMsg({ texto: 'Dados de emergência salvos.' });
    carregar();
  }

  function apagar() {
    Alert.alert('Apagar seus dados de emergência?', 'Os contatos, os dados de saúde e o registro de quem abriu serão apagados.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar', style: 'destructive', onPress: async () => {
          const { error } = await supabase.rpc('delete_emergency_info');
          if (error) return setMsg({ texto: mensagemDeErro(error), erro: true });
          setContatos([{ ...VAZIO }]); setSangue(null); setAlergias(''); setRemedios(''); setPlano(''); setObs('');
          setQuem('confirmed'); setTem(false); setAcessos([]);
          setMsg({ texto: 'Dados apagados.' });
        },
      },
    ]);
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Dados de emergência' }} />
      <Texto suave>
        Se algo acontecer durante um encontro, quem estiver com você pode ver para quem ligar e o que precisa saber.
        Tudo é opcional. Os dados só ficam visíveis do alerta até 2 h depois do fim do evento, e você recebe um aviso quando alguém abre.
      </Texto>

      <Secao>Contatos</Secao>
      {contatos.map((x, i) => (
        <View key={i} style={{ gap: esp[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Texto estilo="rotulo">{`Contato ${i + 1}`}</Texto>
            {contatos.length > 1 ? (
              <Botao titulo="Remover" Icone={X} compacto tipo="discreto"
                onPress={() => setContatos((cs) => cs.filter((_, j) => j !== i))} />
            ) : null}
          </View>
          <Campo rotulo="Nome" value={x.name} onChangeText={(v) => mudarContato(i, 'name', v)} maxLength={60} placeholder="Maria Silva" />
          <Campo rotulo="Telefone" value={x.phone} onChangeText={(v) => mudarContato(i, 'phone', v)} maxLength={20}
            keyboardType="phone-pad" placeholder="(11) 99999-0000" />
          <Campo rotulo="Parentesco (opcional)" value={x.relation ?? ''} onChangeText={(v) => mudarContato(i, 'relation', v)} maxLength={30} placeholder="Mãe" />
        </View>
      ))}
      {contatos.length < 3 ? (
        <Botao titulo="Adicionar contato" Icone={Plus} tipo="secundario" onPress={() => setContatos((cs) => [...cs, { ...VAZIO }])} />
      ) : null}

      <Secao>Saúde (opcional)</Secao>
      <Texto estilo="rotulo">Tipo sanguíneo</Texto>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {TIPOS_SANGUINEOS.map((t) => (
          <Chip key={t} texto={t} selecionado={sangue === t} onPress={() => setSangue(sangue === t ? null : t)} />
        ))}
      </View>
      <Campo rotulo="Alergias" value={alergias} onChangeText={setAlergias} maxLength={500} multiline placeholder="Ex.: dipirona, picada de abelha" />
      <Campo rotulo="Remédios de uso contínuo" value={remedios} onChangeText={setRemedios} maxLength={500} multiline />
      <Campo rotulo="Plano de saúde" value={plano} onChangeText={setPlano} maxLength={200} placeholder="Nome do plano e número da carteirinha" />
      <Campo rotulo="Observações" value={obs} onChangeText={setObs} maxLength={500} multiline placeholder="Ex.: diabético, usa marca-passo" />

      <Secao>Quem pode ver durante um evento</Secao>
      <View style={{ gap: esp[2] }}>
        {COMPARTILHAR.map((o) => (
          <Chip key={o.valor} texto={o.texto} selecionado={quem === o.valor} onPress={() => setQuem(o.valor)} />
        ))}
      </View>
      <Texto estilo="legenda" suave>{COMPARTILHAR.find((o) => o.valor === quem)?.descricao}</Texto>

      {msg ? <Aviso texto={msg.texto} erro={msg.erro} /> : null}
      <Botao titulo="Salvar" largo carregando={salvando} onPress={salvar} />
      {tem ? <Botao titulo="Apagar meus dados de emergência" Icone={Trash2} tipo="perigo" largo onPress={apagar} /> : null}

      {tem ? (
        <>
          <Secao>Quem abriu</Secao>
          {acessos.length === 0 ? <Texto suave>Ninguém abriu seus dados ainda.</Texto> : (
            <Lista>
              {acessos.map((a, i) => (
                <ItemLista key={`${a.viewed_at}-${i}`} primeiro={i === 0} nome={a.viewer_name} url={a.viewer_avatar_url}
                  info={`${a.event_title} · ${dia(a.viewed_at)} às ${hora(a.viewed_at)}`} />
              ))}
            </Lista>
          )}
        </>
      ) : null}
    </Tela>
  );
}
