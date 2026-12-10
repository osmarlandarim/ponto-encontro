// T1/T2: entrar ou criar conta com e-mail e senha. (Google vem depois.)
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { supabase } from '../supabase';
import { Aviso, Botao, Campo, Tela, Texto } from '../componentes/ui';
import { esp, useCores } from '../tema';

export default function Entrar() {
  const c = useCores();
  const [modo, setModo] = useState<'entrar' | 'criar'>('entrar');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const criar = modo === 'criar';

  async function enviar() {
    setMsg(null);
    if (!email.includes('@')) return setMsg({ texto: 'Digite um e-mail válido.', erro: true });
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
      const texto = /invalid login/i.test(error.message) ? 'E-mail ou senha incorretos.'
        : /not confirmed/i.test(error.message) ? 'Confirme seu e-mail pelo link que enviamos e tente de novo.'
        : /already registered/i.test(error.message) ? 'Já existe conta com esse e-mail. Toque em Entrar.'
        : error.message;
      setMsg({ texto, erro: true });
    } else if (criar) {
      setMsg({ texto: 'Conta criada. Abra o e-mail de confirmação e depois entre aqui.' });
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
        {criar ? <Campo rotulo="Seu nome" value={nome} onChangeText={setNome} autoComplete="name" textContentType="name" /> : null}
        <Campo rotulo="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
          keyboardType="email-address" textContentType="emailAddress" />
        <Campo rotulo="Senha" value={senha} onChangeText={setSenha} secureTextEntry
          autoComplete={criar ? 'new-password' : 'current-password'} ajuda={criar ? 'Mínimo de 8 caracteres.' : undefined} />
        {msg ? <Aviso texto={msg.texto} erro={msg.erro} /> : null}
        <Botao titulo={criar ? 'Criar conta' : 'Entrar'} largo carregando={ocupado} onPress={enviar} />
        <Botao titulo={criar ? 'Já tenho conta' : 'Criar uma conta'} tipo="discreto" largo
          onPress={() => { setMsg(null); setModo(criar ? 'entrar' : 'criar'); }} />
      </Tela>
    </KeyboardAvoidingView>
  );
}
