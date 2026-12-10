// Armazenamento da sessão no SecureStore (SPEC 9.2).
// O SecureStore aceita valores pequenos (~2 KB); a sessão do Supabase pode
// passar disso, então o valor é dividido em pedaços.
import * as SecureStore from 'expo-secure-store';

const TAMANHO = 1800;
const chave = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

export const armazenamentoSeguro = {
  async getItem(k: string): Promise<string | null> {
    const n = await SecureStore.getItemAsync(`${chave(k)}.n`);
    if (n === null) return null;
    let valor = '';
    for (let i = 0; i < Number(n); i++) {
      const parte = await SecureStore.getItemAsync(`${chave(k)}.${i}`);
      if (parte === null) return null;
      valor += parte;
    }
    return valor;
  },

  async setItem(k: string, valor: string): Promise<void> {
    await this.removeItem(k);
    const partes = Math.ceil(valor.length / TAMANHO) || 1;
    for (let i = 0; i < partes; i++) {
      await SecureStore.setItemAsync(`${chave(k)}.${i}`, valor.slice(i * TAMANHO, (i + 1) * TAMANHO));
    }
    await SecureStore.setItemAsync(`${chave(k)}.n`, String(partes));
  },

  async removeItem(k: string): Promise<void> {
    const n = await SecureStore.getItemAsync(`${chave(k)}.n`);
    if (n === null) return;
    for (let i = 0; i < Number(n); i++) await SecureStore.deleteItemAsync(`${chave(k)}.${i}`);
    await SecureStore.deleteItemAsync(`${chave(k)}.n`);
  },
};
