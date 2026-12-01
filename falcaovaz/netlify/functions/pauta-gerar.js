// PAUTA AUTOMÁTICA (01/12/2026): agendada (netlify.toml) de segunda a sexta às 6h de SP — refaz o retrato do mês e as sugestões
// da próxima ocorrência de cada reunião (decididas ficam; a notícia é pesquisada 1 vez por quinzena). Dispara a função de fundo.
// Função agendada NÃO pode ser chamada por URL em produção: o botão do portal usa pauta-agora.js.
const crypto = require('crypto');
exports.handler = async () => {
  const key = process.env.SUPABASE_KEY; if (!key) return { statusCode: 503 };
  const r = await fetch((process.env.URL || 'https://falcaovaz.netlify.app') + '/.netlify/functions/pauta-gerar-background',
    { method: 'POST', headers: { 'x-pauta': crypto.createHash('sha256').update(key + '|pauta-gerar').digest('hex') }, body: '{}' });
  console.log('[pauta-gerar] fundo:', r.status);
  return { statusCode: 200 };
};
