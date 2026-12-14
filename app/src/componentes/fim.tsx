// Fim do evento (SPEC P11): resumo, "Finalizei", "Parei no caminho" e a folha de encerrar.
import { useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { encerrouEm, naRua, resumoDoFim } from '../fimRegras';
import { nomeDe, resumo, type Evento, type Participante } from '../eventos';
import { hora } from '../formato';
import { esp, raio, useCores } from '../tema';
import { SeloStatus } from './status';
import { Aviso, Botao, Campo, Cartao, Chave, LARGURA_MAXIMA, Texto } from './ui';

/** "Encerrado às 13:54 por Osmar" e quantos finalizaram. */
export function ResumoFim({ evento: e, agora }: { evento: Evento; agora: number }) {
  const r = resumo(e, agora);
  const quem = e.event_participants.find((p) => p.user_id === e.finished_by);
  return (
    <Cartao>
      <View style={{ gap: esp[1] }}>
        <Texto estilo="subtitulo">
          Encerrado às {hora(new Date(encerrouEm(e)))}{quem ? ` por ${nomeDe(quem)}` : ''}
        </Texto>
        <Texto suave>{resumoDoFim(r) || 'Ninguém marcou que saiu.'}</Texto>
        {r.unconfirmed ? (
          <Texto estilo="legenda" suave>Sem confirmação: a pessoa não marcou como terminou.</Texto>
        ) : null}
      </View>
    </Cartao>
  );
}

/** "Finalizei" (R-ST3), com a distância opcional. Reenviar corrige o km. */
export function Finalizei({ participante: p, onEnviar }: {
  participante: Participante; onEnviar: (km: number | null) => void;
}) {
  const feito = p.readiness === 'finished';
  const [aberto, setAberto] = useState(false);
  const [km, setKm] = useState(p.distance_km != null ? String(p.distance_km).replace('.', ',') : '');
  const valor = km.trim() ? Number(km.replace(',', '.')) : null;
  const invalido = valor !== null && (!Number.isFinite(valor) || valor <= 0 || valor > 500);

  if (!aberto) {
    return feito ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
        <SeloStatus status="finished" texto={p.distance_km != null ? `Finalizei · ${String(p.distance_km).replace('.', ',')} km` : 'Finalizei'} />
        <Botao titulo={p.distance_km != null ? 'Corrigir km' : 'Informar km'} tipo="discreto" compacto onPress={() => setAberto(true)} />
      </View>
    ) : <Botao titulo="Finalizei" tipo="secundario" largo onPress={() => setAberto(true)} />;
  }
  return (
    <Cartao>
      <View style={{ gap: esp[3] }}>
        <Campo rotulo="Distância em km (opcional)" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="42,5"
          ajuda={invalido ? 'Digite um número entre 0 e 500.' : undefined} />
        <View style={{ flexDirection: 'row', gap: esp[2] }}>
          <View style={{ flex: 1 }}><Botao titulo="Voltar" tipo="secundario" largo onPress={() => setAberto(false)} /></View>
          <View style={{ flex: 1 }}>
            <Botao titulo={feito ? 'Salvar' : 'Finalizei'} largo disabled={invalido}
              onPress={() => { onEnviar(valor); setAberto(false); }} />
          </View>
        </View>
      </View>
    </Cartao>
  );
}

