// Card "Previsão do tempo" do painel (SPEC P21, parte 1): o tempo no pino do
// encontro, hora a hora, do início ao término previsto.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import {
  AlertTriangle, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun,
  Droplet, Moon, Sun, Sunrise, Sunset, type LucideIcon,
} from 'lucide-react-native';
import type { Evento } from '../eventos';
import { data, hora } from '../formato';
import { lerPrevisao, previsaoGuardada } from '../previsao';
import { cardeal, cardealPorExtenso, resumir, tempo, type HoraPrevista, type Icone, type Previsao } from '../previsaoRegras';
import { esp, raio, useCores } from '../tema';
import { Botao, Cartao, Secao, Texto } from './ui';

function IconeTempo({ icone, dia, size, color }: { icone: Icone; dia: boolean; size: number; color: string }) {
  const p = { size, color };
  switch (icone) {
    case 'sol': return dia ? <Sun {...p} /> : <Moon {...p} />;
    case 'poucasNuvens': return dia ? <CloudSun {...p} /> : <CloudMoon {...p} />;
    case 'neblina': return <CloudFog {...p} />;
    case 'garoa': return <CloudDrizzle {...p} />;
    case 'chuva': return <CloudRain {...p} />;
    case 'trovoada': return <CloudLightning {...p} />;
    case 'neve': return <CloudSnow {...p} />;
    default: return <Cloud {...p} />;
  }
}

/** Só aparece em evento com pino, marcado e ainda não encerrado. */
export function CartaoPrevisao({ evento: e }: { evento: Evento }) {
  const c = useCores();
  const [previsao, setPrevisao] = useState<Previsao | null>(() => previsaoGuardada(e));
  const [falhou, setFalhou] = useState(false);
  const temPino = e.latitude != null && e.longitude != null;
  const { id, starts_at, duration_minutes, latitude, longitude } = e;

  const buscar = useCallback(() => {
    if (latitude == null || longitude == null) return () => undefined;
    let vivo = true;
    lerPrevisao({ id, starts_at, duration_minutes, latitude, longitude })
      .then((p) => { if (vivo) { setPrevisao(p); setFalhou(false); } })
      .catch(() => { if (vivo) setFalhou(true); });
    return () => { vivo = false; };
  }, [id, starts_at, duration_minutes, latitude, longitude]);

  // Busca ao abrir, quando o evento muda de lugar ou horário, e a cada 30 min com o painel aberto
  useEffect(() => {
    let parar = buscar();
    const t = setInterval(() => { parar(); parar = buscar(); }, 30 * 60_000);
    return () => { parar(); clearInterval(t); };
  }, [buscar]);

  if (!temPino || previsao?.estado === 'sem_pino' || previsao?.estado === 'passou') return null;

  let conteudo;
  if (previsao?.estado === 'ok') {
    conteudo = <Detalhe previsao={previsao} />;
  } else if (previsao?.estado === 'longe') {
    conteudo = <Texto suave>{`A previsão para este dia aparece a partir de ${data(previsao.disponivel_em)}.`}</Texto>;
  } else if (falhou) {
    conteudo = (
      <View style={{ gap: esp[2], alignItems: 'flex-start' }}>
        <Texto suave>Não deu para carregar a previsão agora.</Texto>
        <Botao titulo="Tentar de novo" tipo="secundario" compacto onPress={() => { setFalhou(false); buscar(); }} />
      </View>
    );
  } else {
    conteudo = <ActivityIndicator color={c.destaque} accessibilityLabel="Carregando a previsão" />;
  }

  return (
    <View style={{ gap: esp[3] }}>
      <Secao>Previsão do tempo</Secao>
      <Cartao>{conteudo}</Cartao>
    </View>
  );
}

