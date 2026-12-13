// T2 · Nova senha. Chega aqui pelo link "Esqueci a senha" (recuperacao.ts) ou
// pelo Perfil, e aí a senha atual é pedida.
import { useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../supabase';
import { useSessao } from '../sessao';
import { erroDeConta } from '../formato';
import { emRecuperacao, marcarRecuperacao } from '../recuperacao';
import { Aviso, Botao, Campo, Tela, Texto } from '../componentes/ui';

type Onde = 'atual' | 'nova' | 'repetida' | 'geral';

export default function NovaSenha() {
  const [peloLink] = useState(emRecuperacao);
  const email = useSessao()?.user.email;
  const [atual, setAtual] = useState('');
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<{ onde: Onde; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const erroEm = (onde: Onde) => (erro?.onde === onde ? erro.texto : undefined);
  const falhou = (onde: Onde, texto: string) => setErro({ onde, texto });

  async function trocar() {
    if (!peloLink) {
      // Entrar de novo é como o Supabase confere a senha atual
      const { error } = await supabase.auth.signInWithPassword({ email: email ?? '', password: atual });
      if (error) {
        const errada = /invalid.login|invalid_credentials/i.test(`${error.code ?? ''} ${error.message}`);
        return falhou(errada ? 'atual' : 'geral', errada ? 'Senha atual incorreta.' : erroDeConta(error));
      }
    }
    const { error } = await supabase.auth.updateUser({ password: senha });
    if (error) return falhou('geral', erroDeConta(error));
    marcarRecuperacao(false);
    // Quem estava com a conta aberta em outro aparelho precisa da senha nova
    await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
    Alert.alert('Senha trocada', 'Use a senha nova da próxima vez que entrar. Se você usa o Ponto em outro aparelho, entre de novo nele.');
    if (peloLink || !router.canGoBack()) router.replace('/');
    else router.back();
  }

  async function salvar() {
    if (!peloLink && !atual) return falhou('atual', 'Digite sua senha atual.');
    if (senha.length < 8) return falhou('nova', 'A senha precisa de pelo menos 8 caracteres.');
    if (senha !== repetida) return falhou('repetida', 'As duas senhas não são iguais.');
    if (!peloLink && senha === atual) return falhou('nova', 'Essa já é a sua senha atual. Escolha outra.');
    setErro(null);
    setOcupado(true);
    try {
      await trocar();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Tela semTopo>
      {peloLink ? <Texto suave>Escolha a senha nova da sua conta.</Texto> : (
        <Campo rotulo="Senha atual" value={atual} onChangeText={setAtual} secureTextEntry autoComplete="current-password"
          textContentType="password" erro={erroEm('atual')}
          ajuda={'Não lembra? Saia da conta e toque em "Esqueci a senha" na tela de entrada.'} />
      )}
      <Campo rotulo="Senha nova" value={senha} onChangeText={setSenha} secureTextEntry autoComplete="new-password"
        textContentType="newPassword" ajuda="Mínimo de 8 caracteres." erro={erroEm('nova')} />
      <Campo rotulo="Repita a senha nova" value={repetida} onChangeText={setRepetida} secureTextEntry autoComplete="new-password"
        textContentType="newPassword" erro={erroEm('repetida')} />
      {erroEm('geral') ? <Aviso texto={erroEm('geral')!} erro /> : null}
      <Botao titulo="Salvar senha" largo carregando={ocupado} onPress={salvar} />
    </Tela>
  );
}
