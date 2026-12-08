// E-mail da pauta pelo portal (só admin — rpc pauta_eh_admin):
//   • modo 'teste' (botão ✉): manda o e-mail da próxima ocorrência SÓ para quem pediu (o e-mail do login);
//   • modo 'participantes' (03/12/2026): botão "Aprovar e enviar" — o Rodrigo aprova a apresentação final (normalmente antes da
//     reunião) e o e-mail vai a todos os participantes. Uma vez por reunião (pauta_envios momento 'antes'); reenviar: true manda de novo.
//   • modos 'ata' e 'ata-teste' (08/12/2026): ATA depois da reunião (dia = data da reunião, já passada ou hoje) — encaminhamentos com
//     responsável, pontos levados, pauta e números. 'ata' vai aos participantes (momento 'depois'); 'ata-teste' só para quem pediu.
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
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) { /* */ }
  const k = String(b.reuniao || ''), modo = ['participantes', 'ata', 'ata-teste'].includes(b.modo) ? b.modo : 'teste';
  if (!C.REU[k]) return resp(400, { ok: false, erro: 'reunião' });
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  const d = await C.destinatarios(rest, k);
  if (modo === 'ata' || modo === 'ata-teste') {
    // dia da reunião: o pedido (até 30 dias para trás) ou a última ocorrência até hoje
    const hoje = C.spHoje(); let dia = null;
    const m = String(b.dia || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (C.ehHoje(C.REU[k], d) && d <= hoje && hoje - d <= 30 * 864e5) dia = d; }
    if (!dia) { dia = hoje; for (let i = 0; i < 22 && !C.ehHoje(C.REU[k], dia); i++) dia = new Date(dia.getTime() - 864e5); }
    if (modo === 'ata-teste') { const e = await C.enviar({ rest, rk, k, dia, para: [u.email], momento: 'teste', quem: u.email, ata: true }); return resp(200, { ok: e.ok, para: u.email, erro: e.ok ? undefined : 'Resend ' + e.status }); }
    if (!d.para.length) return resp(200, { ok: false, erro: 'nenhum participante com e-mail' });
    const e = await C.enviar({ rest, rk, k, dia, para: d.para, momento: 'depois', quem: u.email, ata: true });
    return resp(200, { ok: e.ok, enviados: d.para.length, sem_email: d.falta, erro: e.ok ? undefined : 'Resend ' + e.status });
  }
  let dia = C.spHoje(); for (let i = 0; i < 15 && !C.ehHoje(C.REU[k], dia); i++) dia = new Date(dia.getTime() + 864e5);
  if (modo === 'teste') {
    const e = await C.enviar({ rest, rk, k, dia, para: [u.email], momento: 'teste', quem: u.email });
    return resp(200, { ok: e.ok, para: u.email, participantes: d.para.length, sem_email: d.falta });
  }
  // participantes: próxima ocorrência da reunião (hoje, se for hoje)
  const ja = await rest(`pauta_envios?select=id&reuniao=eq.${C.REU[k].aba}&data_reuniao=eq.${C.iso(C.segunda(dia))}&momento=eq.antes&resultado=like.ok*`).then(x => x.json()).catch(() => []);
  if (Array.isArray(ja) && ja.length && !b.reenviar) return resp(200, { ok: false, pulado: 'já enviado', ja_enviado: true });
  if (!d.para.length) return resp(200, { ok: false, erro: 'nenhum participante com e-mail' });
  const e = await C.enviar({ rest, rk, k, dia, para: d.para, momento: 'antes', quem: u.email });
  return resp(200, { ok: e.ok, enviados: d.para.length, sem_email: d.falta, erro: e.ok ? undefined : 'Resend ' + e.status });
};
