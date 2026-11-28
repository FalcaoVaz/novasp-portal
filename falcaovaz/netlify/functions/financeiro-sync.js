// ÁREA DO FINANCEIRO (28/11/2026): dispara a função de fundo financeiro-sync-background.
//  · agendada (netlify.toml) 4x por dia: 7h40, 11h40, 14h40 e 17h40 de SP
//  · botão "Atualizar agora" do portal: POST com o token de quem pede; só passa se financeiro_pode() (com o token da pessoa)
const crypto = require('crypto');
const ORIGENS = ['https://novasp.netlify.app'];
const cors = o => ({ 'Access-Control-Allow-Origin': ORIGENS.includes(o) || /^https:\/\/[a-z0-9-]+--novasp\.netlify\.app$/.test(o || '') ? o : ORIGENS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' });
exports.handler = async (event) => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY;
  if (!key) return { statusCode: 503 };
  const disparar = () => fetch((process.env.URL || 'https://falcaovaz.netlify.app') + '/.netlify/functions/financeiro-sync-background',
    { method: 'POST', headers: { 'x-sync': crypto.createHash('sha256').update(key + '|financeiro-sync').digest('hex') } });
  const hdr = event && event.headers || {};
  let corpo = {}; try { corpo = JSON.parse((event && event.body) || '{}'); } catch (_) {}
  if (!hdr.authorization && corpo && corpo.next_run) {   // execução agendada (o Netlify manda {next_run})
    const r = await disparar(); console.log('[financeiro-sync] agendada → fundo', r.status); return { statusCode: 200 };
  }
  const Hc = cors(hdr.origin), resp = (s, o) => ({ statusCode: s, headers: { ...Hc, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: Hc, body: '' };
  if (event.httpMethod !== 'POST' || !anon) return resp(405, { ok: false });
  const auth = hdr.authorization || '';
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return resp(401, { ok: false, erro: 'login' });
  const r = await fetch(`${sb}/rest/v1/rpc/financeiro_pode`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok || (await r.json()) !== true) return resp(403, { ok: false, erro: 'sem acesso' });
  const st = await fetch(`${sb}/rest/v1/fin_sync?select=situacao,inicio&id=eq.1`, { headers: { apikey: key, Authorization: 'Bearer ' + key } }).then(x => x.json()).then(x => x[0] || {});
  if (st.situacao === 'atualizando' && st.inicio && Date.now() - new Date(st.inicio) < 15 * 60e3) return resp(200, { ok: true, ja: true });
  const b = await disparar();
  return resp(200, { ok: b.status === 202 || b.ok });
};
