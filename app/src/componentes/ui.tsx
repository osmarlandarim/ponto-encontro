// Componentes base do padrão visual (design system "Ponto").
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ActivityIndicator, Image, Keyboard, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, View, useWindowDimensions,
  type PressableProps, type ScrollViewInstance, type ScrollViewProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useIsFocused } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LucideIcon } from 'lucide-react-native';
import { esp, fonte, raio, tamanho, tipografia, useCores, type EstiloTexto } from '../tema';

// ------------------------------------------------------------------ Texto
export function Texto({
  estilo = 'corpo', suave, cor, style, ...resto
}: TextProps & { estilo?: EstiloTexto; suave?: boolean; cor?: string }) {
  const c = useCores();
  return (
    <Text
      {...resto}
      style={[tipografia[estilo] as TextStyle, { color: cor ?? (suave ? c.textoSuave : c.texto) }, style]}
    />
  );
}

// ------------------------------------------------------------------ Tela
/** Largura máxima do conteúdo em telas grandes (dp). */
export const LARGURA_MAXIMA = 640;

/**
 * No Android o app ocupa a tela toda e o teclado abre por cima. Devolve quanto
 * ele cobre da rolagem e traz o campo em uso para a parte visível.
 */
function useTeclado(rolagem: RefObject<ScrollViewInstance | null>, posicao: RefObject<number>): number {
  const [coberto, setCoberto] = useState(0);
  const topo = useRef(0);   // onde o teclado começa
  const naFrente = useIsFocused();   // as telas de baixo na pilha não se mexem
  useEffect(() => {
    if (Platform.OS !== 'android' || !naFrente) return;
    const abriu = Keyboard.addListener('keyboardDidShow', (e) => {
      topo.current = e.endCoordinates.screenY;
      rolagem.current?.getNativeScrollRef()?.measureInWindow((_x, y, _l, altura) => {
        setCoberto((antes) => Math.max(0, y + altura + antes - topo.current));
      });
    });
    const fechou = Keyboard.addListener('keyboardDidHide', () => setCoberto(0));
    return () => { abriu.remove(); fechou.remove(); setCoberto(0); };
  }, [rolagem, naFrente]);

  useEffect(() => {
    if (coberto === 0) return;
    const t = setTimeout(() => {
      TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, y, _l, altura) => {
        // Folga para a ajuda e o botão logo abaixo do campo
        const falta = y + altura + 96 - topo.current;
        if (falta > 0) rolagem.current?.scrollTo({ y: posicao.current + falta });
      });
    }, 50);
    return () => clearTimeout(t);
  }, [coberto, rolagem, posicao]);
  return coberto;
}

