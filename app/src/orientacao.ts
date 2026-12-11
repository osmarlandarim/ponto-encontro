// Orientação da tela: celular só na vertical; telas grandes (Fold aberto,
// tablet) giram livremente. O app.json libera todas as orientações e aqui o
// app trava na vertical quando o menor lado da tela tem menos de 600 dp.
// Reavalia quando a tela muda (abrir ou fechar o Fold).
import { useEffect } from 'react';
import { Dimensions, type ScaledSize } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

export const LADO_TELA_GRANDE = 600;

function aplicar(largura: number, altura: number) {
  const telaGrande = Math.min(largura, altura) >= LADO_TELA_GRANDE;
  (telaGrande
    ? ScreenOrientation.unlockAsync()
    : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
  ).catch(() => undefined);
}

export function useOrientacao() {
  useEffect(() => {
    const { width, height } = Dimensions.get('screen');
    aplicar(width, height);
    const sub = Dimensions.addEventListener('change', ({ screen }: { screen: ScaledSize }) => aplicar(screen.width, screen.height));
    return () => sub.remove();
  }, []);
}
