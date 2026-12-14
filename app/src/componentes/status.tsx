// Selo de status e a escolha dos 4 status (design system: SeloStatus, EscolhaStatus).
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { ESCOLHIVEIS, STATUS, type Escolhivel, type Prontidao, type Situacao } from '../status';
import { esp, raio, useCores } from '../tema';
import { Texto } from './ui';

/** Selo com ícone + texto. Com `numero`, mostra o número no lugar do texto (faixa de resumo). */
export function SeloStatus({ status, numero, texto }: { status: Situacao; numero?: number; texto?: string }) {
  const c = useCores();
  const s = STATUS[status];
  const cor = s.cor(c);
  return (
    <View
      accessible
      accessibilityLabel={numero !== undefined ? `${s.texto}: ${numero}` : texto ?? s.texto}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: esp[1], alignSelf: 'flex-start',
        paddingVertical: s.tracejado ? 2.5 : 4, paddingLeft: s.tracejado ? 6.5 : 8, paddingRight: s.tracejado ? 8.5 : 10,
        borderRadius: raio.pilula, backgroundColor: s.fundo(c),
        borderWidth: s.tracejado ? 1.5 : 0, borderStyle: 'dashed', borderColor: cor,
      }}
    >
      <s.Icone size={16} color={cor} strokeWidth={2} />
      <Texto estilo="legenda" cor={cor} style={{ fontFamily: 'Figtree_600SemiBold' }}>
        {numero !== undefined ? String(numero) : texto ?? s.texto}
      </Texto>
    </View>
  );
}

/** Grade 2×2 com os 4 status. Tocar grava na hora; o atual fica marcado. */
export function EscolhaStatus({
  atual, onEscolher, desativado,
}: { atual: Prontidao | null; onEscolher: (s: Escolhivel) => void; desativado?: boolean }) {
  const c = useCores();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Como você está?"
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: esp[2] }}>
      {ESCOLHIVEIS.map((id) => {
        const s = STATUS[id];
        const marcado = atual === id;
        const cor = s.cor(c);
        return (
          <Pressable
            key={id}
            disabled={desativado}
            onPress={() => onEscolher(id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: marcado, disabled: !!desativado }}
            accessibilityLabel={s.texto}
            style={({ pressed }) => ({
              flexBasis: '48%', flexGrow: 1, minHeight: 64, borderRadius: raio.md,
              borderWidth: marcado ? 2.5 : 1.5, borderColor: marcado ? cor : c.borda,
              backgroundColor: marcado ? s.fundo(c) : c.superficie,
              flexDirection: 'row', alignItems: 'center', gap: esp[2],
              paddingHorizontal: marcado ? esp[3] - 1 : esp[3], opacity: desativado ? 0.45 : pressed ? 0.75 : 1,
            })}
          >
            <s.Icone size={24} color={cor} strokeWidth={2} />
            <Texto estilo="rotulo" cor={marcado ? cor : c.texto} style={{ flex: 1 }}>{s.texto}</Texto>
            {marcado ? <Check size={20} color={cor} strokeWidth={2.5} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
