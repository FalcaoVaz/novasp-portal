// Botão "Atualizar números" da apresentação da pauta (01/12/2026): só admin do portal (rpc pauta_eh_admin com o token da pessoa).
// Dispara a função de fundo (toda a pauta ou só uma reunião: {reuniao:'felippe'}). Não devolve dados; a tela relê em ~1 min.
const crypto = require('crypto');
const ORIGENS = ['https://novasp.netlify.app'];
const cors = o => ({ 'Access-Control-Allow-Origin': ORIGENS.includes(o) || /^https:\/\/[a-z0-9-]+--novasp\.netlify\.app$/.test(o || '') ? o : ORIGENS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' });
exports.handler = async (event) => {
  const Hc = cors((event.headers || {}).origin);
  const resp = (s, o) => ({ statusCode: s, headers: { ...Hc, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: Hc, body: '' };
  if (event.httpMethod !== 'POST') return resp(405, { ok: false });
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY;
  const auth = (event.headers || {}).authorization || '';
  if (!key || !anon) return resp(503, { ok: false });
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return resp(401, { ok: false, erro: 'login' });
  const r = await fetch(`${sb}/rest/v1/rpc/pauta_eh_admin`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok || (await r.json()) !== true) return resp(403, { ok: false, erro: 'sem acesso' });
  let reuniao = ''; try { reuniao = String(JSON.parse(event.body || '{}').reuniao || '').replace(/[^a-z]/g, '').slice(0, 20); } catch (e) { /* */ }
  const b = await fetch((process.env.URL || 'https://falcaovaz.netlify.app') + '/.netlify/functions/pauta-gerar-background',
    { method: 'POST', headers: { 'x-pauta': crypto.createHash('sha256').update(key + '|pauta-gerar').digest('hex') }, body: JSON.stringify(reuniao ? { reuniao } : {}) });
  return resp(200, { ok: b.status === 202 || b.ok });
};