function Detalhe({ previsao: p }: { previsao: Extract<Previsao, { estado: 'ok' }> }) {
  const c = useCores();
  const r = resumir(p.horas);
  return (
    <View style={{ gap: esp[3] }}>
      <View style={{ flexDirection: 'row', gap: esp[3], alignItems: 'center' }}>
        <IconeTempo icone={r.icone} dia={p.horas[0]?.dia ?? true} size={32} color={c.destaque} />
        <View style={{ flex: 1, gap: esp[1] }}>
          <Texto estilo="titulo">{r.titulo}</Texto>
          {r.linha ? <Texto estilo="legenda" suave>{r.linha}</Texto> : null}
        </View>
      </View>

      {r.alertas.map((a) => (
        <View key={a} style={{ flexDirection: 'row', gap: esp[2], alignItems: 'flex-start' }}>
          <AlertTriangle size={18} color={c.destaqueTexto} />
          <Texto style={{ flex: 1 }} cor={c.destaqueTexto}>{a}</Texto>
        </View>
      ))}

      {p.horas.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: esp[2] }}>
          {p.horas.map((h) => <ColunaHora key={h.t} h={h} />)}
        </ScrollView>
      ) : null}

      <View style={{ gap: esp[1] }}>
        {p.nascer || p.por ? (
          <View style={{ flexDirection: 'row', gap: esp[3], flexWrap: 'wrap' }}>
            {p.nascer ? <Sol Icone={Sunrise} texto={`Nascer do sol ${hora(p.nascer)}`} /> : null}
            {p.por ? <Sol Icone={Sunset} texto={`Pôr do sol ${hora(p.por)}`} /> : null}
          </View>
        ) : null}
        {p.distante ? (
          <Texto estilo="legenda" suave>Faltam mais de 7 dias: a previsão ainda pode mudar bastante.</Texto>
        ) : null}
        <Texto estilo="legenda" suave>{`${p.fonte} · atualizada às ${hora(p.atualizada_em)}`}</Texto>
      </View>
    </View>
  );
}

function ColunaHora({ h }: { h: HoraPrevista }) {
  const c = useCores();
  const t = tempo(h.codigo);
  const chuva = h.chuva_prob != null && h.chuva_prob >= 10 ? Math.round(h.chuva_prob) : null;
  const vento = h.vento != null ? Math.round(h.vento) : null;
  const rotulo = [
    hora(h.t), t.texto,
    h.temp != null ? `${Math.round(h.temp)} graus` : '',
    chuva != null ? `chuva ${chuva}%` : '',
    vento != null ? `vento ${vento} km/h ${cardealPorExtenso(h.direcao)}` : '',
  ].filter(Boolean).join(', ');
  return (
    <View
      accessible
      accessibilityLabel={rotulo}
      style={{ alignItems: 'center', gap: esp[1], minWidth: 64, paddingVertical: esp[2], paddingHorizontal: esp[2], backgroundColor: c.superficieFunda, borderRadius: raio.md }}
    >
      <Texto estilo="legenda" suave>{hora(h.t)}</Texto>
      <IconeTempo icone={t.icone} dia={h.dia} size={22} color={c.texto} />
      <Texto estilo="titulo">{h.temp != null ? `${Math.round(h.temp)}°` : '–'}</Texto>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, opacity: chuva != null ? 1 : 0 }}>
        <Droplet size={12} color={c.statusCaminho} />
        <Texto estilo="legenda" cor={c.statusCaminho}>{`${chuva ?? 0}%`}</Texto>
      </View>
      <Texto estilo="legenda" suave>{vento != null ? `${vento} ${cardeal(h.direcao)}` : ''}</Texto>
    </View>
  );
}

function Sol({ Icone, texto }: { Icone: LucideIcon; texto: string }) {
  const c = useCores();
  return (
    <View style={{ flexDirection: 'row', gap: esp[1], alignItems: 'center' }}>
      <Icone size={16} color={c.textoSuave} />
      <Texto estilo="legenda" suave>{texto}</Texto>
    </View>
  );
}
