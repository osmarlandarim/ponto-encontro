// As 3 abas nativas: Eventos, Pessoas e Perfil.
import { NativeTabs } from 'expo-router/native-tabs';
import { fonte, useCores } from '../../tema';

export default function Abas() {
  const c = useCores();
  return (
    <NativeTabs
      backgroundColor={c.superficie}
      tintColor={c.destaque}
      iconColor={{ default: c.textoSuave, selected: c.destaqueTexto }}
      indicatorColor={c.destaqueSuave}
      labelStyle={{
        default: { fontFamily: fonte.semi, fontSize: 12, color: c.textoSuave },
        selected: { fontFamily: fonte.semi, fontSize: 12, color: c.texto },
      }}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Eventos</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="pessoas">
        <NativeTabs.Trigger.Label>Pessoas</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.2" md="group" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="perfil">
        <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="account_circle" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
