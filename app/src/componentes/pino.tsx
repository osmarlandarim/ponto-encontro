// Pino opcional do ponto de encontro (SPEC P19). Com pino, quem ligar a
// chegada automática é marcado "No ponto" ao chegar; sem pino, fica manual.
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Crosshair, Link2, MapPin, Search, X } from 'lucide-react-native';
import { buscarLugar, lerLink, posicaoAtual, textoCoordenadas, type Coordenadas, type Lugar } from '../localizacao';
import { Botao, Campo, Cartao, Texto } from './ui';
import { esp, useCores } from '../tema';

const verNoMapa = (p: Coordenadas) => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`);

/** O que ainda falta resolver antes de salvar: link colado ou lugar a confirmar. */
export interface Rascunho { link: string; achado: Lugar | null }
export const SEM_RASCUNHO: Rascunho = { link: '', achado: null };

/** Transforma o link em pino ou, se ele só tiver o nome, num lugar a confirmar. */
export async function resolverLink(link: string): Promise<{ pino?: Coordenadas; achado?: Lugar }> {
  const r = await lerLink(link);
  if (r.pino) return { pino: r.pino };
  const achado = r.nome ? await buscarLugar(r.nome) : null;
  return achado ? { achado } : {};
}

export const ERRO_LINK = 'Não achei a posição nesse link. Use "Achar pelo nome", ou apague o link para salvar sem pino.';

export function PinoEncontro({ nome, valor, onTrocar, rascunho, onRascunho }: {
  /** O que a pessoa escreveu em "Ponto de encontro". */
  nome: string; valor: Coordenadas | null; onTrocar: (c: Coordenadas | null) => void;
  rascunho: Rascunho; onRascunho: (r: Rascunho) => void;
}) {
  const c = useCores();
  const { link, achado } = rascunho;
  const [buscando, setBuscando] = useState<'nome' | 'link' | 'gps' | null>(null);
  const [erro, setErro] = useState('');

  function marcar(p: Coordenadas) {
    onRascunho(SEM_RASCUNHO);
    onTrocar(p);
  }

  async function usarNome() {
    setErro('');
    setBuscando('nome');
    const r = await buscarLugar(nome.trim()).catch(() => null);
    setBuscando(null);
    if (!r) return setErro('Não achei esse lugar pelo nome. Escreva o endereço completo ou cole o link do Google Maps.');
    onRascunho({ link: '', achado: r });
  }

  async function usarLink(texto: string) {
    setErro('');
    setBuscando('link');
    const r = await resolverLink(texto).catch(() => ({}) as Awaited<ReturnType<typeof resolverLink>>);
    setBuscando(null);
    if (r.pino) marcar(r.pino);
    else if (r.achado) onRascunho({ link: '', achado: r.achado });
    else setErro(ERRO_LINK);
  }

  // Link colado já é lido, sem precisar tocar em "Usar link"
  function escrever(texto: string) {
    onRascunho({ link: texto, achado: null });
    setErro('');
    if (texto.length - link.length > 8 && /https?:\/\/\S{6,}/.test(texto)) usarLink(texto);
  }

  async function usarGps() {
    setErro('');
    setBuscando('gps');
    const r = await posicaoAtual(true);
    setBuscando(null);
    if (!r) return setErro('Não deu para pegar sua localização. Confira se ela está ligada e liberada para o app.');
    marcar(r);
  }

  if (valor) {
    return (
      <Cartao>
        <View style={{ gap: esp[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[2] }}>
            <MapPin size={18} color={c.destaque} />
            <Texto style={{ flex: 1 }}>Pino marcado · {textoCoordenadas(valor)}</Texto>
          </View>
          <Texto estilo="legenda" suave>Quem ligar a marcação automática é marcado No ponto ao chegar aqui.</Texto>
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            <Botao titulo="Ver no mapa" tipo="secundario" compacto Icone={MapPin} onPress={() => verNoMapa(valor)} />
            <Botao titulo="Tirar pino" tipo="discreto" compacto Icone={X} onPress={() => onTrocar(null)} />
          </View>
        </View>
      </Cartao>
    );
  }

  if (achado) {
    const longe = achado.metros === null ? '' : achado.metros < 1000 ? ` · a ${Math.round(achado.metros)} m de você`
      : ` · a ${(achado.metros / 1000).toFixed(1).replace('.', ',')} km de você`;
    return (
      <Cartao>
        <View style={{ gap: esp[2] }}>
          <Texto>É este lugar?</Texto>
          <Texto estilo="legenda" suave>{achado.endereco}{longe}</Texto>
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            <Botao titulo="Usar este" compacto onPress={() => marcar({ lat: achado.lat, lng: achado.lng })} />
            <Botao titulo="Ver no mapa" tipo="secundario" compacto Icone={MapPin} onPress={() => verNoMapa(achado)} />
            <Botao titulo="Não é" tipo="discreto" compacto onPress={() => onRascunho(SEM_RASCUNHO)} />
          </View>
        </View>
      </Cartao>
    );
  }

  return (
    <View style={{ gap: esp[2] }}>
      <Texto estilo="legenda" suave>
        Só o nome não marca o lugar no mapa. Marque o pino do ponto de encontro para o app registrar a chegada sozinho. Sem ele, a chegada fica manual.
      </Texto>
      {nome.trim().length >= 3 ? (
        <Botao titulo="Achar pelo nome" compacto Icone={Search} disabled={!!buscando}
          carregando={buscando === 'nome'} onPress={usarNome} />
      ) : null}
      <Campo rotulo="Link do ponto de encontro no mapa" value={link} onChangeText={escrever} autoCapitalize="none" autoCorrect={false}
        placeholder="Cole o link do Google Maps ou do Waze" erro={erro || undefined} />
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        <Botao titulo="Usar link" tipo="secundario" compacto Icone={Link2} disabled={!link.trim() || !!buscando}
          carregando={buscando === 'link'} onPress={() => usarLink(link)} />
        <Botao titulo="Usar minha localização" tipo="secundario" compacto Icone={Crosshair} disabled={!!buscando}
          carregando={buscando === 'gps'} onPress={usarGps} />
      </View>
    </View>
  );
}
