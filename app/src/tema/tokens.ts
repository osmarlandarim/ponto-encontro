// Tokens do padrão visual do GIRO LR (design system "GIRO LR", project/tokens.json).
// Mudou lá? Mude aqui: os nomes são os mesmos.
// 27/12/2026: destaque em verde, como o ícone (neon no escuro, verde-escuro no claro),
// e "No ponto" em turquesa para não se confundir com ele. O design system já tem
// essas mesmas cores.

export const cores = {
  claro: {
    fundo: '#f6f6f3',
    superficie: '#ffffff',
    superficieFunda: '#ecece8',
    borda: '#d9d9d3',
    bordaForte: '#8b8e93',
    texto: '#1b1c1e',
    textoSuave: '#5d6066',
    destaque: '#2f6b00',
    sobreDestaque: '#ffffff',
    destaqueSuave: '#e6f4d7',
    destaqueTexto: '#2a5e00',
    foco: '#1b1c1e',
    perigo: '#a8231b',
    statusPreparando: '#855800',
    statusPreparandoFundo: '#fff1cf',
    statusCaminho: '#1a5db0',
    statusCaminhoFundo: '#e2edfb',
    statusChegou: '#0f6e69',
    statusChegouFundo: '#dcf2f0',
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
    destaque: '#8dff1a',
    sobreDestaque: '#0a0a0a',
    destaqueSuave: '#1f3310',
    destaqueTexto: '#b8ff6b',
    foco: '#f2f2ef',
    perigo: '#ff9d94',
    statusPreparando: '#f3c552',
    statusPreparandoFundo: '#372b0c',
    statusCaminho: '#82b6ff',
    statusCaminhoFundo: '#14274a',
    statusChegou: '#5ad1c9',
    statusChegouFundo: '#0f2e2c',
    statusNaovou: '#a9adb3',
    statusNaovouFundo: '#2a2c30',
    statusPendente: '#a4a7ad',
  },
} as const;

export type Cores = { [K in keyof typeof cores.claro]: string };

type Destaque = Pick<Cores, 'destaque' | 'sobreDestaque' | 'destaqueSuave' | 'destaqueTexto'>;

// Cor de destaque que a pessoa escolhe no Perfil (Tema). Só estas quatro cores mudam;
// o verde é o padrão (o do ícone e do design system). Contraste conferido em 27/12/2026:
// destaque sobre fundo/superfície e sobreDestaque sobre destaque, e destaqueTexto sobre
// destaqueSuave, todos com pelo menos 4,5:1 nos dois temas.
export const coresDestaque = {
  verde: {
    nome: 'Verde',
    claro: { destaque: '#2f6b00', sobreDestaque: '#ffffff', destaqueSuave: '#e6f4d7', destaqueTexto: '#2a5e00' },
    escuro: { destaque: '#8dff1a', sobreDestaque: '#0a0a0a', destaqueSuave: '#1f3310', destaqueTexto: '#b8ff6b' },
  },
  azul: {
    nome: 'Azul',
    claro: { destaque: '#1f5fc4', sobreDestaque: '#ffffff', destaqueSuave: '#e2ecfc', destaqueTexto: '#1a4fa3' },
    escuro: { destaque: '#6cb0ff', sobreDestaque: '#0a0a0a', destaqueSuave: '#14294a', destaqueTexto: '#a9d0ff' },
  },
  laranja: {
    nome: 'Laranja',
    claro: { destaque: '#b34700', sobreDestaque: '#ffffff', destaqueSuave: '#fdebdc', destaqueTexto: '#963b00' },
    escuro: { destaque: '#ff9a3d', sobreDestaque: '#0a0a0a', destaqueSuave: '#3a2410', destaqueTexto: '#ffc48a' },
  },
  rosa: {
    nome: 'Rosa',
    claro: { destaque: '#c2246c', sobreDestaque: '#ffffff', destaqueSuave: '#fce4ef', destaqueTexto: '#a31d5a' },
    escuro: { destaque: '#ff7ab8', sobreDestaque: '#0a0a0a', destaqueSuave: '#3d1528', destaqueTexto: '#ffb0d4' },
  },
  roxo: {
    nome: 'Roxo',
    claro: { destaque: '#6b3fd4', sobreDestaque: '#ffffff', destaqueSuave: '#efe9fd', destaqueTexto: '#5a32b8' },
    escuro: { destaque: '#b394ff', sobreDestaque: '#0a0a0a', destaqueSuave: '#2a1e4a', destaqueTexto: '#d2bfff' },
  },
} as const satisfies Record<string, { nome: string; claro: Destaque; escuro: Destaque }>;

export type CorDestaque = keyof typeof coresDestaque;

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
