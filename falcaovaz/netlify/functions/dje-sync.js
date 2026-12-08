// DOMICÍLIO JUDICIAL ELETRÔNICO — busca agendada das intimações e citações da NovaSP (08/12/2026).
// Só LISTA (não dá ciência). Últimos 14 dias + reconsulta das ainda em curso. Agenda no netlify.toml.
const D = require('./dje-core.js');
exports.handler = async () => {
  const rest = D.restServico();
  const [c] = await rest('dje_config?select=id&id=eq.1').then(r => r.json()).catch(() => []);
  if (!c) return { statusCode: 200, body: 'sem credencial' };
  try { const n = await D.sincronizar(rest, await D.contexto(rest), { dias: 14 }); return { statusCode: 200, body: 'ok ' + n }; }
  catch (e) {
    await rest('dje_config?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ultimo_erro: String(e.message).slice(0, 300) }) }).catch(() => {});
    return { statusCode: 200, body: 'erro: ' + e.message };
  }
};
