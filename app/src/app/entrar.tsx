// T1/T2: entrar ou criar conta com o Google ou com e-mail e senha.
// O link do e-mail de confirmação volta para cá (Site URL = ponto://entrar):
// com ?code= o app entra direto; se não der, a pessoa entra com a senha.
// O de "Esqueci a senha" também, com ?recuperar=1, e segue para /nova-senha.
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { supabase } from '../supabase';
import { erroDeConta } from '../formato';
import { entrarComGoogle, googleDisponivel } from '../google';
import { Aviso, Botao, Campo, Tela, Texto } from '../componentes/ui';
import { esp, useCores } from '../tema';

let codigoUsado = '';   // cada código vale uma vez só

export default function Entrar() {
  const { code, error_code: erroDoLink, recuperar } = useLocalSearchParams<{ code?: string; error_code?: string; recuperar?: string }>();
  const c = useCores();
  const [modo, setModo] = useState<'entrar' | 'criar' | 'recuperar'>('entrar');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [ocupadoGoogle, setOcupadoGoogle] = useState(false);
  const criar = modo === 'criar';
  const esqueci = modo === 'recuperar';

  useEffect(() => {
    if (!code || code === codigoUsado) return;
    codigoUsado = code;
    (async () => {
      setModo('entrar');
      setOcupado(true);
      setMsg({ texto: recuperar ? 'Abrindo...' : 'E-mail confirmado. Entrando...' });
      const { error } = await supabase.auth.exchangeCodeForSession(code)
        .catch((e: unknown) => ({ error: e }));
      setOcupado(false);
      // Conta criada em outro aparelho, código vencido ou sem rede
      if (!error) return;
      if (recuperar) {
        setModo('recuperar');
        setMsg({ texto: 'Não deu para abrir por este link. Peça outro e abra neste mesmo celular.', erro: true });
      } else setMsg({ texto: 'E-mail confirmado. Entre com seu e-mail e senha.' });
    })();
  }, [code, recuperar]);

  // Link vencido: o aviso troca o que estiver na tela
  useEffect(() => {
    if (!erroDoLink) return;
    (async () => {
      setMsg({
        texto: recuperar ? 'Este link venceu ou já foi usado. Toque em "Esqueci a senha" e peça outro.'
          : 'Este link venceu ou já foi usado. Se você já confirmou o e-mail, entre com a senha.',
        erro: true,
      });
    })();
  }, [erroDoLink, recuperar]);

  // A sessão nova leva o app para o Início sozinha (_layout)
  async function google() {
    setMsg(null);
    setOcupadoGoogle(true);
    const r = await entrarComGoogle();
    setOcupadoGoogle(false);
    if (!r.ok && r.erro) setMsg({ texto: r.erro, erro: true });
  }

  async function enviar() {
    setMsg(null);
    if (!email.includes('@')) return setMsg({ texto: 'Digite um e-mail válido.', erro: true });
    if (esqueci) {
      setOcupado(true);
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: 'ponto://entrar?recuperar=1' });
      setOcupado(false);
      setMsg(error ? { texto: erroDeConta(error), erro: true }
        : { texto: 'Se houver uma conta com esse e-mail, enviamos um link. Abra neste celular para escolher a senha nova.' });
      return;
    }
    if (senha.length < 8) return setMsg({ texto: 'A senha precisa de pelo menos 8 caracteres.', erro: true });
    if (criar && !nome.trim()) return setMsg({ texto: 'Diga como quer ser chamado.', erro: true });
    setOcupado(true);
    const { error } = criar
      ? await supabase.auth.signUp({
          email: email.trim(), password: senha, options: { data: { full_name: nome.trim() } },
        })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setOcupado(false);
    if (error) {
      setMsg({ texto: erroDeConta(error), erro: true });
    } else if (criar) {
      setMsg({ texto: 'Conta criada. Abra o e-mail neste celular e toque no link de confirmação para entrar.' });
      setModo('entrar');
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.fundo }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Tela contentContainerStyle={{ paddingTop: 96 }}>
        <View style={{ gap: esp[2], marginBottom: esp[4] }}>
          <Texto estilo="display" style={{ fontSize: 40, lineHeight: 44 }}>Ponto</Texto>
          <Texto suave>Quem está a caminho, em tempo real.</Texto>
        </View>
        {googleDisponivel && !esqueci ? (
          <>
            <Botao titulo={criar ? 'Criar conta com Google' : 'Entrar com Google'} tipo="secundario" largo
              carregando={ocupadoGoogle} onPress={google} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: esp[3] }}>
              <View style={{ flex: 1, height: 1, backgroundColor: c.borda }} />
              <Texto estilo="legenda" suave>ou com e-mail</Texto>
              <View style={{ flex: 1, height: 1, backgroundColor: c.borda }} />
            </View>
          </>
        ) : null}
        {criar ? <Campo rotulo="Seu nome" value={nome} onChangeText={setNome} autoComplete="name" textContentType="name" /> : null}
        <Campo rotulo="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
          keyboardType="email-address" textContentType="emailAddress" />
        {esqueci ? null : (
          <Campo rotulo="Senha" value={senha} onChangeText={setSenha} secureTextEntry
            autoComplete={criar ? 'new-password' : 'current-password'} ajuda={criar ? 'Mínimo de 8 caracteres.' : undefined} />
        )}
        {msg ? <Aviso texto={msg.texto} erro={msg.erro} /> : null}
        <Botao titulo={criar ? 'Criar conta' : esqueci ? 'Enviar link' : 'Entrar'} largo carregando={ocupado} onPress={enviar} />
        {modo === 'entrar' ? (
          <Botao titulo="Esqueci a senha" tipo="discreto" largo onPress={() => { setMsg(null); setModo('recuperar'); }} />
        ) : null}
        <Botao titulo={criar ? 'Já tenho conta' : esqueci ? 'Voltar' : 'Criar uma conta'} tipo="discreto" largo
          onPress={() => { setMsg(null); setModo(modo === 'entrar' ? 'criar' : 'entrar'); }} />
      </Tela>
    </KeyboardAvoidingView>
  );
}
