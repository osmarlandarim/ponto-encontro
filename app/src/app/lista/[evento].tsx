// O que levar neste evento: obrigatórios do organizador e os meus itens (SPEC P16).
// Só eu vejo minha lista e o que já marquei.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ListChecks } from 'lucide-react-native';

import { supabase } from '../../supabase';
import { useMeuId } from '../../sessao';
import { encerrado, eventosGuardados, lerEvento, type Evento } from '../../eventos';
import { mensagemDeErro } from '../../formato';
import { lerModelos, marcarItem, useLista, type ListaModelo } from '../../lista';
import { MODELOS, juntarItens, progresso } from '../../listaRegras';
import { Aviso, Botao, Lista, Opcoes, Secao, Tela, Texto, type Opcao } from '../../componentes/ui';
import { LinhaItem, NovoItem } from '../../componentes/lista';
import { esp, useCores } from '../../tema';

export default function ListaDoEvento() {
  const { evento: id } = useLocalSearchParams<{ evento: string }>();
  const c = useCores();
  const eu = useMeuId();
  const { itens, erro: erroLeitura, recarregar } = useLista(id, eu);
  const [evento, setEvento] = useState<Evento | null>(null);
  const [modelos, setModelos] = useState<ListaModelo[]>([]);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [escolhendo, setEscolhendo] = useState(false);
  const [puxando, setPuxando] = useState(false);

  useEffect(() => {
    let vivo = true;
    lerEvento(id)
      .catch(async () => (await eventosGuardados(eu)).find((e) => e.id === id) ?? null)
      .then((e) => { if (vivo) setEvento(e); });
    return () => { vivo = false; };
  }, [id, eu]);

  // Ao voltar de "Minhas listas" ou de salvar esta como modelo
  useFocusEffect(useCallback(() => { lerModelos().then(setModelos).catch(() => undefined); }, []));

  if (!itens) {
    return (
      <View style={{ flex: 1, backgroundColor: c.fundo, justifyContent: 'center', padding: esp[4] }}>
        {erroLeitura ? <Aviso texto={erroLeitura} erro /> : <ActivityIndicator color={c.destaque} />}
      </View>
    );
  }

  const obrigatorios = itens.filter((i) => i.obrigatorio);
  const meus = itens.filter((i) => !i.obrigatorio);
  const { feitos, total } = progresso(itens);
  const aberto = !evento || !encerrado(evento);

  async function acrescentar(novos: string[]) {
    if (novos.length === 0) return false;
    setOcupado(true);
    setErro(''); setMsg('');
    const { data, error } = await supabase.rpc('add_packing_items', { p_event: id, p_items: novos });
    if (!error) await recarregar();
    setOcupado(false);
    if (error) { setErro(mensagemDeErro(error)); return false; }
    if (data === 0) setMsg(novos.length === 1 ? 'Esse item já está na lista.' : 'Esses itens já estão na lista.');
    return true;
  }

  async function tirar(ids: string[]) {
    setErro(''); setMsg('');
    const { error } = await supabase.rpc('remove_packing_items', { p_items: ids });
    if (error) setErro(mensagemDeErro(error));
    else await recarregar();
  }

  const opcoes: Opcao[] = [
    ...modelos.filter((m) => m.items.length > 0).map((m) => ({ texto: `${m.name} (${m.items.length})`, onPress: () => { acrescentar(m.items); } })),
    ...MODELOS.filter((m) => !modelos.some((x) => x.name.toLowerCase() === m.nome.toLowerCase()))
      .map((m) => ({ texto: `${m.nome} · modelo pronto (${m.itens.length})`, onPress: () => { acrescentar(m.itens); } })),
  ];

  return (
    <Tela semTopo refreshControl={<RefreshControl refreshing={puxando} onRefresh={async () => { setPuxando(true); await recarregar(); setPuxando(false); }} />}>
      <View style={{ gap: 2 }}>
        {evento ? <Texto estilo="subtitulo">{evento.title}</Texto> : null}
        <Texto suave accessibilityLiveRegion="polite">
          {total === 0 ? 'Sua lista está vazia. Só você vê o que está aqui.' : feitos === total ? 'Tudo separado.' : `${feitos} de ${total} separados`}
        </Texto>
      </View>
      {erro ? <Aviso texto={erro} erro />
        : erroLeitura ? <Aviso texto="Sem conexão. Pode marcar os itens: fica guardado neste celular e vai sozinho depois." /> : null}

      {obrigatorios.length > 0 ? (
        <>
          <Secao>Obrigatórios neste encontro</Secao>
          <Lista>
            {obrigatorios.map((i, n) => <LinhaItem key={i.id} item={i} primeiro={n === 0} onMarcar={(v) => marcarItem(eu, i.id, v)} />)}
          </Lista>
        </>
      ) : null}

      {meus.length > 0 ? (
        <>
          <Secao>Meus itens</Secao>
          <Lista>
            {meus.map((i, n) => (
              <LinhaItem key={i.id} item={i} primeiro={n === 0} onMarcar={(v) => marcarItem(eu, i.id, v)}
                onTirar={aberto ? () => tirar([i.id]) : undefined} />
            ))}
          </Lista>
        </>
      ) : null}

      {aberto ? (
        <>
          {msg ? <Aviso texto={msg} /> : null}
          <Botao titulo="Usar uma lista" Icone={ListChecks} largo tipo={meus.length ? 'secundario' : 'principal'} disabled={ocupado}
            onPress={() => setEscolhendo(true)} />
          <NovoItem texto={texto} onTexto={setTexto} carregando={ocupado}
            onAdicionar={async () => { if (await acrescentar(juntarItens([], texto))) setTexto(''); }} />
        </>
      ) : null}

      {meus.length > 0 ? (
        <View style={{ gap: esp[2] }}>
          <Botao titulo="Guardar como lista minha" tipo="discreto" compacto
            onPress={() => router.push({ pathname: '/listas/editar', params: { itens: JSON.stringify(itens.map((i) => i.label)) } })} />
          {aberto ? (
            <Botao titulo="Tirar todos os meus itens" tipo="discreto" compacto onPress={() => Alert.alert('Tirar todos os seus itens?',
              'Os obrigatórios continuam. Suas listas guardadas não mudam.', [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Tirar todos', style: 'destructive', onPress: () => tirar(meus.map((i) => i.id)) },
              ])} />
          ) : null}
        </View>
      ) : null}

      <Opcoes visivel={escolhendo} titulo="Usar uma lista" descricao="Os itens entram na lista deste evento. O que já está nela não repete."
        opcoes={[...opcoes, { texto: 'Editar minhas listas', onPress: () => router.push('/listas') }]} onFechar={() => setEscolhendo(false)} />
    </Tela>
  );
}
