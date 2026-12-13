// Tokens do padrão visual do Ponto (design system "Ponto", project/tokens.json).
// Mudou lá? Mude aqui: os nomes são os mesmos.

export const cores = {
  claro: {
    fundo: '#f6f6f3',
    superficie: '#ffffff',
    superficieFunda: '#ecece8',
    borda: '#d9d9d3',
    bordaForte: '#8b8e93',
    texto: '#1b1c1e',
    textoSuave: '#5d6066',
    destaque: '#c63a2e',
    sobreDestaque: '#ffffff',
    destaqueSuave: '#fbe7e3',
    destaqueTexto: '#a52c22',
    foco: '#1b1c1e',
    perigo: '#a8231b',
    statusPreparando: '#855800',
    statusPreparandoFundo: '#fff1cf',
    statusCaminho: '#1a5db0',
    statusCaminhoFundo: '#e2edfb',
    statusChegou: '#1c7342',
    statusChegouFundo: '#e0f3e7',
    statusNaovou: '#595d63',
    statusNaovouFundo: '#ebecee',
    statusPendente: '#5d6066',
  },
  escuro: {
    fundo: '#121314',
    superficie: '#1c1d1f',
    superficieFunda: '#0b0c0d',
    borda: '#34363a',
    bordaForte: '#6d7076',
    texto: '#f2f2ef',
    textoSuave: '#a4a7ad',
    destaque: '#ff7d6e',
    sobreDestaque: '#1b1c1e',
    destaqueSuave: '#3b1f1b',
    destaqueTexto: '#ffab9f',
    foco: '#f2f2ef',
    perigo: '#ff9d94',
    statusPreparando: '#f3c552',
    statusPreparandoFundo: '#372b0c',
    statusCaminho: '#82b6ff',
    statusCaminhoFundo: '#14274a',
    statusChegou: '#63d394',
    statusChegouFundo: '#123220',
    statusNaovou: '#a9adb3',
    statusNaovouFundo: '#2a2c30',
    statusPendente: '#a4a7ad',
  },
} as const;

export type Cores = { [K in keyof typeof cores.claro]: string };

export const esp = { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32 } as const;
export const raio = { sm: 8, md: 12, lg: 20, pilula: 999 } as const;
export const tamanho = { toqueMin: 48, avatar: 40, foto: 72, icone: 20 } as const;

/** Nomes das fontes carregadas em src/app/_layout.tsx (useFonts). */
export const fonte = {
  regular: 'Figtree_400Regular',
  semi: 'Figtree_600SemiBold',
  negrito: 'Figtree_700Bold',
} as const;

export const tipografia = {
  display: { fontFamily: fonte.negrito, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  titulo: { fontFamily: fonte.negrito, fontSize: 20, lineHeight: 26 },
  subtitulo: { fontFamily: fonte.semi, fontSize: 17, lineHeight: 24 },
  corpo: { fontFamily: fonte.regular, fontSize: 16, lineHeight: 24 },
  rotulo: { fontFamily: fonte.semi, fontSize: 15, lineHeight: 20 },
  legenda: { fontFamily: fonte.regular, fontSize: 13, lineHeight: 18 },
  contagem: { fontFamily: fonte.negrito, fontSize: 40, lineHeight: 44, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
} as const;

export type EstiloTexto = keyof typeof tipografia;
