// Formulário de uma votação (SPEC P17), usado no Novo evento ("Decidir em
// grupo") e na tela Nova votação do painel.
import { View } from 'react-native';
import { Plus, X } from 'lucide-react-native';
import { dia, hora } from '../formato';
import { Aviso, Botao, Campo, Chave, Chip, Texto } from './ui';
import { esp } from '../tema';
import { PRAZOS_HORAS, TIPOS, textoPrazo, type TipoVotacao } from '../votacoes';

export interface LinhaOpcao { label: string; url: string; km: string; subida: string }
export interface RascunhoVotacao { tipo: TipoVotacao; titulo: string; linhas: LinhaOpcao[]; outra: boolean; prazo: number }

const VAZIA: LinhaOpcao = { label: '', url: '', km: '', subida: '' };

export function novoRascunho(): RascunhoVotacao {
  return { tipo: 'route', titulo: '', linhas: [{ ...VAZIA }, { ...VAZIA }], outra: true, prazo: 4 };
}

/** Prazos possíveis (horas antes do início) para um início e um "agora". */
export function prazosPossiveis(inicio: Date, agora: number): number[] {
  return PRAZOS_HORAS.filter((h) => inicio.getTime() - h * 3600_000 > agora + 5 * 60_000);
}

/** "62,5" → 62.5; vazio → null; inválido → NaN */
function numero(t: string): number | null {
  const s = t.trim().replace(',', '.');
  return s ? Number(s) : null;
}

/** Confere o rascunho e monta os argumentos de create_poll (sem p_event). */
export function argumentosDaVotacao(r: RascunhoVotacao, inicio: Date, agora: number):
  { erro: string } | { args: Record<string, unknown> } {
  const nome = r.tipo === 'other' ? r.titulo.trim() : TIPOS.find((t) => t.valor === r.tipo)!.titulo;
  if (!nome) return { erro: 'Dê um nome à votação. Ex.: "Horário do café".' };
  const opcoes = r.linhas.filter((l) => l.label.trim());
  if (opcoes.length < 2) return { erro: `"${nome}": preencha pelo menos 2 opções.` };
  const corpo = [];
  for (const l of opcoes) {
    const rota = r.tipo === 'route';
    const km = rota ? numero(l.km) : null;
    const subida = rota ? numero(l.subida) : null;
    if (Number.isNaN(km) || (km != null && (km < 0 || km > 1000))) return { erro: `Confira a distância de "${l.label}".` };
    if (Number.isNaN(subida) || (subida != null && (subida < 0 || subida > 10000))) return { erro: `Confira a subida de "${l.label}".` };
    const url = rota ? l.url.trim() : '';
    if (url && !/^https?:\/\//i.test(url)) return { erro: `O link de "${l.label}" precisa começar com https://` };
    corpo.push({ label: l.label.trim(), url: url || undefined, distance_km: km ?? undefined, elevation_m: subida == null ? undefined : Math.round(subida) });
  }
  const prazos = prazosPossiveis(inicio, agora);
  const h = prazos.includes(r.prazo) ? r.prazo : prazos[0];
  if (!h) return { erro: 'A votação precisa fechar até 4 h antes do início. Escolha um horário mais tarde ou tire a votação.' };
  return {
    args: {
      p_kind: r.tipo, p_title: nome, p_options: corpo, p_allow_other: r.outra,
      p_closes_at: new Date(inicio.getTime() - h * 3600_000).toISOString(),
    },
  };
}

export function FormVotacao({ valor: r, onChange, inicio, agora }: {
  valor: RascunhoVotacao; onChange: (r: RascunhoVotacao) => void; inicio: Date; agora: number;
}) {
  const rota = r.tipo === 'route';
  const prazos = prazosPossiveis(inicio, agora);
  const prazo = prazos.includes(r.prazo) ? r.prazo : prazos[0];
  const fecha = prazo ? new Date(inicio.getTime() - prazo * 3600_000) : null;
  const mudar = (p: Partial<RascunhoVotacao>) => onChange({ ...r, ...p });
  const mudarLinha = (i: number, campo: keyof LinhaOpcao, v: string) =>
    mudar({ linhas: r.linhas.map((l, j) => (j === i ? { ...l, [campo]: v } : l)) });

  return (
    <View style={{ gap: esp[3] }}>
      <Texto estilo="rotulo">O que o grupo vai decidir</Texto>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {TIPOS.map((t) => <Chip key={t.valor} texto={t.texto} selecionado={r.tipo === t.valor} onPress={() => mudar({ tipo: t.valor })} />)}
      </View>
      {r.tipo === 'other' ? <Campo rotulo="Nome da votação" value={r.titulo} onChangeText={(v) => mudar({ titulo: v })} maxLength={60} placeholder="Horário do café" /> : null}

      {r.linhas.map((l, i) => (
        <View key={i} style={{ gap: esp[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Texto estilo="rotulo">{`Opção ${i + 1}`}</Texto>
            {r.linhas.length > 2 ? <Botao titulo="Remover" Icone={X} compacto tipo="discreto" onPress={() => mudar({ linhas: r.linhas.filter((_, j) => j !== i) })} /> : null}
          </View>
          <Campo rotulo="Nome" value={l.label} onChangeText={(v) => mudarLinha(i, 'label', v)} maxLength={80}
            placeholder={rota ? 'Serra do Rio do Rastro' : r.tipo === 'meeting_point' ? 'Praça central' : r.tipo === 'stop' ? 'Padaria da estrada' : ''} />
          {rota ? (
            <>
              <Campo rotulo="Link da rota (opcional)" value={l.url} onChangeText={(v) => mudarLinha(i, 'url', v)} maxLength={500}
                autoCapitalize="none" keyboardType="url" placeholder="Strava, Komoot, Wikiloc ou Google Maps" />
              <View style={{ flexDirection: 'row', gap: esp[2] }}>
                <View style={{ flex: 1 }}><Campo rotulo="Distância (km)" value={l.km} onChangeText={(v) => mudarLinha(i, 'km', v)} keyboardType="decimal-pad" maxLength={6} /></View>
                <View style={{ flex: 1 }}><Campo rotulo="Subida (m)" value={l.subida} onChangeText={(v) => mudarLinha(i, 'subida', v)} keyboardType="number-pad" maxLength={5} /></View>
              </View>
            </>
          ) : null}
        </View>
      ))}
      {r.linhas.length < 3 ? <Botao titulo="Adicionar opção" Icone={Plus} tipo="secundario" onPress={() => mudar({ linhas: [...r.linhas, { ...VAZIA }] })} /> : null}

      <Chave rotulo='Permitir "Outra"' valor={r.outra} onTrocar={(v) => mudar({ outra: v })}
        descricao="Quem vota pode sugerir outra opção e os outros apoiam. Você pode transformar a sugestão em opção." />

      <Texto estilo="rotulo">Prazo</Texto>
      {prazos.length === 0 ? <Aviso texto="A votação precisa fechar até 4 h antes do início. Com este horário não dá mais." erro /> : (
        <>
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            {prazos.map((h) => <Chip key={h} texto={textoPrazo(h)} selecionado={prazo === h} onPress={() => mudar({ prazo: h })} />)}
          </View>
          {fecha ? <Texto estilo="legenda" suave>{`Fecha ${dia(fecha).toLowerCase()} às ${hora(fecha)}. Depois disso a mais votada vira o resultado; no empate, a organização escolhe.`}</Texto> : null}
        </>
      )}
    </View>
  );
}
