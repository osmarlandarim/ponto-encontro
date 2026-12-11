// Criar votação (SPEC P17): tipo, 2 ou 3 opções, "Outra" opcional e prazo.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Plus, X } from 'lucide-react-native';
import { supabase } from '../../supabase';
import { dia, hora, mensagemDeErro } from '../../formato';
import { Aviso, Botao, Campo, Chave, Chip, Secao, Tela, Texto } from '../../componentes/ui';
import { esp } from '../../tema';
import { PRAZOS_HORAS, TIPOS, textoPrazo, type TipoVotacao } from '../../votacoes';

interface Linha { label: string; url: string; km: string; subida: string }
const VAZIA: Linha = { label: '', url: '', km: '', subida: '' };

/** "62,5" → 62.5; vazio → null; inválido → NaN */
function numero(t: string): number | null {
  const s = t.trim().replace(',', '.');
  return s ? Number(s) : null;
}

export default function NovaVotacao() {
  const { evento } = useLocalSearchParams<{ evento: string }>();
  const [inicio, setInicio] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoVotacao>('route');
  const [titulo, setTitulo] = useState('');
  const [linhas, setLinhas] = useState<Linha[]>([{ ...VAZIA }, { ...VAZIA }]);
  const [outra, setOutra] = useState(true);
  const [prazo, setPrazo] = useState<number>(4);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [agora] = useState(() => Date.now());

  useEffect(() => {
    let vivo = true;
    supabase.from('events').select('starts_at').eq('id', evento).single().then(({ data }) => {
      if (vivo && data) setInicio(data.starts_at as string);
    });
    return () => { vivo = false; };
  }, [evento]);

  const rota = tipo === 'route';
  const prazos = inicio ? PRAZOS_HORAS.filter((h) => new Date(inicio).getTime() - h * 3600_000 > agora + 5 * 60_000) : [];
  const prazoValido = prazos.includes(prazo as (typeof PRAZOS_HORAS)[number]) ? prazo : prazos[0];
  const fecha = inicio && prazoValido ? new Date(new Date(inicio).getTime() - prazoValido * 3600_000) : null;

  function mudar(i: number, campo: keyof Linha, valor: string) {
    setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  }

  async function criar() {
    setErro('');
    const nome = tipo === 'other' ? titulo.trim() : TIPOS.find((t) => t.valor === tipo)!.titulo;
    if (!nome) return setErro('Dê um nome à votação. Ex.: "Horário do café".');
    const opcoes = linhas.filter((l) => l.label.trim());
    if (opcoes.length < 2) return setErro('Preencha pelo menos 2 opções.');
    const corpo = [];
    for (const l of opcoes) {
      const km = rota ? numero(l.km) : null;
      const subida = rota ? numero(l.subida) : null;
      if (Number.isNaN(km) || (km != null && (km < 0 || km > 1000))) return setErro(`Confira a distância de "${l.label}".`);
      if (Number.isNaN(subida) || (subida != null && (subida < 0 || subida > 10000))) return setErro(`Confira a subida de "${l.label}".`);
      const url = l.url.trim();
      if (url && !/^https?:\/\//i.test(url)) return setErro(`O link de "${l.label}" precisa começar com https://`);
      corpo.push({ label: l.label.trim(), url: url || undefined, distance_km: km ?? undefined, elevation_m: subida == null ? undefined : Math.round(subida) });
    }
    if (!fecha) return setErro('Não dá mais para criar votação: ela precisa fechar até 4 h antes do início.');
    setEnviando(true);
    const { error } = await supabase.rpc('create_poll', {
      p_event: evento, p_kind: tipo, p_title: nome, p_options: corpo, p_allow_other: outra, p_closes_at: fecha.toISOString(),
    });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    router.back();
  }

  return (
    <Tela semTopo>
      <Stack.Screen options={{ title: 'Nova votação' }} />
      <Secao>O que o grupo vai decidir</Secao>
      <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
        {TIPOS.map((t) => <Chip key={t.valor} texto={t.texto} selecionado={tipo === t.valor} onPress={() => setTipo(t.valor)} />)}
      </View>
      {tipo === 'other' ? <Campo rotulo="Nome da votação" value={titulo} onChangeText={setTitulo} maxLength={60} placeholder="Horário do café" /> : null}

      <Secao>Opções</Secao>
      {linhas.map((l, i) => (
        <View key={i} style={{ gap: esp[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Texto estilo="rotulo">{`Opção ${i + 1}`}</Texto>
            {linhas.length > 2 ? <Botao titulo="Remover" Icone={X} compacto tipo="discreto" onPress={() => setLinhas((ls) => ls.filter((_, j) => j !== i))} /> : null}
          </View>
          <Campo rotulo="Nome" value={l.label} onChangeText={(v) => mudar(i, 'label', v)} maxLength={80}
            placeholder={rota ? 'Serra do Rio do Rastro' : tipo === 'meeting_point' ? 'Praça central' : tipo === 'stop' ? 'Padaria da estrada' : ''} />
          {rota ? (
            <>
              <Campo rotulo="Link da rota (opcional)" value={l.url} onChangeText={(v) => mudar(i, 'url', v)} maxLength={500}
                autoCapitalize="none" keyboardType="url" placeholder="Strava, Komoot, Wikiloc ou Google Maps" />
              <View style={{ flexDirection: 'row', gap: esp[2] }}>
                <View style={{ flex: 1 }}><Campo rotulo="Distância (km)" value={l.km} onChangeText={(v) => mudar(i, 'km', v)} keyboardType="decimal-pad" maxLength={6} /></View>
                <View style={{ flex: 1 }}><Campo rotulo="Subida (m)" value={l.subida} onChangeText={(v) => mudar(i, 'subida', v)} keyboardType="number-pad" maxLength={5} /></View>
              </View>
            </>
          ) : null}
        </View>
      ))}
      {linhas.length < 3 ? <Botao titulo="Adicionar opção" Icone={Plus} tipo="secundario" onPress={() => setLinhas((ls) => [...ls, { ...VAZIA }])} /> : null}

      <Chave rotulo='Permitir "Outra"' valor={outra} onTrocar={setOutra}
        descricao="Quem vota pode sugerir outra opção e os outros apoiam. Você pode transformar a sugestão em opção." />

      <Secao>Prazo</Secao>
      {prazos.length === 0 ? <Aviso texto="A votação precisa fechar até 4 h antes do início, e esse horário já passou." erro /> : (
        <>
          <View style={{ flexDirection: 'row', gap: esp[2], flexWrap: 'wrap' }}>
            {prazos.map((h) => <Chip key={h} texto={textoPrazo(h)} selecionado={prazoValido === h} onPress={() => setPrazo(h)} />)}
          </View>
          {fecha ? <Texto estilo="legenda" suave>{`Fecha ${dia(fecha).toLowerCase()} às ${hora(fecha)}. Depois disso a mais votada vira o resultado; no empate, a organização escolhe.`}</Texto> : null}
        </>
      )}

      {erro ? <Aviso texto={erro} erro /> : null}
      <Botao titulo="Criar votação" largo carregando={enviando} disabled={prazos.length === 0} onPress={criar} />
    </Tela>
  );
}
