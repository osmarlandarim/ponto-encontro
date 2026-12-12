// Pino opcional do ponto de encontro (SPEC P19). Com pino, quem ligar a
// chegada automática é marcado "No ponto" ao chegar; sem pino, fica manual.
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Crosshair, Link2, MapPin, X } from 'lucide-react-native';
import { coordenadasDoLink, posicaoAtual, textoCoordenadas, type Coordenadas } from '../localizacao';
import { Botao, Campo, Cartao, Texto } from './ui';
import { esp, useCores } from '../tema';

export function PinoEncontro({ valor, onTrocar }: { valor: Coordenadas | null; onTrocar: (c: Coordenadas | null) => void }) {
  const c = useCores();
  const [link, setLink] = useState('');
  const [buscando, setBuscando] = useState<'link' | 'gps' | null>(null);
  const [erro, setErro] = useState('');

  async function usarLink() {
    setErro('');
    setBuscando('link');
    const r = await coordenadasDoLink(link);
    setBuscando(null);
    if (!r) return setErro('Não achei a posição nesse link. Abra o lugar no Google Maps, toque em Compartilhar e cole o link aqui.');
    setLink('');
    onTrocar(r);
  }

  async function usarGps() {
    setErro('');
    setBuscando('gps');
    const r = await posicaoAtual(true);
    setBuscando(null);
    if (!r) return setErro('Não deu para pegar sua localização. Confira se ela está ligada e liberada para o app.');
    onTrocar(r);
  }

  if (valor) {
    return (
      <Cartao>
        <View style={{ gap: esp[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[2] }}>
            <MapPin size={18} color={c.destaque} />
            <Texto style={{ flex: 1 }}>Pino marcado · {textoCoordenadas(valor)}</Texto>
          </View>
          <Texto estilo="legenda" suave>Quem ligar a chegada automática é marcado No ponto ao chegar aqui.</Texto>
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            <Botao titulo="Ver no mapa" tipo="secundario" compacto Icone={MapPin}
              onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${valor.lat},${valor.lng}`)} />
            <Botao titulo="Tirar pino" tipo="discreto" compacto Icone={X} onPress={() => onTrocar(null)} />
          </View>
        </View>
      </Cartao>
    );
  }

  return (
    <View style={{ gap: esp[2] }}>
      <Texto estilo="legenda" suave>
        Pino no mapa (opcional). Com ele, o app pode marcar a chegada sozinho. Sem ele, a chegada fica manual.
      </Texto>
      <Campo rotulo="Link do mapa" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false}
        placeholder="Cole o link do Google Maps ou do Waze" erro={erro || undefined} />
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        <Botao titulo="Usar link" tipo="secundario" compacto Icone={Link2} disabled={!link.trim() || !!buscando}
          carregando={buscando === 'link'} onPress={usarLink} />
        <Botao titulo="Usar minha localização" tipo="secundario" compacto Icone={Crosshair} disabled={!!buscando}
          carregando={buscando === 'gps'} onPress={usarGps} />
      </View>
    </View>
  );
}
