// ÁREA DO FINANCEIRO (28/11/2026): agendada (netlify.toml) 4x por dia — 7h40, 11h40, 14h40 e 17h40 de SP — dispara a função de fundo.
// Função agendada NÃO pode ser chamada por URL em produção (o Netlify devolve 403): o botão do portal usa financeiro-agora.js.
const crypto = require('crypto');
exports.handler = async () => {
  const key = process.env.SUPABASE_KEY; if (!key) return { statusCode: 503 };
  const r = await fetch((process.env.URL || 'https://falcaovaz.netlify.app') + '/.netlify/functions/financeiro-sync-background',
    { method: 'POST', headers: { 'x-sync': crypto.createHash('sha256').update(key + '|financeiro-sync').digest('hex') } });
  console.log('[financeiro-sync] fundo:', r.status);
  return { statusCode: 200 };
};
