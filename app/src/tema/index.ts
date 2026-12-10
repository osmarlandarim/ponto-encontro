import { useColorScheme } from 'react-native';
import { cores, type Cores } from './tokens';

export * from './tokens';

/** Cores do tema atual (claro ou escuro, seguindo o celular). */
export function useCores(): Cores {
  return useColorScheme() === 'dark' ? cores.escuro : cores.claro;
}

export function useEscuro(): boolean {
  return useColorScheme() === 'dark';
}
