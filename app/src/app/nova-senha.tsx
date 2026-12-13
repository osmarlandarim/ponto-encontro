// T2 · Nova senha, depois do link "Esqueci a senha" (recuperacao.ts).
import { useState } from 'react';
import { Alert } from 'react-native';
import { Redirect, router } from 'expo-router';
import { supabase } from '../supabase';
import { erroDeConta } from '../formato';
import { emRecuperacao, marcarRecuperacao } from '../recuperacao';
import { Botao, Campo, Tela, Texto } from '../componentes/ui';

export default function NovaSenha() {
  const [pode] = useState(emRecuperacao);
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  if (!pode) return <Redirect href="/" />;

  async function salvar() {
    if (senha.length < 8) return setErro('A senha precisa de pelo menos 8 caracteres.');
    if (senha !== repetida) return setErro('As duas senhas não são iguais.');
    setErro('');
    setOcupado(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setOcupado(false);
    if (error) return setErro(erroDeConta(error));
    marcarRecuperacao(false);
    Alert.alert('Senha trocada', 'Use a senha nova da próxima vez que entrar.');
    router.replace('/');
  }

  return (
    <Tela semTopo>
      <Texto suave>Escolha a senha nova da sua conta.</Texto>
      <Campo rotulo="Senha nova" value={senha} onChangeText={setSenha} secureTextEntry autoComplete="new-password"
        textContentType="newPassword" ajuda="Mínimo de 8 caracteres." />
      <Campo rotulo="Repita a senha" value={repetida} onChangeText={setRepetida} secureTextEntry autoComplete="new-password"
        textContentType="newPassword" erro={erro || undefined} />
      <Botao titulo="Salvar senha" largo carregando={ocupado} onPress={salvar} />
    </Tela>
  );
}
