// Peças da lista do que levar (SPEC P16): linha para marcar, editor de itens
// (listas modelo e obrigatórios do evento) e o cartão do painel.
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Backpack, Check, Plus, X } from 'lucide-react-native';
import { avisoDeSaida, enumerar, juntarItens, progresso, type ItemLevar } from '../listaRegras';
import { esp, raio, tamanho, useCores } from '../tema';
import { Botao, Campo, Cartao, Texto } from './ui';

/** Item com caixa de marcar; a linha toda é tocável. */
export function LinhaItem({ item, primeiro, onMarcar, onTirar }: {
  item: ItemLevar; primeiro?: boolean; onMarcar: (v: boolean) => void; onTirar?: () => void;
}) {
  const c = useCores();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: primeiro ? 0 : 1, borderTopColor: c.borda }}>
      <Pressable
        onPress={() => onMarcar(!item.marcado)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.marcado }}
        accessibilityLabel={item.obrigatorio ? `${item.label}, obrigatório` : item.label}
        style={({ pressed }) => ({
          flex: 1, flexDirection: 'row', alignItems: 'center', gap: esp[3], minHeight: 56,
          paddingVertical: esp[2], paddingHorizontal: esp[4], opacity: pressed ? 0.7 : 1,
        })}
      >
        <View style={{
          width: 26, height: 26, borderRadius: raio.sm, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
          borderColor: item.marcado ? c.destaque : c.bordaForte, backgroundColor: item.marcado ? c.destaque : 'transparent',
        }}>
          {item.marcado ? <Check size={18} color={c.sobreDestaque} strokeWidth={3} /> : null}
        </View>
        <Texto suave={item.marcado} style={{ flex: 1, textDecorationLine: item.marcado ? 'line-through' : 'none' }}>{item.label}</Texto>
      </Pressable>
      {onTirar ? <BotaoTirar label={item.label} onPress={onTirar} /> : null}
    </View>
  );
}

