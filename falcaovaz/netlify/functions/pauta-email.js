// E-MAIL DA PAUTA (02/12/2026): agendada (netlify.toml) de segunda a sexta às 7h30 de SP. Para cada reunião que acontece HOJE,
// manda aos participantes o lembrete com retrato do mês, pauta e notícia aprovada (pauta-email-core.js).
// Só envia com PAUTA_EMAIL_ATIVO=1. PAUTA_EMAIL_PARA (opcional, e-mails separados por vírgula) substitui os destinatários (teste).
const C = require('./pauta-email-core.js');
exports.handler = async () => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, rk = process.env.RESEND_API_KEY;
  if (process.env.PAUTA_EMAIL_ATIVO !== '1') { console.log('[pauta-email] desligado (PAUTA_EMAIL_ATIVO)'); return { statusCode: 204 }; }
  if (!key || !rk) return { statusCode: 503 };
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  const hoje = C.spHoje(), res = {};
  for (const k of C.ORDEM) {
    if (!C.ehHoje(C.REU[k], hoje)) continue;
    try {
      const d = await C.destinatarios(rest, k);
      const para = process.env.PAUTA_EMAIL_PARA ? process.env.PAUTA_EMAIL_PARA.split(',').map(s => s.trim()).filter(Boolean) : d.para;
      res[k] = { ...(await C.enviar({ rest, rk, k, dia: hoje, para, quem: 'automático 7h30' })), para: para.length, sem_email: d.falta };
    } catch (e) { res[k] = { erro: String(e.message).slice(0, 200) }; }
  }
  console.log('[pauta-email]', JSON.stringify(res));
  return { statusCode: 200 };
};
