# Página do convite

Página aberta pelo link `https://convite.<dominio>/e/<invite_code>` quando o app não está instalado. Ainda não criada.

O que ela faz está na seção 11 da [SPEC.md](../docs/SPEC.md): mostra o evento com `get_invite`, gera a pré-visualização do WhatsApp (Open Graph) e leva às lojas. Também hospeda os arquivos `apple-app-site-association` e `assetlinks.json`, que fazem o link abrir direto no app.

Pendente: a P8 da spec (responder ao convite pela web, sem o app) define se a página também terá login.