function BotaoTirar({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useCores();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Tirar ${label}`}
      style={({ pressed }) => ({ width: tamanho.toqueMin, height: tamanho.toqueMin, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <X size={20} color={c.textoSuave} />
    </Pressable>
  );
}

/**
 * Monta uma lista de itens. O que está digitado e ainda não entrou fica em
 * `texto`, com quem usa: ao salvar, junte com juntarItens para não perder.
 */
export function EditorItens({ itens, onItens, texto, onTexto, sugestoes = [], maximo }: {
  itens: string[]; onItens: (v: string[]) => void; texto: string; onTexto: (v: string) => void;
  sugestoes?: string[]; maximo: number;
}) {
  const c = useCores();
  const livres = sugestoes.filter((s) => !itens.some((i) => i.toLowerCase() === s.toLowerCase()));
  const cheio = itens.length >= maximo;

  function adicionar() {
    onItens(juntarItens(itens, texto));
    onTexto('');
  }

  return (
    <View style={{ gap: esp[3] }}>
      {itens.length > 0 ? (
        <View style={{ backgroundColor: c.superficie, borderWidth: 1, borderColor: c.borda, borderRadius: raio.md }}>
          {itens.map((i, n) => (
            <View key={i} style={{
              flexDirection: 'row', alignItems: 'center', paddingLeft: esp[4], borderTopWidth: n ? 1 : 0, borderTopColor: c.borda,
            }}>
              <Texto style={{ flex: 1, paddingVertical: esp[2] }}>{i}</Texto>
              <BotaoTirar label={i} onPress={() => onItens(itens.filter((x) => x !== i))} />
            </View>
          ))}
        </View>
      ) : null}
      {cheio ? <Texto estilo="legenda" suave>{`Máximo de ${maximo} itens.`}</Texto> : (
        <NovoItem texto={texto} onTexto={onTexto} onAdicionar={adicionar} />
      )}
      {livres.length > 0 && !cheio ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: esp[2] }}>
          {livres.map((s) => (
            <Botao key={s} titulo={s} Icone={Plus} tipo="secundario" compacto accessibilityLabel={`Adicionar ${s}`}
              onPress={() => onItens(juntarItens(itens, s))} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Campo com "Adicionar". Aceita vários de uma vez, separados por vírgula. */
export function NovoItem({ texto, onTexto, onAdicionar, carregando }: {
  texto: string; onTexto: (v: string) => void; onAdicionar: () => void; carregando?: boolean;
}) {
  return (
    <View style={{ gap: esp[2] }}>
      <Campo rotulo="Novo item" value={texto} onChangeText={onTexto} placeholder="Luvas, óculos, GPS"
        ajuda="Para pôr vários de uma vez, separe com vírgula."
        onSubmitEditing={() => { if (texto.trim()) onAdicionar(); }} submitBehavior="submit" returnKeyType="done" />
      <Botao titulo="Adicionar" Icone={Plus} tipo="secundario" compacto carregando={carregando} disabled={!texto.trim()} onPress={onAdicionar} />
    </View>
  );
}

/** Painel: andamento da minha lista e atalho para ela. */
export function CartaoLista({ evento, itens }: { evento: string; itens: ItemLevar[] }) {
  const c = useCores();
  const { feitos, total } = progresso(itens);
  const faltam = itens.filter((i) => i.obrigatorio && !i.marcado).map((i) => i.label);
  const abrir = () => router.push({ pathname: '/lista/[evento]', params: { evento } });

  if (total === 0) {
    return (
      <View style={{ gap: esp[2], alignItems: 'flex-start' }}>
        <Texto suave>Monte sua lista para não esquecer nada. Só você vê.</Texto>
        <Botao titulo="Montar lista" Icone={Backpack} tipo="secundario" compacto onPress={abrir} />
      </View>
    );
  }
  return (
    <Cartao onPress={abrir} accessibilityHint="Abre a lista do que levar">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        <Backpack size={22} color={c.destaque} />
        <Texto estilo="subtitulo" style={{ flex: 1 }}>{feitos === total ? 'Tudo separado' : `${feitos} de ${total} separados`}</Texto>
        <Texto estilo="rotulo" cor={c.destaque}>Abrir</Texto>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.superficieFunda, overflow: 'hidden' }}>
        <View style={{ height: 6, width: `${(feitos / total) * 100}%`, backgroundColor: c.destaque }} />
      </View>
      {faltam.length > 0 ? (
        <Texto estilo="legenda" cor={c.perigo}>{`Obrigatório e ainda não marcado: ${enumerar(faltam)}`}</Texto>
      ) : null}
    </Cartao>
  );
}

/** "Para participar é obrigatório levar" antes de confirmar. Devolve false se a pessoa voltou. */
export function confirmarObrigatorios(itens: string[]): Promise<boolean> {
  if (itens.length === 0) return Promise.resolve(true);
  return new Promise((pronto) => {
    Alert.alert('Para participar é obrigatório levar', itens.map((i) => `• ${i}`).join('\n'), [
      { text: 'Voltar', style: 'cancel', onPress: () => pronto(false) },
      { text: 'Vou levar, confirmar', onPress: () => pronto(true) },
    ], { cancelable: true, onDismiss: () => pronto(false) });
  });
}

/** Antes de "A caminho": lembra o que falta. Nunca impede de sair. */
export function confirmarSaida(evento: string, itens: ItemLevar[]): Promise<boolean> {
  const aviso = avisoDeSaida(itens);
  if (!aviso) return Promise.resolve(true);
  return new Promise((pronto) => {
    Alert.alert(aviso.titulo, aviso.texto, [
      { text: 'Voltar', style: 'cancel', onPress: () => pronto(false) },
      { text: 'Ver lista', onPress: () => { pronto(false); router.push({ pathname: '/lista/[evento]', params: { evento } }); } },
      { text: 'Sair mesmo assim', onPress: () => pronto(true) },
    ], { cancelable: true, onDismiss: () => pronto(false) });
  });
}

/** Texto digitado no editor de itens que ainda não virou item. */
export function useEditorItens(inicial: string[] = []) {
  const [itens, setItens] = useState(inicial);
  const [texto, setTexto] = useState('');
  return { itens, setItens, texto, setTexto, todos: () => juntarItens(itens, texto) };
}
