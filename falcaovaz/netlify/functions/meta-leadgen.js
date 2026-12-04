// LEADS DO META → RECRUTAMENTO (04/12/2026, pedido da Thais). Webhook "leadgen" da Página da Nova São Paulo.
// Cada candidato que preenche o formulário instantâneo de uma campanha de RECRUTAMENTO entra sozinho em rh_candidatos
// (Gestão → Recrutamento) como "A contatar", origem "Campanha Meta". meta_lead_id impede duplicar.
// Só entram formulários de recrutamento: os IDs em META_FORMS_RECRUTAMENTO (separados por vírgula) ou, se a variável
// não existir, formulários cujo NOME tenha "recrut" ou "corretor" — leads de imóveis da mesma Página são ignorados.
//   GET  (verificação do Meta): hub.mode=subscribe & hub.verify_token = META_VERIFY_TOKEN → devolve hub.challenge
//   POST (aviso de lead novo): assinatura X-Hub-Signature-256 conferida com META_APP_SECRET; busca o lead na Graph API
// Variáveis: SUPABASE_URL, SUPABASE_KEY, META_VERIFY_TOKEN, META_APP_SECRET, META_PAGE_TOKEN (token da Página com leads_retrieval),
//            META_FORMS_RECRUTAMENTO (opcional), META_RESPONSAVEL (opcional; padrão "Thais").
const crypto = require('crypto');
const GRAPH = 'https://graph.facebook.com';   // sem versão = versão padrão do app no Meta

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  if (event.httpMethod === 'GET') {
    const ok = q['hub.mode'] === 'subscribe' && process.env.META_VERIFY_TOKEN && q['hub.verify_token'] === process.env.META_VERIFY_TOKEN;
    return ok ? { statusCode: 200, body: String(q['hub.challenge'] || '') } : { statusCode: 403, body: 'forbidden' };
  }
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };
  const secret = process.env.META_APP_SECRET, token = process.env.META_PAGE_TOKEN, key = process.env.SUPABASE_KEY;
  if (!secret || !token || !key) { console.error('[meta-leadgen] faltam variáveis'); return { statusCode: 503, body: '' }; }
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64') : Buffer.from(event.body || '', 'utf8');
  const sig = String((event.headers || {})['x-hub-signature-256'] || '');
  const esperado = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return { statusCode: 401, body: '' };
  let b; try { b = JSON.parse(raw.toString('utf8')); } catch (e) { return { statusCode: 400, body: '' }; }

  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co';
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const formsOk = String(process.env.META_FORMS_RECRUTAMENTO || '').split(',').map(s => s.trim()).filter(Boolean);
  const g = async (path) => { const r = await fetch(`${GRAPH}/${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j.error || j).slice(0, 200)); return j; };
  const nomesForm = {};
  const ehRecrutamento = async (formId) => {
    if (formsOk.length) return formsOk.includes(String(formId));
    if (!(formId in nomesForm)) nomesForm[formId] = (await g(`${formId}?fields=name`).catch(() => ({}))).name || '';
    return /recrut|corretor/i.test(nomesForm[formId]);
  };
  const res = [];
  for (const en of b.entry || []) for (const ch of en.changes || []) {
    if (ch.field !== 'leadgen' || !ch.value || !ch.value.leadgen_id) continue;
    const v = ch.value;
    try {
      if (!(await ehRecrutamento(v.form_id))) { res.push({ lead: v.leadgen_id, ignorado: 'formulário não é de recrutamento' }); continue; }
      const lead = await g(`${v.leadgen_id}?fields=created_time,field_data,ad_name,campaign_name,form_id`);
      const campo = (...ks) => { for (const f of lead.field_data || []) if (ks.includes(String(f.name).toLowerCase())) return String((f.values || [])[0] || '').trim(); return ''; };
      const outros = (lead.field_data || []).filter(f => !['full_name', 'first_name', 'last_name', 'phone_number', 'email', 'nome', 'telefone'].includes(String(f.name).toLowerCase()))
        .map(f => `${f.name}: ${(f.values || []).join(', ')}`);
      const nome = campo('full_name', 'nome') || [campo('first_name'), campo('last_name')].filter(Boolean).join(' ') || 'Lead do Meta (sem nome)';
      let tel = campo('phone_number', 'telefone').replace(/\D/g, ''); if (tel.startsWith('55') && tel.length > 11) tel = tel.slice(2);
      const linha = { nome: nome.slice(0, 200), telefone: tel, email: campo('email').slice(0, 200), origem: 'Campanha Meta', responsavel: process.env.META_RESPONSAVEL || 'Thais',
        data_entrada: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), criado_por: 'Meta (automático)', meta_lead_id: String(v.leadgen_id),
        observacoes: [lead.campaign_name && `Campanha: ${lead.campaign_name}`, lead.ad_name && `Anúncio: ${lead.ad_name}`, nomesForm[v.form_id] && `Formulário: ${nomesForm[v.form_id]}`, ...outros].filter(Boolean).join(' · ').slice(0, 2000) };
      const r = await fetch(`${sb}/rest/v1/rh_candidatos?on_conflict=meta_lead_id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(linha) });
      res.push({ lead: v.leadgen_id, gravado: r.ok, status: r.status });
    } catch (e) { res.push({ lead: v.leadgen_id, erro: String(e.message).slice(0, 200) }); }
  }
  console.log('[meta-leadgen]', JSON.stringify(res));
  return { statusCode: 200, body: 'ok' };   // o Meta reenvia se não receber 200
};
