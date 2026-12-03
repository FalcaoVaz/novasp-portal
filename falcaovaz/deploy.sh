#!/bin/bash
# Deploy do SISTEMA JURÍDICO (falcaovaz.netlify.app) pela linha de comando — substitui o zip arrastado no painel (17/11/2026).
#   ./deploy.sh             → publica DIRETO em produção (padrão desde 03/12/2026, pedido do Rodrigo)
#   ./deploy.sh --rascunho  → publica só um rascunho (URL de teste) e pergunta se vai para produção
# Vai para o ar: public/ (páginas) + netlify/functions (funções, empacotadas com esbuild pelo netlify.toml).
# As chaves (ANTHROPIC_API_KEY, SUPABASE_KEY etc.) ficam nas variáveis do site no Netlify — o deploy não mexe nelas.
# Pasta ligada ao site "falcaovaz" (netlify link --name falcaovaz; estado em .netlify/, fora do git).
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH"
cd "$(dirname "$0")"

msg="${MSG:-$(git log -1 --format='%h %s' 2>/dev/null | cut -c1-120)}"
if [ "${1:-}" = "--rascunho" ]; then
  echo "── Rascunho (não muda o site no ar) ──"
  netlify deploy --dir=public --functions=netlify/functions --message "rascunho: $msg"
  echo
  read -r -p "Publicar em PRODUÇÃO (falcaovaz.netlify.app)? [s/N] " ok
  [ "$ok" = "s" ] || [ "$ok" = "S" ] || { echo "Não publicado."; exit 0; }
fi
echo "── Produção ──"
netlify deploy --prod --dir=public --functions=netlify/functions --message "$msg"
