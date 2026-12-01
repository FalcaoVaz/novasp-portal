// Botão "✉ Testar e-mail" da apresentação da pauta (02/12/2026): só admin (rpc pauta_eh_admin). Manda o e-mail da próxima
// ocorrência da reunião SÓ para quem pediu (o e-mail do login), para conferir antes de ligar o envio automático.
const C = require('./pauta-email-core.js');
const ORIGENS = ['https://novasp.netlify.app'];
const cors = o => ({ 'Access-Control-Allow-Origin': ORIGENS.includes(o) || /^https:\/\/[a-z0-9-]+--novasp\.netlify\.app$/.test(o || '') ? o : ORIGENS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' });
exports.handler = async (event) => {
  const Hc = cors((event.headers || {}).origin);
  const resp = (s, o) => ({ statusCode: s, headers: { ...Hc, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: Hc, body: '' };
  if (event.httpMethod !== 'POST') return resp(405, { ok: false });
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY, rk = process.env.RESEND_API_KEY;
  const auth = (event.headers || {}).authorization || '';
  if (!key || !anon || !rk) return resp(503, { ok: false });
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return resp(401, { ok: false, erro: 'login' });
  const r = await fetch(`${sb}/rest/v1/rpc/pauta_eh_admin`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok || (await r.json()) !== true) return resp(403, { ok: false, erro: 'sem acesso' });
  const u = await fetch(`${sb}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } }).then(x => x.json()).catch(() => ({}));
  if (!u || !u.email) return resp(400, { ok: false, erro: 'e-mail do login não encontrado' });
  let k = ''; try { k = String(JSON.parse(event.body || '{}').reuniao || ''); } catch (e) { /* */ }
  if (!C.REU[k]) return resp(400, { ok: false, erro: 'reunião' });
  let dia = C.spHoje(); for (let i = 0; i < 15 && !C.ehHoje(C.REU[k], dia); i++) dia = new Date(dia.getTime() + 864e5);
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  const d = await C.destinatarios(rest, k);
  const e = await C.enviar({ rest, rk, k, dia, para: [u.email], momento: 'teste', quem: u.email });
  return resp(200, { ok: e.ok, para: u.email, participantes: d.para.length, sem_email: d.falta });
};
