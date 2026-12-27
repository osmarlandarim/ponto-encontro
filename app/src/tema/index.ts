import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { cores, coresDestaque, type CorDestaque, type Cores } from './tokens';

export * from './tokens';

// Cor de destaque escolhida no Perfil (Tema). Fica só neste celular.
const CHAVE = 'giro.corDestaque';
let atual: CorDestaque = 'verde';
let carregada = false;
const ouvintes = new Set<() => void>();

function avisar() {
  ouvintes.forEach((f) => f());
}
function assinar(f: () => void) {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}
const ehCor = (v: string | null): v is CorDestaque => !!v && v in coresDestaque;

/** Lê a cor guardada. Chamado uma vez na abertura, antes de mostrar a primeira tela. */
export function carregarCorDestaque(): Promise<void> {
  return SecureStore.getItemAsync(CHAVE)
    .then((v) => {
      if (ehCor(v)) atual = v;
    })
    .catch(() => undefined)
    .finally(() => {
      carregada = true;
      avisar();
    });
}

export function trocarCorDestaque(cor: CorDestaque): void {
  if (cor === atual) return;
  atual = cor;
  avisar();
  SecureStore.setItemAsync(CHAVE, cor).catch(() => undefined);
}

export function useCorDestaque(): CorDestaque {
  return useSyncExternalStore(assinar, () => atual);
}

export function useCorCarregada(): boolean {
  return useSyncExternalStore(assinar, () => carregada);
}

// As 10 combinações (5 cores × claro/escuro) montadas uma vez, para o objeto não mudar a cada render
const montadas = Object.fromEntries(
  (Object.keys(coresDestaque) as CorDestaque[]).map((k) => [k, {
    claro: { ...cores.claro, ...coresDestaque[k].claro },
    escuro: { ...cores.escuro, ...coresDestaque[k].escuro },
  }]),
) as Record<CorDestaque, { claro: Cores; escuro: Cores }>;

/** Cores do tema atual (claro ou escuro, seguindo o celular), com a cor de destaque escolhida. */
export function useCores(): Cores {
  const escuro = useColorScheme() === 'dark';
  const cor = useCorDestaque();
  return escuro ? montadas[cor].escuro : montadas[cor].claro;
}

export function useEscuro(): boolean {
  return useColorScheme() === 'dark';
}
