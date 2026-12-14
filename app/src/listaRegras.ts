// Lista do que levar (SPEC P16): só as regras, sem nada do celular, para
// testar com `npm test`. A ligação com o app fica em lista.ts.

export interface ItemLevar {
  id: string;
  label: string;
  obrigatorio: boolean;
  marcado: boolean;
}

/** Marcações feitas neste celular que o servidor ainda não recebeu: id do item → marcado. */
export type Marcas = Record<string, boolean>;

export const MAX_LETRAS = 60;
const igual = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Junta o que a pessoa digitou ("luvas, óculos") à lista, sem vazios nem
 * repetidos. Vírgula, ponto e vírgula e linha nova separam os itens.
 */
export function juntarItens(itens: string[], texto: string): string[] {
  const n = [...itens];
  for (const parte of texto.split(/[,;\n]/)) {
    const t = parte.trim().replace(/\s+/g, ' ').slice(0, MAX_LETRAS).trim();
    if (t && !n.some((x) => igual(x, t))) n.push(t);
  }
  return n;
}

export const mesmosItens = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A lista como a pessoa deve ver: o do servidor com o que ela marcou por cima. */
export function comMarcas(itens: ItemLevar[], marcas: Marcas): ItemLevar[] {
  return itens.map((i) => (i.id in marcas && marcas[i.id] !== i.marcado ? { ...i, marcado: marcas[i.id] } : i));
}

export function progresso(itens: ItemLevar[]): { feitos: number; total: number } {
  return { feitos: itens.filter((i) => i.marcado).length, total: itens.length };
}

/** "Capacete, Luz e Colete"; acima do limite, "Capacete, Luz, Colete e mais 2". */
export function enumerar(itens: string[], limite = 5): string {
  if (itens.length <= 1) return itens[0] ?? '';
  if (itens.length <= limite) return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
  return `${itens.slice(0, limite).join(', ')} e mais ${itens.length - limite}`;
}

/** O aviso antes de "A caminho" com item sem marcar. Nulo: pode sair direto. */
export function avisoDeSaida(itens: ItemLevar[]): { titulo: string; texto: string } | null {
  const falta = itens.filter((i) => !i.marcado);
  if (falta.length === 0) return null;
  const obrigatorios = falta.filter((i) => i.obrigatorio).map((i) => i.label);
  const outros = falta.filter((i) => !i.obrigatorio).map((i) => i.label);
  if (obrigatorios.length === 0) return { titulo: 'Sair mesmo assim?', texto: `Sem marcar na sua lista: ${enumerar(outros)}.` };
  const resto = outros.length ? `\n\nDa sua lista: ${enumerar(outros)}.` : '';
  return {
    titulo: obrigatorios.length === 1 ? 'Falta um item obrigatório' : 'Faltam itens obrigatórios',
    texto: `Obrigatório neste encontro: ${enumerar(obrigatorios)}.${resto}\n\nSair mesmo assim?`,
  };
}

/** Pontos de partida para quem ainda não tem lista. A pessoa edita como quiser. */
export const MODELOS: { nome: string; itens: string[] }[] = [
  {
    nome: 'Pedal de estrada',
    itens: ['Capacete', 'Óculos', 'Luvas', 'Sapatilha', 'GPS carregado', 'Caramanhola cheia', 'Câmara reserva', 'Espátulas',
      'Bomba ou CO₂', 'Luz traseira', 'Lanche', 'Documento', 'Dinheiro ou cartão'],
  },
  {
    nome: 'Trilha de bike',
    itens: ['Capacete', 'Óculos', 'Luvas', 'Sapatilha', 'Água', 'Câmara reserva ou macarrão', 'Bomba', 'Canivete de ferramentas',
      'Lanche', 'Kit de primeiros socorros', 'Documento'],
  },
  {
    nome: 'Bike no carro',
    itens: ['Rack', 'Chave do rack', 'Cintas', 'Roda dianteira', 'Roupa para trocar', 'Toalha', 'Documento do carro'],
  },
];

/** Sugestões de um toque ao definir os obrigatórios. */
export const OBRIGATORIOS_COMUNS = ['Capacete', 'Luz traseira', 'Luz dianteira', 'Câmara reserva', 'Água', 'Documento'];
