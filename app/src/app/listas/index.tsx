// Minhas listas do que levar, para usar em qualquer evento (SPEC P16).
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, Plus } from 'lucide-react-native';
import { mensagemDeErro } from '../../formato';
import { lerModelos, type ListaModelo } from '../../lista';
import { MODELOS } from '../../listaRegras';
import { Aviso, Botao, Lista, Secao, Tela, Texto } from '../../componentes/ui';
import { esp, useCores } from '../../tema';

export default function MinhasListas() {
  const c = useCores();
  const [listas, setListas] = useState<ListaModelo[] | null>(null);
  const [erro, setErro] = useState('');

  useFocusEffect(useCallback(() => {
    lerModelos().then((l) => { setListas(l); setErro(''); }).catch((e) => setErro(mensagemDeErro(e)));
  }, []));

  return (
    <Tela semTopo>
      <Texto suave>Monte uma vez e use em qualquer encontro. As marcações valem só para cada evento, e só você vê suas listas.</Texto>
      {erro ? <Aviso texto={erro} erro /> : null}
      {!listas && !erro ? <ActivityIndicator color={c.destaque} /> : null}
      {listas && listas.length > 0 ? (
        <Lista>
          {listas.map((l, i) => (
            <Linha key={l.id} primeiro={i === 0} nome={l.name} itens={l.items}
              onPress={() => router.push({ pathname: '/listas/editar', params: { id: l.id, nome: l.name, itens: JSON.stringify(l.items) } })} />
          ))}
        </Lista>
      ) : null}
      <Botao titulo="Nova lista" Icone={Plus} onPress={() => router.push('/listas/editar')} />

      <Secao>Começar de um modelo</Secao>
      <Lista>
        {MODELOS.map((m, i) => (
          <Linha key={m.nome} primeiro={i === 0} nome={m.nome} itens={m.itens}
            onPress={() => router.push({ pathname: '/listas/editar', params: { nome: m.nome, itens: JSON.stringify(m.itens) } })} />
        ))}
      </Lista>
    </Tela>
  );
}

function Linha({ primeiro, nome, itens, onPress }: { primeiro: boolean; nome: string; itens: string[]; onPress: () => void }) {
  const c = useCores();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({
      flexDirection: 'row', alignItems: 'center', gap: esp[3], minHeight: 64, paddingVertical: esp[3], paddingHorizontal: esp[4],
      borderTopWidth: primeiro ? 0 : 1, borderTopColor: c.borda, opacity: pressed ? 0.75 : 1,
    })}>
      <View style={{ flex: 1 }}>
        <Texto estilo="subtitulo" numberOfLines={1}>{nome}</Texto>
        <Texto estilo="legenda" suave numberOfLines={1}>{itens.length ? `${itens.length} · ${itens.join(', ')}` : 'Sem itens'}</Texto>
      </View>
      <ChevronRight size={20} color={c.textoSuave} />
    </Pressable>
  );
}
