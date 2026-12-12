// Metas 2027 (12/12/2026) — dados da tela Gestão › 🎯 Metas 2027 do portal (js/36-metas-2027.js).
// Quem chama: o portal, com o login do usuário (Authorization: Bearer <jwt do Supabase>). A função descobre quem é e devolve SÓ a parte dele:
//   diretoria (chave 'diretoria' em metas_2027_lideres: Rodrigo e Durval) → todas as metas, marcos e equipes de venda;
//   líder → metas/marcos com a chave dele (metas_2027_lideres) e só as equipes de venda dele.
// Metas e realizado fechado: tabelas metas_2027 / marcos_2027 (carregadas do JSON do planejamento todo dia 2).
// Parcial do mês de vendas: NSP Intelligence /api/interno/metas-vendas (HMAC com PAUTA_SECRET, como a pauta).
// Variáveis: SUPABASE_URL, SUPABASE_KEY, SUPABASE_ANON_KEY, PAUTA_SECRET, INTEL_URL (padrão nspintel.netlify.app).
const crypto = require('crypto');
const ORIGENS = ['https://novasp.netlify.app'];

exports.handler = async (event) => {
  const o = (event.headers || {}).origin;
  const Hc = { 'Access-Control-Allow-Origin': ORIGENS.includes(o) || /^https:\/\/[a-z0-9-]+--novasp\.netlify\.app$/.test(o || '') ? o : ORIGENS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' };
  const resp = (s, b) => ({ statusCode: s, headers: { ...Hc, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: Hc, body: '' };
  if (event.httpMethod !== 'POST') return resp(405, { ok: false });
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY;
  if (!key || !anon) return resp(503, { ok: false, erro: 'configuração' });
  const auth = (event.headers || {}).authorization || '';
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return resp(401, { ok: false, erro: 'login' });
  try {
    const u = await fetch(`${sb}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } }).then(r => r.ok ? r.json() : null).catch(() => null);
    const email = String((u && u.email) || '').toLowerCase();
    if (!email) return resp(401, { ok: false, erro: 'login' });
    const H = { apikey: key, Authorization: 'Bearer ' + key };
    const get = q => fetch(`${sb}/rest/v1/${q}`, { headers: H }).then(r => { if (!r.ok) throw new Error(q.split('?')[0] + ' ' + r.status); return r.json(); });
    const [usr] = await get(`usuarios?select=id,nome&email=ilike.${encodeURIComponent(email.replace(/[\\%_]/g, '\\$&'))}&ativo=not.is.false&limit=1`);
    if (!usr) return resp(403, { ok: false, erro: 'sem acesso' });
    const lid = await get(`metas_2027_lideres?select=chave,equipes&usuario_id=eq.${usr.id}`);
    const diretoria = lid.some(l => l.chave === 'diretoria');
    const chaves = lid.map(l => l.chave).filter(c => c !== 'diretoria'), equipes = [...new Set(lid.flatMap(l => l.equipes || []))];
    if (!diretoria && !chaves.length) return resp(200, { ok: true, diretoria: false, chaves: [], metas: [], marcos: [], vendas: null });
    const filtro = diretoria ? '' : `&chaves=ov.{${chaves.join(',')}}`;
    const [metas, marcos] = await Promise.all([
      get(`metas_2027?select=id,area,lider,indicador,unidade,meta,sentido,base_2026,fonte,obs,realizado,atualizado_em&order=ordem.asc${filtro}`),
      get(`marcos_2027?select=id,marco,responsavel,prazo,status,obs&order=prazo.asc,ordem.asc${filtro}`),
    ]);
    let vendas = null;
    if (diretoria || equipes.length) {
      const seg = process.env.PAUTA_SECRET || '';
      if (seg.length >= 32) {
        const m = Math.floor(Date.now() / 60000), sig = crypto.createHmac('sha256', seg).update(`pauta|${m}`).digest('hex');
        const r = await fetch((process.env.INTEL_URL || 'https://nspintel.netlify.app') + '/api/interno/metas-vendas',
          { method: 'POST', headers: { 'x-pauta': `${m}.${sig}`, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(20000) }).catch(e => ({ ok: false, status: 0, e }));
        if (r.ok) {
          const j = await r.json();
          const pode = e => diretoria || equipes.includes(e);   // nada de números de outras equipes para o gerente
          vendas = { mes_atual: j.mes_atual, mes_anterior: j.mes_anterior, gerado_em: j.gerado_em,
            meses: (j.meses || []).filter(x => pode(x.equipe)), vendas: (j.vendas || []).filter(x => pode(x.equipe)) };
        } else vendas = { erro: `Intelligence respondeu ${r.status}` };
      } else vendas = { erro: 'PAUTA_SECRET não configurada' };
    }
    return resp(200, { ok: true, diretoria, nome: usr.nome, chaves, equipes: diretoria ? null : equipes, metas, marcos, vendas });
  } catch (e) {
    console.error('[metas-2027]', e.message);
    return resp(500, { ok: false, erro: e.message });
  }
};