/** Tela rolável com o fundo do tema e as margens padrão. */
export function Tela({
  children, titulo, semTopo, contentContainerStyle, ...resto
}: ScrollViewProps & { titulo?: string; semTopo?: boolean }) {
  const c = useCores();
  const margem = useSafeAreaInsets();
  const rolagem = useRef<ScrollViewInstance>(null);
  const posicao = useRef(0);
  const teclado = useTeclado(rolagem, posicao);
  return (
    <ScrollView
      {...resto}
      ref={rolagem}
      onScroll={(e) => { posicao.current = e.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={32}
      style={{ flex: 1, backgroundColor: c.fundo, marginBottom: teclado }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        {
          padding: esp[4], paddingTop: semTopo ? esp[4] : margem.top + esp[4], paddingBottom: esp[8] * 3, gap: esp[4],
          // Deitado, o recorte da câmera fica na lateral
          paddingLeft: Math.max(esp[4], margem.left), paddingRight: Math.max(esp[4], margem.right),
          // Fold aberto e tablet: uma coluna centralizada, sem esticar cartões e botões
          width: '100%', maxWidth: LARGURA_MAXIMA, alignSelf: 'center',
        },
        contentContainerStyle,
      ]}
    >
      {titulo ? <Texto estilo="display" accessibilityRole="header">{titulo}</Texto> : null}
      {children}
    </ScrollView>
  );
}

/** Título de seção em caixa alta pequena ("HOJE", "QUEM VEM"). */
export function Secao({ children }: { children: ReactNode }) {
  return (
    <Texto estilo="legenda" suave accessibilityRole="header"
      style={{ fontFamily: fonte.negrito, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: esp[2] }}>
      {children}
    </Texto>
  );
}

// ------------------------------------------------------------------ Botão
type TipoBotao = 'principal' | 'secundario' | 'discreto' | 'perigo';

// Um ícone do Lucide ou outro com as mesmas props (ex.: LogoGoogle)
type IconeDeBotao = LucideIcon | ((p: { size?: number; color?: string; strokeWidth?: number }) => ReactNode);

export function Botao({
  titulo, tipo = 'principal', Icone, carregando, largo, compacto, disabled, style, ...resto
}: PressableProps & {
  titulo: string; tipo?: TipoBotao; Icone?: IconeDeBotao; carregando?: boolean; largo?: boolean; compacto?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useCores();
  const cores = {
    principal: { fundo: c.destaque, texto: c.sobreDestaque, borda: 'transparent' },
    secundario: { fundo: c.superficie, texto: c.texto, borda: c.bordaForte },
    discreto: { fundo: 'transparent', texto: c.destaque, borda: 'transparent' },
    perigo: { fundo: 'transparent', texto: c.perigo, borda: c.perigo },
  }[tipo];
  const inativo = disabled || carregando;
  return (
    <Pressable
      {...resto}
      disabled={inativo}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inativo, busy: !!carregando }}
      hitSlop={compacto ? 4 : undefined}
      style={({ pressed }) => [
        {
          minHeight: compacto ? 40 : tamanho.toqueMin, paddingHorizontal: esp[4], borderRadius: raio.md,
          borderWidth: 1.5, borderColor: cores.borda, backgroundColor: cores.fundo,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: esp[2],
          alignSelf: largo ? 'stretch' : 'flex-start', opacity: inativo ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {carregando ? <ActivityIndicator color={cores.texto} size="small" />
        : Icone ? <Icone size={tamanho.icone} color={cores.texto} strokeWidth={2} /> : null}
      <Texto estilo="rotulo" cor={cores.texto}>{titulo}</Texto>
    </Pressable>
  );
}

// ------------------------------------------------------------------ Campo
export function Campo({
  rotulo, erro, ajuda, style, ...resto
}: TextInputProps & { rotulo: string; erro?: string; ajuda?: string }) {
  const c = useCores();
  return (
    <View style={{ gap: 6 }}>
      <Texto estilo="rotulo">{rotulo}</Texto>
      <TextInput
        {...resto}
        accessibilityLabel={rotulo}
        placeholderTextColor={c.textoSuave}
        style={[
          tipografia.corpo, {
            color: c.texto, backgroundColor: c.superficie, borderWidth: 1.5,
            borderColor: erro ? c.perigo : c.bordaForte, borderRadius: raio.sm,
            minHeight: tamanho.toqueMin, paddingHorizontal: esp[3], paddingVertical: esp[2],
          },
          style,
        ]}
      />
      {erro || ajuda ? <Texto estilo="legenda" cor={erro ? c.perigo : c.textoSuave}>{erro ?? ajuda}</Texto> : null}
    </View>
  );
}

/** Campo que parece um Campo, mas abre algo ao tocar (data, hora). */
export function CampoToque({ rotulo, valor, onPress }: { rotulo: string; valor: string; onPress: () => void }) {
  const c = useCores();
  return (
    <View style={{ gap: 6, flex: 1 }}>
      <Texto estilo="rotulo">{rotulo}</Texto>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${rotulo}: ${valor}`}
        style={{
          backgroundColor: c.superficie, borderWidth: 1.5, borderColor: c.bordaForte, borderRadius: raio.sm,
          minHeight: tamanho.toqueMin, paddingHorizontal: esp[3], justifyContent: 'center',
        }}
      >
        <Texto>{valor}</Texto>
      </Pressable>
    </View>
  );
}

// ------------------------------------------------------------------ Avatar
// Só palavras que começam com letra contam: "Ana Souza (você)" vira "AS", não "A(".
// Sem nenhuma (ex.: "+ 3"), usa o texto como veio.
const ehLetra = (ch: string) => ch.toLowerCase() !== ch.toUpperCase();
export function iniciais(nome: string): string {
  const todas = nome.trim().split(/\s+/).filter(Boolean);
  const comLetra = todas.filter((p) => ehLetra(p[0]));
  const partes = comLetra.length ? comLetra : todas;
  const a = partes[0]?.[0] ?? '?';
  const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (a + b).toUpperCase();
}

export function Avatar({ nome, url, pequeno, lado = pequeno ? 28 : tamanho.avatar }: {
  nome: string; url?: string | null; pequeno?: boolean; lado?: number;
}) {
  const c = useCores();
  return (
    <View style={{
      width: lado, height: lado, borderRadius: lado / 2, backgroundColor: c.superficieFunda,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <Text allowFontScaling={false} style={{ fontFamily: fonte.semi, fontSize: pequeno ? 12 : Math.round(lado * 0.375), color: c.texto }}>
        {iniciais(nome)}
      </Text>
      {/* Por cima: se a foto não carregar (sem internet), ficam as iniciais */}
      {url ? <Image source={{ uri: url }} accessibilityIgnoresInvertColors
        style={{ position: 'absolute', width: lado, height: lado, borderRadius: lado / 2 }} /> : null}
    </View>
  );
}

// ------------------------------------------------------------------ Chip
export function Chip({
  texto, selecionado, onPress, Icone, avatar,
}: {
  texto: string; selecionado: boolean; onPress: () => void; Icone?: LucideIcon;
  avatar?: { nome: string; url?: string | null };
}) {
  const c = useCores();
  const cor = selecionado ? c.destaqueTexto : c.texto;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selecionado }}
      style={({ pressed }) => ({
        minHeight: 40, borderRadius: raio.pilula, borderWidth: 1.5,
        borderColor: selecionado ? c.destaque : c.bordaForte,
        backgroundColor: selecionado ? c.destaqueSuave : c.superficie,
        paddingLeft: avatar ? 6 : esp[4], paddingRight: avatar ? esp[3] : esp[4],
        flexDirection: 'row', alignItems: 'center', gap: esp[2], opacity: pressed ? 0.75 : 1,
      })}
    >
      {avatar ? <Avatar nome={avatar.nome} url={avatar.url} pequeno /> : null}
      {Icone ? <Icone size={tamanho.icone} color={cor} /> : null}
      <Texto estilo="rotulo" cor={cor}>{texto}</Texto>
    </Pressable>
  );
}

// ------------------------------------------------------------------ Cartão e lista
export function Cartao({ children, style, onPress, onLongPress, accessibilityHint }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void; accessibilityHint?: string;
}) {
  const c = useCores();
  const base: ViewStyle = {
    backgroundColor: c.superficie, borderWidth: 1, borderColor: c.borda, borderRadius: raio.md, padding: esp[4], gap: esp[3],
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityHint={accessibilityHint}
      style={({ pressed }) => [base, { opacity: pressed ? 0.8 : 1 }, style]}>
      {children}
    </Pressable>
  );
}

export function Lista({ children }: { children: ReactNode }) {
  const c = useCores();
  return (
    <View style={{ backgroundColor: c.superficie, borderWidth: 1, borderColor: c.borda, borderRadius: raio.md, overflow: 'hidden' }}>
      {children}
    </View>
  );
}

export function ItemLista({
  primeiro, nome, url, info, linhas = 1, direita, onPress,
}: {
  primeiro?: boolean; nome: string; url?: string | null; info?: string; linhas?: number; direita?: ReactNode; onPress?: () => void;
}) {
  const c = useCores();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: esp[3], minHeight: 64,
        paddingVertical: esp[3], paddingHorizontal: esp[4],
        borderTopWidth: primeiro ? 0 : 1, borderTopColor: c.borda, opacity: pressed ? 0.75 : 1,
      })}
    >
      <Avatar nome={nome} url={url} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Texto estilo="subtitulo" numberOfLines={1}>{nome}</Texto>
        {info ? <Texto estilo="legenda" suave numberOfLines={linhas}>{info}</Texto> : null}
      </View>
      {direita}
    </Pressable>
  );
}

/** Mensagem curta de aviso ou erro. */
export function Aviso({ texto, erro }: { texto: string; erro?: boolean }) {
  const c = useCores();
  return <Texto estilo="legenda" cor={erro ? c.perigo : c.textoSuave} accessibilityLiveRegion="polite">{texto}</Texto>;
}

export function Vazio({ texto }: { texto: string }) {
  const c = useCores();
  return (
    <View style={{ padding: esp[6], borderRadius: raio.md, backgroundColor: c.superficieFunda, alignItems: 'center' }}>
      <Texto suave style={{ textAlign: 'center' }}>{texto}</Texto>
    </View>
  );
}

/** Chave liga/desliga com rótulo e explicação. A linha toda é tocável (48 px no mínimo). */
export function Chave({
  rotulo, descricao, valor, onTrocar, desabilitada,
}: {
  rotulo: string; descricao?: string; valor: boolean; onTrocar: (v: boolean) => void; desabilitada?: boolean;
}) {
  const c = useCores();
  return (
    <Pressable
      disabled={desabilitada}
      onPress={() => onTrocar(!valor)}
      accessibilityRole="switch"
      accessibilityState={{ checked: valor, disabled: desabilitada }}
      accessibilityLabel={rotulo}
      style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3], minHeight: tamanho.toqueMin, opacity: desabilitada ? 0.5 : 1 }}
    >
      <View style={{ flex: 1 }}>
        <Texto estilo="subtitulo">{rotulo}</Texto>
        {descricao ? <Texto estilo="legenda" suave>{descricao}</Texto> : null}
      </View>
      <Switch
        value={valor}
        onValueChange={onTrocar}
        disabled={desabilitada}
        trackColor={{ false: c.bordaForte, true: c.destaque }}
        thumbColor={c.superficie}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

// ------------------------------------------------------------------ Opções
export interface Opcao { texto: string; perigo?: boolean; onPress: () => void }

/** Folha de opções que sobe de baixo (o Alert do Android aceita só 3 botões). */
export function Opcoes({ visivel, titulo, descricao, opcoes, onFechar }: {
  visivel: boolean; titulo?: string; descricao?: string; opcoes: Opcao[]; onFechar: () => void;
}) {
  const c = useCores();
  const margem = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar} statusBarTranslucent navigationBarTranslucent>
      <Pressable onPress={onFechar} accessibilityLabel="Fechar" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{
          backgroundColor: c.superficie, borderTopLeftRadius: raio.lg, borderTopRightRadius: raio.lg,
          paddingTop: esp[4], paddingBottom: margem.bottom + esp[3], paddingHorizontal: esp[2],
          width: '100%', maxWidth: LARGURA_MAXIMA, alignSelf: 'center',
        }}>
          {titulo ? <Texto estilo="subtitulo" accessibilityRole="header" style={{ paddingHorizontal: esp[3] }}>{titulo}</Texto> : null}
          {descricao ? <Texto estilo="legenda" suave style={{ paddingHorizontal: esp[3], marginTop: esp[1] }}>{descricao}</Texto> : null}
          <ScrollView style={{ marginTop: esp[2], maxHeight: height * 0.6 }}>
            {[...opcoes, { texto: 'Cancelar', onPress: () => undefined } as Opcao].map((o, i) => (
              <Pressable key={i} accessibilityRole="button"
                onPress={() => { onFechar(); o.onPress(); }}
                style={({ pressed }) => ({
                  minHeight: tamanho.toqueMin, justifyContent: 'center', paddingHorizontal: esp[3],
                  borderRadius: raio.sm, backgroundColor: pressed ? c.superficieFunda : 'transparent',
                })}>
                <Texto estilo="rotulo" cor={o.perigo ? c.perigo : o.texto === 'Cancelar' ? c.textoSuave : c.texto}>{o.texto}</Texto>
              </Pressable>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