/** "Parei no caminho": a pessoa teve um problema e encerra a participação dela. */
export function ParouNoCaminho({ participante: p, onEnviar }: {
  participante: Participante; onEnviar: (nota: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [nota, setNota] = useState(p.stop_note ?? '');
  if (!aberto) {
    return p.stopped_at ? (
      <View style={{ gap: esp[2], alignItems: 'flex-start' }}>
        <SeloStatus status="stopped" texto="Parei no caminho" />
        {p.stop_note ? <Texto>{p.stop_note}</Texto> : null}
        <Botao titulo={p.stop_note ? 'Trocar recado' : 'Deixar um recado'} tipo="discreto" compacto onPress={() => setAberto(true)} />
      </View>
    ) : <Botao titulo="Parei no caminho" tipo="discreto" largo onPress={() => setAberto(true)} />;
  }
  return (
    <Cartao>
      <View style={{ gap: esp[3] }}>
        {p.stopped_at ? null : (
          <Texto>Você encerra a sua participação e o grupo recebe um aviso, para ninguém ficar esperando.</Texto>
        )}
        <Campo rotulo="Recado para o grupo (opcional)" value={nota} onChangeText={setNota} maxLength={140} multiline
          placeholder="Pneu furou, já tenho carona" style={{ minHeight: 72, textAlignVertical: 'top' }} />
        <View style={{ flexDirection: 'row', gap: esp[2] }}>
          <View style={{ flex: 1 }}><Botao titulo="Voltar" tipo="secundario" largo onPress={() => setAberto(false)} /></View>
          <View style={{ flex: 1 }}>
            <Botao titulo={p.stopped_at ? 'Salvar' : 'Parei'} largo onPress={() => { onEnviar(nota.trim()); setAberto(false); }} />
          </View>
        </View>
      </View>
    </Cartao>
  );
}

/**
 * Encerrar com gente na rua: quem encerra diz de quem sabe que chegou bem.
 * Os outros ficam "Sem confirmação" e ainda podem marcar por 24 h.
 */
export function FolhaEncerrar({ evento, eu, visivel, onFechar, onEncerrar }: {
  evento: Evento; eu: string; visivel: boolean; onFechar: () => void; onEncerrar: (chegaram: string[]) => void;
}) {
  const c = useCores();
  const margem = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [chegaram, setChegaram] = useState<Set<string>>(new Set());
  const faltam = evento.event_participants.filter(naRua);

  function trocar(id: string, sim: boolean) {
    setChegaram((s) => { const n = new Set(s); if (sim) n.add(id); else n.delete(id); return n; });
  }

  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar} statusBarTranslucent navigationBarTranslucent>
      <Pressable onPress={onFechar} accessibilityLabel="Fechar" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{
          backgroundColor: c.superficie, borderTopLeftRadius: raio.lg, borderTopRightRadius: raio.lg,
          padding: esp[4], paddingBottom: margem.bottom + esp[4], gap: esp[3],
          width: '100%', maxWidth: LARGURA_MAXIMA, alignSelf: 'center',
        }}>
          <Texto estilo="subtitulo" accessibilityRole="header">Encerrar {evento.title}?</Texto>
          {faltam.length ? (
            <>
              <Texto suave>
                {faltam.length === 1 ? 'Uma pessoa ainda não finalizou.' : `${faltam.length} pessoas ainda não finalizaram.`}
                {' '}Ligue a chave só de quem você sabe que chegou bem.
              </Texto>
              <ScrollView style={{ maxHeight: height * 0.45 }}>
                {faltam.map((p) => (
                  <Chave key={p.user_id} rotulo={p.user_id === eu ? `${nomeDe(p)} (você)` : nomeDe(p)}
                    descricao={chegaram.has(p.user_id) ? 'Chegou bem' : 'Sem confirmação'}
                    valor={chegaram.has(p.user_id)} onTrocar={(v) => trocar(p.user_id, v)} />
                ))}
              </ScrollView>
              <Aviso texto="Quem ficar sem confirmação ainda pode marcar por 24 h." />
            </>
          ) : <Texto suave>O painel fica só para leitura.</Texto>}
          <View style={{ flexDirection: 'row', gap: esp[2] }}>
            <View style={{ flex: 1 }}><Botao titulo="Voltar" tipo="secundario" largo onPress={onFechar} /></View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Encerrar" tipo="perigo" largo
                onPress={() => onEncerrar(faltam.map((p) => p.user_id).filter((id) => chegaram.has(id)))} />
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
