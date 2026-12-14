// Criar ou alterar uma lista modelo (?id, ?nome e ?itens em JSON já preenchem).
import { useState } from 'react';
import { Alert } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../supabase';
import { mensagemDeErro } from '../../formato';
import { juntarItens } from '../../listaRegras';
import { Aviso, Botao, Campo, Secao, Tela } from '../../componentes/ui';
import { EditorItens, useEditorItens } from '../../componentes/lista';

function lerItens(json: string | undefined): string[] {
  try {
    const v: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? juntarItens([], v.filter((x) => typeof x === 'string').join('\n')) : [];
  } catch {
    return [];
  }
}

export default function EditarLista() {
  const p = useLocalSearchParams<{ id?: string; nome?: string; itens?: string }>();
  const [nome, setNome] = useState(p.nome ?? '');
  const [inicial] = useState(() => lerItens(p.itens));
  const ed = useEditorItens(inicial);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    if (!nome.trim()) return setErro('Dê um nome à lista.');
    const itens = ed.todos();
    if (itens.length === 0) return setErro('Ponha pelo menos um item.');
    setErro('');
    setSalvando(true);
    const { error } = await supabase.rpc('save_packing_template', { p_id: p.id ?? null, p_name: nome.trim(), p_items: itens });
    setSalvando(false);
    if (error) return setErro(mensagemDeErro(error));
    router.back();
  }

  function apagar() {
    Alert.alert(`Apagar "${p.nome}"?`, 'Os eventos em que você já usou esta lista não mudam.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar', style: 'destructive', onPress: async () => {
          const { error } = await supabase.rpc('delete_packing_template', { p_id: p.id });
          if (error) setErro(mensagemDeErro(error));
          else router.back();
        },
      },
    ]);
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: p.id ? 'Editar lista' : 'Nova lista' }} />
      <Campo rotulo="Nome da lista" value={nome} onChangeText={setNome} maxLength={40} placeholder="Pedal de estrada" />
      <Secao>Itens</Secao>
      <EditorItens itens={ed.itens} onItens={ed.setItens} texto={ed.texto} onTexto={ed.setTexto} maximo={60} />
      {erro ? <Aviso texto={erro} erro /> : null}
      <Botao titulo="Salvar lista" largo carregando={salvando} onPress={salvar} />
      {p.id ? <Botao titulo="Apagar lista" tipo="perigo" onPress={apagar} /> : null}
    </Tela>
  );
}
