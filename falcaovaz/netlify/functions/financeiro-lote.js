// Correção em lote do FINANCEIRO (29/11/2026 — fase 3). Ponte entre o executor que roda NA ABA DO IMOVIEW (app.imoview.com.br,
// sessão de quem aprovou) e o banco do portal. Autenticação = CÓDIGO do lote gerado na aprovação (financeiro_lote_aprovar):
// só o hash fica no banco, vale 12 h e só para lote aprovado/em execução. Sem o código, nada é lido nem gravado.
//   POST {acao:'abrir', codigo}                       → {lote:{id,tipo,titulo,aprovado_por}, itens:[pendentes]}
//   POST {acao:'resultado', codigo, item, situacao, mensagem}   (situacao: ok | erro | pulado)
//   POST {acao:'fim', codigo, executado_por}          → fecha o lote se não sobrou pendente
// Variáveis: SUPABASE_URL, SUPABASE_KEY.
const crypto = require('crypto');
const ORIGENS = ['https://app.imoview.com.br', 'https://novasp.netlify.app'];
const cors = o => ({ 'Access-Control-Allow-Origin': ORIGENS.includes(o) ? o : ORIGENS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' });

exports.handler = async (event) => {
  const H0 = cors(event.headers.origin || event.headers.Origin);
  const out = (s, b) => ({ statusCode: s, headers: { ...H0, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: H0 };
  if (event.httpMethod !== 'POST') return out(405, { ok: false, erro: 'método' });
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY;
  if (!key) return out(503, { ok: false, erro: 'config' });
  let b; try { b = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { ok: false, erro: 'json' }); }
  const codigo = String(b.codigo || '').trim().toLowerCase();
  if (!/^[0-9a-f]{36}$/.test(codigo)) return out(401, { ok: false, erro: 'código inválido' });
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  const hash = crypto.createHash('sha256').update(codigo).digest('hex');
  const [lote] = await rest(`fin_lotes?select=id,tipo,titulo,situacao,aprovado_por,token_expira,inicio&token_hash=eq.${hash}&limit=1`).then(r => r.json());
  if (!lote || !['aprovado', 'executando'].includes(lote.situacao)) return out(401, { ok: false, erro: 'código não confere ou lote não está aprovado' });
  if (!lote.token_expira || new Date(lote.token_expira) < new Date()) return out(401, { ok: false, erro: 'código vencido — gere outro no portal' });
  const agora = new Date().toISOString();

  if (b.acao === 'abrir') {
    if (lote.situacao === 'aprovado') await rest(`fin_lotes?id=eq.${lote.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ situacao: 'executando', inicio: lote.inicio || agora }) });
    const itens = await rest(`fin_lote_itens?select=id,contrato,antes,depois,motivo&lote_id=eq.${lote.id}&situacao=eq.pendente&order=id`).then(r => r.json());
    return out(200, { ok: true, lote: { id: lote.id, tipo: lote.tipo, titulo: lote.titulo, aprovado_por: lote.aprovado_por }, itens });
  }
  if (b.acao === 'resultado') {
    if (!['ok', 'erro', 'pulado'].includes(b.situacao) || !Number.isInteger(b.item)) return out(400, { ok: false, erro: 'resultado inválido' });
    // só item pendente DESTE lote (não deixa reescrever resultado nem mexer em outro lote)
    const r = await rest(`fin_lote_itens?id=eq.${b.item}&lote_id=eq.${lote.id}&situacao=eq.pendente`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ situacao: b.situacao, mensagem: String(b.mensagem || '').slice(0, 500), executado_em: agora }) });
    const v = await r.json().catch(() => []);
    return out(r.ok && v.length ? 200 : 409, { ok: r.ok && v.length > 0 });
  }
  if (b.acao === 'fim') {
    const itens = await rest(`fin_lote_itens?select=situacao&lote_id=eq.${lote.id}`).then(r => r.json());
    const n = {}; itens.forEach(i => { n[i.situacao] = (n[i.situacao] || 0) + 1; });
    const fim = !n.pendente;
    await rest(`fin_lotes?id=eq.${lote.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ resumo: n, executado_por: String(b.executado_por || '').slice(0, 120), ...(fim ? { situacao: 'concluido', fim: agora, token_hash: null, token_expira: null } : {}) }) });
    return out(200, { ok: true, resumo: n, concluido: fim });
  }
  return out(400, { ok: false, erro: 'ação' });
};
