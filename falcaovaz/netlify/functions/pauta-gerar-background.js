// PAUTA AUTOMÁTICA das reuniões do Rodrigo (01/12/2026). Função de FUNDO (até 15 min), disparada por pauta-gerar.js (agendada,
// segunda 6h de SP) e por pauta-agora.js (botão "Atualizar" da tela, só admin). Para a PRÓXIMA ocorrência de cada reunião:
//   • retrato do mês até hoje → pauta_retratos (informação, sempre visível)
//   • sugestões fora da meta  → pauta_sugestoes (status 'pendente'; o Rodrigo aprova/recusa na tela)
//   • notícia da quinzena     → pauta_noticias (1 por área a cada 15 dias, pesquisa com o Claude) + sugestão tipo 'noticia'
// Fontes: NSP Intelligence (/api/interno/pauta, HMAC com PAUTA_SECRET) para venda/locação por equipe; banco do portal para
// locação (imoview_contratos, cobranca_aberto, fin_*), jurídico (prazos, processos, andamentos, chamados) e administração
// (manutencao_chamados/andamentos, chaves_processos, fin_*). Metas: tabela metas (sem meta → média dos 3 meses anteriores).
// Variáveis: SUPABASE_URL, SUPABASE_KEY, PAUTA_SECRET, INTEL_URL (padrão nspintel.netlify.app), ANTHROPIC_API_KEY (notícias).
const crypto = require('crypto');

// mesma configuração do portal (js/08-pauta.js — PAUTA_CFG/âncoras de paridade); locação = sexta, semanal (Rodrigo 01/12/2026)
const REUNIOES = {
  felippe:    { aba: 'PAUTA_FELIPPE',    dow: 4, quinzenal: 'p5a',   area: 'vendas',   titulo: '1:1 Felippe',          equipes: ['Equipe Felippe'] },
  emilia:     { aba: 'PAUTA_EMILIA',     dow: 4, quinzenal: 'p5a',   area: 'vendas',   titulo: '1:1 Emília',           equipes: ['Equipe Emília Vitória'] },
  renata:     { aba: 'PAUTA_RENATA',     dow: 4, quinzenal: 'p5b',   area: 'vendas',   titulo: '1:1 Renata (Moema)',   equipes: ['Equipe Águia', 'Equipe Fenix'] },
  christiane: { aba: 'PAUTA_CHRISTIANE', dow: 4, quinzenal: 'p5b',   area: 'vendas',   titulo: '1:1 Christiane',       equipes: ['Equipe Christiane'] },
  quarta:     { aba: 'PAUTA_QUARTA',     dow: 3, quinzenal: 'adm',   area: 'adm',      titulo: 'Administração' },
  juridico:   { aba: 'PAUTA_JURIDICO',   dow: 3, quinzenal: 'jur',   area: 'juridico', titulo: 'Jurídico' },
  locacao:    { aba: 'PAUTA_LOCACAO',    dow: 5, quinzenal: null,    area: 'locacao',  titulo: 'Follow-up de locação' },
  terca:      { aba: 'PAUTA_TERCA',      dow: 2, quinzenal: null,    area: 'mkt',      titulo: 'Marketing' },   // 02/12/2026
};
const EQUIPES_VENDA = ['Equipe Felippe', 'Equipe Emília Vitória', 'Equipe Águia', 'Equipe Fenix', 'Equipe Christiane'];
const NOTICIA_AREAS = { vendas: 'mercado imobiliário residencial de venda em São Paulo (preços, lançamentos, crédito imobiliário, juros, financiamento, ITBI)',
  juridico: 'direito imobiliário no Brasil (lei do inquilinato, condomínio, decisões do STJ/TJSP sobre locação e compra e venda, despejo, cartórios, reforma tributária no imobiliário)',
  mkt: 'marketing imobiliário no Brasil (portais Grupo ZAP/OLX, Imovelweb, Chaves na Mão, anúncios no Meta/Google, uso de IA em anúncios, comportamento de quem procura imóvel)',
  adm: 'administração de imóveis e condomínios no Brasil (custos de manutenção, seguros, IGP-M/IPCA e reajustes, inadimplência, regras de condomínio, tecnologia para imobiliárias)' };

// ── datas (America/Sao_Paulo = UTC−3, sem horário de verão) ──
const SP = 3 * 3600e3, SEMANA = 6048e5;
const spHoje = () => { const d = new Date(Date.now() - SP); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
const iso = d => d.toISOString().slice(0, 10);
const addD = (d, n) => new Date(d.getTime() + n * 864e5);
const segunda = d => addD(d, -(((d.getUTCDay() || 7)) - 1));
// paridade igual ao navegador: segunda 00h de SP (= 03h UTC) em ms / semana
const paridade = d => Math.floor((segunda(d).getTime() + SP) / SEMANA) % 2;
const P_JUR = paridade(new Date(Date.UTC(2026, 5, 17))), P_5A = paridade(new Date(Date.UTC(2026, 5, 25)));
const PAR = { jur: P_JUR, adm: P_JUR ^ 1, p5a: P_5A, p5b: P_5A ^ 1 };
function proxima(cfg, hoje) {
  for (let i = 0; i < 15; i++) { const d = addD(hoje, i); if (d.getUTCDay() !== cfg.dow) continue; if (cfg.quinzenal && paridade(d) !== PAR[cfg.quinzenal]) continue; return d; }
  return null;
}
function diasUteis(ini, fim) { let n = 0; for (let d = ini; d <= fim; d = addD(d, 1)) { const w = d.getUTCDay(); if (w && w < 6) n++; } return n; }
const mesKey = d => iso(d).slice(0, 7);
const mesAdd = (k, n) => { const [a, m] = k.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); return mesKey(d); };
const nomeMes = k => ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+k.slice(5, 7) - 1] + '/' + k.slice(2, 4);
const R$ = v => 'R$ ' + (Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi' : Math.round(v).toLocaleString('pt-BR'));
const pct = v => (v > 0 ? '+' : '') + Math.round(v) + '%';
const dias = (a, b) => Math.round((new Date(String(b).slice(0, 10) + 'T12:00:00Z') - new Date(String(a).slice(0, 10) + 'T12:00:00Z')) / 864e5);

exports.handler = async (event) => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY;
  if (!key) return { statusCode: 503 };
  // só aceita quem conhece a chave de serviço (pauta-gerar / pauta-agora)
  const tok = (event.headers || {})['x-pauta'] || '';
  if (tok !== crypto.createHash('sha256').update(key + '|pauta-gerar').digest('hex')) return { statusCode: 401 };
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  const todas = async p => { const out = []; for (let i = 0; i < 200000; i += 1000) { const r = await rest(p, { headers: { Range: `${i}-${i + 999}` } }); const j = await r.json(); if (!Array.isArray(j)) throw new Error('ler ' + p.split('?')[0] + ': ' + JSON.stringify(j).slice(0, 160)); out.push(...j); if (j.length < 1000) return out; } return out; };
  const log = []; const t0 = Date.now();
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) { /* */ }
  const so = body.reuniao && REUNIOES[body.reuniao] ? [body.reuniao] : Object.keys(REUNIOES);

  const hoje = spHoje(), mA = mesKey(hoje), mP = mesAdd(mA, -1);
  const iniMes = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), 1)), fimMes = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, 0));
  const duTot = diasUteis(iniMes, fimMes), duPass = Math.max(1, diasUteis(iniMes, addD(hoje, -1)));   // até ontem (o dia de hoje ainda corre)
  const fracMes = Math.min(1, duPass / duTot);

  // metas
  const metasL = await todas('metas?select=*&ativo=is.true');
  const meta = (setor, ind, alvo = '') => { const m = metasL.find(x => x.setor === setor && x.indicador === ind && x.alvo === alvo) || metasL.find(x => x.setor === setor && x.indicador === ind && x.alvo === ''); return m ? Number(m.valor) : null; };
  const QUEDA = meta('geral', 'queda_vs_media_pct') || 20;

  // ── dados do Intelligence (venda + locação) ──
  let INT = null;
  const vendasOuLoc = so.some(k => ['vendas', 'locacao', 'adm', 'mkt'].includes(REUNIOES[k].area));
  if (vendasOuLoc) {
    try {
      const seg = process.env.PAUTA_SECRET || ''; if (seg.length < 32) throw new Error('PAUTA_SECRET não configurado');
      const m = Math.floor(Date.now() / 60000), sig = crypto.createHmac('sha256', seg).update(`pauta|${m}`).digest('hex');
      const r = await fetch((process.env.INTEL_URL || 'https://nspintel.netlify.app') + '/api/interno/pauta', { method: 'POST', headers: { 'x-pauta': `${m}.${sig}`, 'Content-Type': 'application/json' }, body: '{}' });
      if (!r.ok) throw new Error('Intelligence HTTP ' + r.status);
      INT = await r.json();
    } catch (e) { log.push('intelligence: ' + e.message); }
  }
  const atend = (eq, mes, fin) => (INT ? INT.atendimento : []).filter(x => (!eq || x.equipe === eq) && x.mes === mes && (!fin || x.finalidade === fin))
    .reduce((s, x) => ({ leads: s.leads + x.leads, visitas: s.visitas + x.visitas, propostas: s.propostas + x.propostas, fechamentos: s.fechamentos + x.fechamentos }), { leads: 0, visitas: 0, propostas: 0, fechamentos: 0 });
  const negs = (eq, mes, fin) => (INT ? INT.negocios : []).filter(x => x.equipe === eq && x.mes === mes && x.finalidade === fin).reduce((s, x) => ({ n: s.n + x.negocios, vgv: s.vgv + x.vgv }), { n: 0, vgv: 0 });
  const media3 = (f) => { const v = [1, 2, 3].map(i => f(mesAdd(mA, -i))); return v.reduce((a, b) => a + b, 0) / 3; };

  // ── produção da equipe pelo PAINEL DA EQUIPE do site (Área do Corretor → Equipe) — 04/12/2026 ──
  // Mesmas contas que gerentes e corretores veem no painel: leads, tempo de resposta (mediana em horário comercial, seg–sex 8–18h),
  // sem resposta, descartados, visitas realizadas, propostas, negócios, follow-ups, captações. Rota do site
  // POST /api/interno/pauta-equipes (assinatura HMAC do minuto com PAUTA_SECRET, igual à do Intelligence).
  let SITE = null;
  if (so.some(k => ['vendas', 'locacao'].includes(REUNIOES[k].area))) {
    try {
      const seg = process.env.PAUTA_SECRET || ''; if (seg.length < 32) throw new Error('PAUTA_SECRET não configurado');
      const m = Math.floor(Date.now() / 60000), sig = crypto.createHmac('sha256', seg).update(`pauta|${m}`).digest('hex');
      const r = await fetch((process.env.SITE_URL || 'https://www.novasaopaulo.com.br') + '/api/interno/pauta-equipes', { method: 'POST',
        headers: { 'x-pauta': `${m}.${sig}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ meses: [mP, mA] }), signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      SITE = await r.json(); if (!Array.isArray(SITE.equipes)) throw new Error('resposta sem equipes');
    } catch (e) { SITE = null; log.push('painel do site: ' + e.message); }
  }
  const semAc = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const palavras = t => semAc(t).replace(/\bequipe\b/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length > 3);
  const eqSite = (nome, fin) => {
    const l = (SITE.equipes || []), w = palavras(nome);
    const ok = e => { const we = palavras(e.nome); return w.length && w.every(x => we.includes(x)); };
    const qq = e => { const we = palavras(e.nome); return w.some(x => we.includes(x)); };
    const f = l.filter(e => !fin || (e.finalidade || 'venda') === fin);
    return f.find(ok) || l.find(ok) || f.find(qq) || l.find(qq) || null;
  };
  const fmtMin = m => m == null || m === '' ? '—' : m < 60 ? `${Math.round(m)} min` : `${(m / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
  const pc = (a, b) => b ? `${Math.round(a * 100 / b)}%` : '—';
  function producao(nomeEq, fin, area) {
    const titulo = `${nomeEq} — produção da equipe (painel do site)`;
    if (!SITE) return { blocos: [{ titulo, itens: [{ rotulo: 'Painel da equipe do site indisponível agora', valor: '—' }] }], sug: [] };
    const e = eqSite(nomeEq, fin);
    if (!e) return { blocos: [{ titulo, itens: [{ rotulo: 'Equipe não encontrada no painel do site', valor: '—' }] }], sug: [] };
    const A = (e.meses || {})[mA] || {}, P = (e.meses || {})[mP] || {}, tA = A.total || {}, tP = P.total || {};
    const n = (o, k) => Number(o[k] || 0);
    const limResp = meta(area, 'tempo_resposta_min') || 30;
    const corResp = v => v == null ? '' : v <= limResp ? 'verde' : v <= limResp * 2 ? 'amarelo' : 'vermelho';
    const funil = t => `lead→visita ${pc(n(t, 'visitas'), n(t, 'leads'))} · visita→proposta ${pc(n(t, 'propostas'), n(t, 'visitas'))} · proposta→negócio ${pc(n(t, 'negocios'), n(t, 'propostas'))}`;
    const vgvTxt = t => n(t, 'vgv') ? ` · ${R$(n(t, 'vgv'))}` : '';
    const blocos = [{ titulo, itens: [
      { rotulo: 'Leads recebidos', valor: String(n(tA, 'leads')), ant: String(n(tP, 'leads')), nota: `descartados: ${n(tA, 'descartados')} (${nomeMes(mP)}: ${n(tP, 'descartados')})` },
      { rotulo: 'Tempo de resposta (mediana, horário comercial)', valor: fmtMin(tA.resp_mediana), ant: fmtMin(tP.resp_mediana), meta: `até ${limResp} min`, cor: corResp(tA.resp_mediana) },
      { rotulo: 'Leads sem resposta', valor: String(n(tA, 'sem_resposta')), ant: String(n(tP, 'sem_resposta')), nota: `${pc(n(tA, 'sem_resposta'), n(tA, 'leads'))} dos leads do mês`, cor: n(tA, 'sem_resposta') ? 'vermelho' : 'verde' },
      { rotulo: 'Visitas realizadas', valor: String(n(tA, 'visitas')), ant: String(n(tP, 'visitas')), nota: n(tA, 'visitas_ag') ? `${n(tA, 'visitas_ag')} agendadas que passaram sem baixa no Imoview` : '', cor: n(tA, 'visitas_ag') ? 'amarelo' : '' },
      { rotulo: 'Propostas', valor: String(n(tA, 'propostas')), ant: String(n(tP, 'propostas')) },
      { rotulo: 'Negócios', valor: n(tA, 'negocios') + vgvTxt(tA), ant: n(tP, 'negocios') + vgvTxt(tP) },
      { rotulo: 'Funil do mês', valor: pc(n(tA, 'visitas'), n(tA, 'leads')) + ' viram visita', ant: pc(n(tP, 'visitas'), n(tP, 'leads')), nota: funil(tA) },
      { rotulo: 'Follow-ups (interações no Imoview)', valor: String(n(tA, 'followups')), ant: String(n(tP, 'followups')) },
      { rotulo: 'Captações (painel)', valor: String(n(tA, 'captacoes')), ant: String(n(tP, 'captacoes')), nota: `${n(tA, 'exclusivas')} com exclusividade · carteira ${n(tA, 'carteira')} imóveis, ${n(tA, 'sem_foto')} sem foto` },
    ].filter(Boolean) }];
    // por corretor: mês atual × anterior
    const porCod = new Map();
    for (const [k, M] of [['a', A], ['p', P]]) for (const c of (M.corretores || [])) { const x = porCod.get(c.codigo) || { codigo: c.codigo, nome: c.nome }; x[k] = c; porCod.set(c.codigo, x); }
    const intC = new Map(((INT && INT.corretores) || []).map(c => [Number(c.codigo), c]));
    const linha = c => c ? `${n(c, 'leads')} leads · ${n(c, 'visitas')} vis. · ${n(c, 'propostas')} prop. · ${n(c, 'negocios')} neg.` : '—';
    const lista = [...porCod.values()].sort((x, y) => n(y.a || {}, 'leads') - n(x.a || {}, 'leads') || String(x.nome).localeCompare(String(y.nome)));
    if (lista.length) blocos.push({ titulo: `${nomeEq} — por corretor`, itens: lista.map(x => {
      const a = x.a || {}, ic = intC.get(Number(x.codigo));
      const capt = ic ? (fin === 'locacao' ? ic.mes_atual.locacao_area : ic.mes_atual.venda_area + ic.mes_atual.locacao_area) : null;
      return { rotulo: x.nome, valor: linha(x.a), ant: linha(x.p),
        nota: [`resposta ${fmtMin(a.resp_mediana)}`, n(a, 'sem_resposta') ? `${n(a, 'sem_resposta')} sem resposta` : '', `${n(a, 'followups')} follow-ups`,
          capt != null ? `${capt} captações na área` : `${n(a, 'captacoes')} captações`].filter(Boolean).join(' · '),
        cor: n(a, 'sem_resposta') ? 'vermelho' : a.resp_mediana != null && a.resp_mediana > limResp * 2 ? 'amarelo' : '' };
    }) });
    // sugestões
    const sug = [];
    const semResp = lista.filter(x => n(x.a || {}, 'sem_resposta') > 0);
    if (semResp.length) sug.push({ chave: `sem_resposta|${nomeEq}|${mA}`, gravidade: 3, titulo: `${n(tA, 'sem_resposta')} leads sem resposta na ${nomeEq}`,
      detalhe: semResp.sort((x, y) => n(y.a, 'sem_resposta') - n(x.a, 'sem_resposta')).map(x => `${x.nome} (${n(x.a, 'sem_resposta')})`).join(' · ') + '. Lista no painel da equipe do site.',
      dados: { valor: n(tA, 'sem_resposta'), meta: 0, pior: 'maior' } });
    if (tA.resp_mediana != null && tA.resp_mediana > limResp && n(tA, 'leads') >= 10) sug.push({ chave: `tempo_resposta|${nomeEq}|${mA}`, gravidade: tA.resp_mediana > limResp * 2 ? 3 : 2,
      titulo: `Tempo de resposta da ${nomeEq}: ${fmtMin(tA.resp_mediana)} (meta ${limResp} min)`,
      detalhe: `Mediana em horário comercial · ${nomeMes(mP)}: ${fmtMin(tP.resp_mediana)}. Mais lentos: ` + lista.filter(x => x.a && x.a.resp_mediana != null && n(x.a, 'leads') >= 3).sort((x, y) => y.a.resp_mediana - x.a.resp_mediana).slice(0, 3).map(x => `${x.nome} (${fmtMin(x.a.resp_mediana)})`).join(' · '),
      dados: { valor: tA.resp_mediana, meta: limResp, pior: 'maior' } });
    if (n(tA, 'visitas_ag') >= 3) sug.push({ chave: `visita_sem_baixa|${nomeEq}|${mA}`, gravidade: 2, titulo: `${n(tA, 'visitas_ag')} visitas da ${nomeEq} sem baixa no Imoview`,
      detalhe: 'Agendadas com data que já passou e ainda sem "Realizado" ou "Cancelado": a visita não entra na produção do corretor.', dados: { valor: n(tA, 'visitas_ag'), meta: 0, pior: 'maior' } });
    return { blocos, sug };
  }

  // ── blocos por área ──
  const cedo = hoje.getUTCDate() < 8;   // começo do mês: ritmo ainda não diz nada → sem cor
  const cor = (v, alvo, sentido = 'min') => alvo == null || cedo ? '' : sentido === 'min' ? (v >= alvo ? 'verde' : v >= alvo * 0.8 ? 'amarelo' : 'vermelho') : (v <= alvo ? 'verde' : v <= alvo * 1.25 ? 'amarelo' : 'vermelho');

  function vendas(cfg) {
    const blocos = [], sug = [];
    if (!INT) return { blocos: [{ titulo: 'Vendas', itens: [{ rotulo: 'Números do Intelligence indisponíveis agora', valor: '—' }] }], sug };
    const metaVgv = meta('vendas', 'vgv_mes') || 3500000, metaCapt = meta('vendas', 'captacoes_mes') || 5;
    // ranking das equipes (mês anterior fechado): VGV e conversão lead → visita
    const rank = EQUIPES_VENDA.map(e => { const a = atend(e, mP, 'venda'), n = negs(e, mP, 'venda'); return { e, vgv: n.vgv, conv: a.leads ? a.visitas / a.leads : 0 }; });
    const convMediaOutras = e => { const o = rank.filter(x => x.e !== e && x.conv > 0); return o.length ? o.reduce((s, x) => s + x.conv, 0) / o.length : 0; };
    for (const eq of cfg.equipes) {
      const nA = negs(eq, mA, 'venda'), nP = negs(eq, mP, 'venda'), aA = atend(eq, mA, 'venda'), aP = atend(eq, mP, 'venda');
      const esperado = metaVgv * fracMes, proj = nA.vgv / fracMes;
      const corr = (INT.corretores || []).filter(c => c.equipe === eq);
      const capt = c => (c.mes_atual.venda_area + c.mes_atual.locacao_area), captP = c => (c.mes_anterior.venda_area + c.mes_anterior.locacao_area);
      const ritmoCapt = metaCapt * fracMes;
      const abaixoAgora = corr.filter(c => capt(c) < Math.floor(ritmoCapt)).length;
      const abaixoP = corr.filter(c => captP(c) < metaCapt);
      const lead3 = media3(m => atend(eq, m, 'venda').leads), vis3 = media3(m => atend(eq, m, 'venda').visitas);
      const pos = [...rank].sort((a, b) => b.vgv - a.vgv).findIndex(x => x.e === eq) + 1;
      blocos.push({ titulo: eq.replace('Equipe ', 'Equipe '), itens: [
        { rotulo: 'VGV', valor: R$(nA.vgv), ant: R$(nP.vgv), meta: `${R$(esperado)} esperado até hoje (meta ${R$(metaVgv)})`, ritmo: `ritmo para fechar em ${R$(proj)}`, cor: cor(nA.vgv, esperado) },
        { rotulo: 'Negócios', valor: String(nA.n), ant: String(nP.n), nota: `${nomeMes(mP)}: ${pos}º VGV entre ${rank.length} equipes` },
        { rotulo: `Captações na área (${corr.length} corretores)`, valor: String(corr.reduce((s, c) => s + capt(c), 0)), ant: String(corr.reduce((s, c) => s + captP(c), 0)), meta: `${metaCapt} por corretor no mês`, ritmo: `${abaixoAgora} abaixo do ritmo hoje · ${nomeMes(mP)}: ${abaixoP.length} abaixo da meta`, cor: cedo ? '' : abaixoAgora === 0 ? 'verde' : abaixoAgora <= corr.length / 3 ? 'amarelo' : 'vermelho' },
        { rotulo: 'Leads', valor: String(aA.leads), ant: String(aP.leads), ritmo: `ritmo ${Math.round(aA.leads / fracMes)} · média 3 meses ${Math.round(lead3)}`, cor: !cedo && lead3 && aA.leads / fracMes < lead3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
        { rotulo: 'Visitas', valor: String(aA.visitas), ant: String(aP.visitas), ritmo: `ritmo ${Math.round(aA.visitas / fracMes)} · média 3 meses ${Math.round(vis3)}`, cor: !cedo && vis3 && aA.visitas / fracMes < vis3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
      ].filter(it => !(SITE && eqSite(eq, 'venda') && ['Leads', 'Visitas'].includes(it.rotulo))) });
      { const pr = producao(eq, 'venda', 'vendas'); blocos.push(...pr.blocos); sug.push(...pr.sug); }
      // sugestões
      if (nP.vgv < metaVgv) sug.push({ chave: `vgv_mes|${eq}|${mP}`, gravidade: nP.vgv < metaVgv / 2 ? 3 : 2, titulo: `${eq} fechou ${nomeMes(mP)} com ${R$(nP.vgv)} de VGV`,
        detalhe: `Meta ${R$(metaVgv)} (${Math.round(nP.vgv * 100 / metaVgv)}% atingido) · ${nP.n} negócio(s) · ${pos}º entre ${rank.length} equipes no mês.`,
        dados: { valor: nP.vgv, meta: metaVgv, pior: 'menor', serie: [-3, -2, -1].map(i => ({ mes: nomeMes(mesAdd(mA, i)), v: negs(eq, mesAdd(mA, i), 'venda').vgv })) } });
      if (hoje.getUTCDate() >= 8 && proj < metaVgv) sug.push({ chave: `vgv_ritmo|${eq}|${mA}`, gravidade: proj < metaVgv * 0.6 ? 3 : 2, titulo: `No ritmo atual, ${eq} fecha ${nomeMes(mA)} em ${R$(proj)}`,
        detalhe: `Até hoje: ${R$(nA.vgv)} (${nA.n} negócio(s)); esperado ${R$(esperado)} para chegar à meta de ${R$(metaVgv)}.`, dados: { valor: proj, meta: metaVgv, pior: 'menor' } });
      if (abaixoP.length) sug.push({ chave: `captacoes|${eq}|${mP}`, gravidade: abaixoP.length > corr.length / 2 ? 3 : 2, titulo: `${abaixoP.length} de ${corr.length} corretores abaixo de ${metaCapt} captações na área em ${nomeMes(mP)}`,
        detalhe: abaixoP.sort((a, b) => captP(a) - captP(b)).map(c => `${c.nome} (${captP(c)})`).join(' · '), dados: { valor: abaixoP.length, meta: 0, pior: 'maior', lista: abaixoP.map(c => ({ nome: c.nome, v: captP(c) })) } });
      if (lead3 && aA.leads / fracMes < lead3 * (1 - QUEDA / 100) && hoje.getUTCDate() >= 8) sug.push({ chave: `leads_queda|${eq}|${mA}`, gravidade: 2, titulo: `Leads da ${eq} ${pct((aA.leads / fracMes / lead3 - 1) * 100)} contra a média de 3 meses`,
        detalhe: `${aA.leads} leads até hoje (ritmo ${Math.round(aA.leads / fracMes)}) × média ${Math.round(lead3)}/mês.`, dados: { valor: aA.leads / fracMes, meta: lead3, pior: 'menor' } });
      const sai = (INT.captadores_saidos || []).filter(x => x.equipe === eq && x.venda > 0);
      if (sai.length) { const n = sai.reduce((s, x) => s + x.venda, 0); sug.push({ chave: `captador_saiu|${eq}`, gravidade: 3, titulo: `${n} imóveis de venda ainda com captador que saiu da empresa`,
        detalhe: sai.map(x => `${x.nome}: ${x.venda} imóvel(is), ${x.sozinho} sem outro captador`).join(' · ') + '. Trocar o captador no Imoview.', dados: { valor: n, meta: 0, pior: 'maior' } }); }
      const cv = aP.leads ? aP.visitas / aP.leads : 0, cvo = convMediaOutras(eq);
      if (cvo && aP.leads >= 30 && cv < cvo * 0.75) sug.push({ chave: `conversao|${eq}|${mP}`, gravidade: 2, titulo: `Conversão de lead em visita da ${eq} abaixo das outras equipes em ${nomeMes(mP)}`,
        detalhe: `${(cv * 100).toFixed(1)}% (${aP.visitas} visitas / ${aP.leads} leads) × ${(cvo * 100).toFixed(1)}% na média das outras equipes.`, dados: { valor: cv, meta: cvo, pior: 'menor' } });
    }
    return { blocos, sug };
  }

  // ── marketing (02/12/2026): leads, visitas e conversão por canal; Farol dos anúncios ──
  function mkt() {
    const blocos = [], sug = [];
    if (!INT) return { blocos: [{ titulo: 'Marketing', itens: [{ rotulo: 'Números do Intelligence indisponíveis agora', valor: '—' }] }], sug };
    const C = INT.canais || [], FIN = { venda: 'venda', locacao: 'locação' };
    const de = (mes, fin) => C.filter(x => x.mes === mes && x.finalidade === fin);
    for (const fin of ['venda', 'locacao']) {
      const atual = de(mA, fin), ant = de(mP, fin);
      const canais = [...new Set(C.filter(x => x.finalidade === fin).map(x => x.canal))];
      const lin = canais.map(c => {
        const a = atual.find(x => x.canal === c) || { leads: 0, visitas: 0 }, p = ant.find(x => x.canal === c) || { leads: 0, visitas: 0 };
        const m3 = media3(m => (de(m, fin).find(x => x.canal === c) || { leads: 0 }).leads);
        return { c, a, p, m3, ritmo: a.leads / fracMes, conv: p.leads ? p.visitas / p.leads : 0 };
      }).filter(x => x.m3 >= 5 || x.a.leads >= 5).sort((x, y) => y.m3 - x.m3);
      const totA = lin.reduce((s, x) => s + x.a.leads, 0), totP = ant.reduce((s, x) => s + x.leads, 0), visP = ant.reduce((s, x) => s + x.visitas, 0);
      const tot3 = media3(m => de(m, fin).reduce((s, x) => s + x.leads, 0)), convMedia = totP ? visP / totP : 0;
      blocos.push({ titulo: `Leads de ${FIN[fin]} por canal`, itens: [
        { rotulo: 'Total de leads', valor: String(totA), ant: String(totP), ritmo: `ritmo ${Math.round(totA / fracMes)} · média 3 meses ${Math.round(tot3)}`, nota: `${nomeMes(mP)}: ${visP} visitas (${(convMedia * 100).toFixed(1)}% dos leads)`,
          cor: !cedo && tot3 && totA / fracMes < tot3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
        ...lin.slice(0, 7).map(x => ({ rotulo: x.c, valor: `${x.a.leads} leads`, ant: `${x.p.leads} leads`, ritmo: `ritmo ${Math.round(x.ritmo)} · média ${Math.round(x.m3)}`,
          nota: `${nomeMes(mP)}: ${x.p.visitas} visitas (${(x.conv * 100).toFixed(1)}%)`, cor: !cedo && x.m3 >= 30 && x.ritmo < x.m3 * (1 - QUEDA / 100) ? 'vermelho' : '' }))] });
      // sugestões
      if (tot3 && totP < tot3 * (1 - QUEDA / 100)) sug.push({ chave: `mkt_total|${fin}|${mP}`, gravidade: 2, titulo: `Leads de ${FIN[fin]} em ${nomeMes(mP)}: ${totP} (${pct((totP / tot3 - 1) * 100)} contra a média de 3 meses)`, detalhe: `Média dos 3 meses anteriores: ${Math.round(tot3)}.`, dados: { valor: totP, meta: tot3, pior: 'menor' } });
      for (const x of lin) {
        if (!cedo && x.m3 >= 30 && x.ritmo < x.m3 * (1 - QUEDA / 100)) sug.push({ chave: `mkt_queda|${fin}|${x.c}|${mA}`, gravidade: 2, titulo: `Leads de ${FIN[fin]} do ${x.c} ${pct((x.ritmo / x.m3 - 1) * 100)} contra a média de 3 meses`,
          detalhe: `${x.a.leads} até hoje (ritmo ${Math.round(x.ritmo)}) × média ${Math.round(x.m3)}/mês.`, dados: { valor: x.ritmo, meta: x.m3, pior: 'menor' } });
        if (x.p.leads >= 50 && convMedia && x.conv < convMedia * 0.5) sug.push({ chave: `mkt_conv|${fin}|${x.c}|${mP}`, gravidade: 2, titulo: `${x.c} (${FIN[fin]}): ${x.p.leads} leads e só ${x.p.visitas} visitas em ${nomeMes(mP)}`,
          detalhe: `Conversão de ${(x.conv * 100).toFixed(1)}% × ${(convMedia * 100).toFixed(1)}% na média dos canais. Vale olhar qualidade do lead, tempo de resposta e anúncio.`, dados: { valor: x.conv, meta: convMedia, pior: 'menor' } });
      }
    }
    const F = INT.farol || [], f = s => F.filter(x => x.semaforo === s).reduce((a, x) => a + x.n, 0), fv = (s, fin) => (F.find(x => x.semaforo === s && x.finalidade === fin) || { n: 0 }).n;
    const NOMES = { AJUSTAR_PRECO: 'Ajustar preço', MELHORAR_ANUNCIO: 'Melhorar anúncio', REVER_TUDO: 'Rever tudo', DESTACAR: 'Destacar', CONFERIR: 'Conferir' };
    blocos.push({ titulo: 'Anúncios ativos — Farol do Intelligence', itens: Object.entries(NOMES).map(([k, lb]) => ({ rotulo: lb, valor: String(f(k)), nota: `venda ${fv(k, 'venda')} · locação ${fv(k, 'locacao')}`,
      cor: ['MELHORAR_ANUNCIO', 'REVER_TUDO'].includes(k) && f(k) ? 'amarelo' : '' })) });
    const ruins = f('MELHORAR_ANUNCIO') + f('REVER_TUDO');
    if (ruins) sug.push({ chave: `mkt_farol|${mA}`, gravidade: 2, titulo: `${ruins} anúncios ativos para melhorar ou rever (Farol)`, detalhe: `Melhorar anúncio: ${f('MELHORAR_ANUNCIO')} · Rever tudo: ${f('REVER_TUDO')}. Lista no NSP Intelligence → Farol.`, dados: { valor: ruins, meta: 0, pior: 'maior' } });
    // investimento em portais (planilha de ROI do BI no Intelligence) × leads do Imoview por canal — 01/12/2026
    const ROI = INT.roi || [], CANAL = { 'GRUPO ZAP': 'Grupo ZAP', 'CHAVES NA MÃO': 'Chaves na Mão', 'IMOVELWEB': 'Imovelweb', 'SITE NOVA SÃO PAULO': 'Site Nova S. Paulo', 'FACEBOOK': 'Facebook' };
    const NOME = { 'GRUPO ZAP': 'Grupo ZAP', 'CHAVES NA MÃO': 'Chaves na Mão', 'IMOVELWEB': 'Imovelweb', 'SITE NOVA SÃO PAULO': 'Site Nova SP', 'FACEBOOK': 'Facebook / Meta' };
    const mesesInv = [...new Set(ROI.filter(r => r.inv_total > 0).map(r => r.mes))].sort();
    const mInv = mesesInv.filter(m => m <= mP).pop();
    if (mInv) {
      const portais = [...new Set(ROI.filter(r => r.mes === mInv).map(r => r.portal))];
      const lin = portais.map(pt => {
        const rs = ROI.filter(r => r.mes === mInv && r.portal === pt), inv = Math.max(...rs.map(r => r.inv_total || 0));
        const ld = fin => (C.find(x => x.mes === mP && x.finalidade === fin && x.canal === CANAL[pt]) || { leads: 0 }).leads;
        const lv = ld('venda'), ll = ld('locacao'), leads = lv + ll;
        return { pt, inv, lv, ll, leads, cpl: leads ? inv / leads : null };
      }).filter(x => x.inv > 0).sort((a, b) => b.inv - a.inv);
      const totInv = lin.reduce((s, x) => s + x.inv, 0), totLeads = lin.reduce((s, x) => s + x.leads, 0), cplMedio = totLeads ? totInv / totLeads : 0;
      const caro = x => x.inv >= 3000 && cplMedio && (x.cpl == null || x.cpl > cplMedio * 2);
      blocos.push({ titulo: `Investimento em portais — ${nomeMes(mP)}`, itens: [
        { rotulo: 'Total investido', valor: R$(totInv), nota: `${totLeads} leads · ${R$(cplMedio)} por lead${mInv !== mP ? ` · valores de ${nomeMes(mInv)} (planilha ainda sem ${nomeMes(mP)})` : ''}` },
        ...lin.map(x => ({ rotulo: NOME[x.pt] || x.pt, valor: R$(x.inv), nota: `${x.leads} leads (venda ${x.lv} · locação ${x.ll}) · ${x.cpl == null ? 'sem lead' : R$(x.cpl) + ' por lead'}`, cor: caro(x) ? 'vermelho' : '' }))] });
      for (const x of lin.filter(caro)) sug.push({ chave: `mkt_cpl|${x.pt}|${mP}`, gravidade: 2,
        titulo: `${NOME[x.pt] || x.pt}: ${x.cpl == null ? 'nenhum lead' : R$(x.cpl) + ' por lead'} em ${nomeMes(mP)} (média dos portais ${R$(cplMedio)})`,
        detalhe: `Investimento ${R$(x.inv)} no mês · ${x.leads} leads no Imoview (venda ${x.lv} · locação ${x.ll}). Vale rever o plano ou o destaque dos anúncios nesse portal.`, dados: { valor: x.cpl || x.inv, meta: cplMedio, pior: 'maior' } });
      // retorno: últimos 3 meses em que a planilha já tem os negócios lançados
      const comMes = m => ROI.filter(r => r.mes === m).reduce((s, r) => s + (r.com || 0), 0);
      const mRes = [...new Set(ROI.map(r => r.mes))].sort().filter(m => m <= mP && comMes(m) > 0).slice(-3);
      if (mRes.length) {
        const ret = portais.map(pt => {
          const rs = ROI.filter(r => mRes.includes(r.mes) && r.portal === pt);
          const inv = mRes.reduce((s, m) => s + Math.max(0, ...rs.filter(r => r.mes === m).map(r => r.inv_total || 0)), 0);
          return { pt, inv, conv: rs.reduce((s, r) => s + (r.conv || 0), 0), com: rs.reduce((s, r) => s + (r.com || 0), 0) };
        }).filter(x => x.inv > 0).sort((a, b) => b.com - a.com);
        const per = mRes.length > 1 ? `${nomeMes(mRes[0])} a ${nomeMes(mRes[mRes.length - 1])}` : nomeMes(mRes[0]);
        blocos.push({ titulo: `Retorno dos portais — ${per} (planilha de ROI)`, itens: ret.map(x => ({ rotulo: NOME[x.pt] || x.pt,
          valor: `${String(Math.round(x.conv * 10) / 10).replace('.', ',')} negócio${x.conv === 1 ? '' : 's'}`, nota: `comissão ${R$(x.com)} · investido ${R$(x.inv)} · ${x.inv ? (x.com / x.inv).toFixed(1).replace('.', ',') + '× o investido' : ''}`,
          cor: !x.conv && x.inv >= 9000 ? 'vermelho' : x.com >= x.inv ? 'verde' : '' })) });
        for (const x of ret.filter(x => !x.conv && x.inv >= 9000)) sug.push({ chave: `mkt_sem_retorno|${x.pt}|${mRes[mRes.length - 1]}`, gravidade: 2,
          titulo: `${NOME[x.pt] || x.pt}: ${R$(x.inv)} investidos em ${per} e nenhum negócio atribuído`, detalhe: 'Pela planilha de ROI do BI. Manter, renegociar ou cortar?', dados: { valor: x.inv, meta: 0, pior: 'maior' } });
      }
    }
    const MID = (INT.midia || []).filter(x => x.mes === mP && x.gasto > 0);
    if (MID.length) blocos.push({ titulo: `Mídia paga (Meta / Google) — ${nomeMes(mP)}`, itens: MID.map(x => ({ rotulo: x.plataforma, valor: R$(x.gasto),
      nota: `${x.cliques} cliques · ${Math.round(x.leads)} leads na plataforma${x.leads ? ' · ' + R$(x.gasto / x.leads) + ' por lead' : ''}` })) });
    return { blocos, sug };
  }

  // 04/12/2026 (Rodrigo): a reunião de locação é da ÁREA COMERCIAL — números da equipe. Inadimplência, cobranças vencidas,
  // contratos vencendo, reajustes e rescisões saíram (são da administração/financeiro).
  async function locacao() {
    const blocos = [], sug = [];
    const ini = mA + '-01', iniP = mP + '-01';
    const novos2 = await todas(`imoview_contratos?select=codigo,data_inicio&data_inicio=gte.${iniP}`);
    const novos = novos2.filter(c => String(c.data_inicio) >= ini), novosP = novos2.filter(c => String(c.data_inicio) < ini);
    const itens = [{ rotulo: 'Contratos novos (Imoview)', valor: String(novos.length), ant: String(novosP.length) }];
    if (INT) {
      const aA = atend('Equipe Locação', mA, 'locacao'), n = negs('Equipe Locação', mA, 'locacao'), aP = atend('Equipe Locação', mP, 'locacao'), nP = negs('Equipe Locação', mP, 'locacao');
      const lead3 = media3(m => atend('Equipe Locação', m, 'locacao').leads), vis3 = media3(m => atend('Equipe Locação', m, 'locacao').visitas);
      if (!(SITE && eqSite('Equipe Locação', 'locacao'))) itens.unshift({ rotulo: 'Leads de locação', valor: String(aA.leads), ant: String(aP.leads), ritmo: `ritmo ${Math.round(aA.leads / fracMes)} · média 3 meses ${Math.round(lead3)}` },
        { rotulo: 'Atendimentos com visita', valor: String(aA.visitas), ant: String(aP.visitas), ritmo: `ritmo ${Math.round(aA.visitas / fracMes)} · média 3 meses ${Math.round(vis3)}` },
        { rotulo: 'Propostas / fechamentos', valor: `${aA.propostas} / ${n.n}`, ant: `${aP.propostas} / ${nP.n}` });
      if (hoje.getUTCDate() >= 8 && lead3 && aA.leads / fracMes < lead3 * (1 - QUEDA / 100)) sug.push({ chave: `loc_leads|${mA}`, gravidade: 2, titulo: `Leads de locação ${pct((aA.leads / fracMes / lead3 - 1) * 100)} contra a média de 3 meses`, detalhe: `${aA.leads} até hoje (ritmo ${Math.round(aA.leads / fracMes)}) × média ${Math.round(lead3)}/mês.`, dados: { valor: aA.leads / fracMes, meta: lead3, pior: 'menor' } });
      if (hoje.getUTCDate() >= 8 && vis3 && aA.visitas / fracMes < vis3 * (1 - QUEDA / 100)) sug.push({ chave: `loc_visitas|${mA}`, gravidade: 2, titulo: `Visitas de locação ${pct((aA.visitas / fracMes / vis3 - 1) * 100)} contra a média de 3 meses`, detalhe: `${aA.visitas} até hoje × média ${Math.round(vis3)}/mês.`, dados: { valor: aA.visitas / fracMes, meta: vis3, pior: 'menor' } });
    }
    const saiL = INT ? (INT.captadores_saidos || []).filter(x => x.locacao > 0) : [];
    if (saiL.length) { const n = saiL.reduce((s, x) => s + x.locacao, 0); sug.push({ chave: 'loc_captador_saiu', gravidade: 3, titulo: `${n} imóveis de locação ainda com captador que saiu da empresa`,
      detalhe: saiL.map(x => `${x.nome}: ${x.locacao}`).join(' · ') + '. Trocar o captador no Imoview.', dados: { valor: n, meta: 0, pior: 'maior' } }); }
    blocos.push({ titulo: 'Locação — números do mês', itens });
    const pr = producao('Equipe Locação', 'locacao', 'locacao'); blocos.push(...pr.blocos); sug.push(...pr.sug);
    return { blocos, sug };
  }

  async function juridico() {
    const sug = [];
    const [proc, andam, prazos, chamados] = await Promise.all([
      todas('processos?select=id,numero,ultimo_mov_cnj&status=eq.ativo'),
      todas('andamentos_processos?select=processo_id,data&order=data.desc'),
      todas('prazos?select=id,processo_id,referencia,vencimento,concluido,concluido_em'),
      todas('chamados?select=id,status,criado_em,urgencia&status=in.(aberto,em_andamento)').catch(() => []),
    ]);
    const ult = new Map(); andam.forEach(a => { if (a.data && (!ult.has(a.processo_id) || a.data > ult.get(a.processo_id))) ult.set(a.processo_id, a.data); });
    proc.forEach(p => { const c = p.ultimo_mov_cnj ? String(p.ultimo_mov_cnj).slice(0, 10) : null; if (c && (!ult.has(p.id) || c > ult.get(p.id))) ult.set(p.id, c); });
    const lim = meta('juridico', 'processo_parado_dias') || 90, alerta = meta('juridico', 'prazo_alerta_dias') || 7;
    const parados = proc.filter(p => ult.has(p.id) && dias(ult.get(p.id), iso(hoje)) > lim);
    const abertos = prazos.filter(z => !z.concluido && z.vencimento);
    const vencidos = abertos.filter(z => z.vencimento < iso(hoje)), proximos = abertos.filter(z => z.vencimento >= iso(hoje) && dias(iso(hoje), z.vencimento) <= alerta);
    const doMes = prazos.filter(z => z.vencimento && z.vencimento.slice(0, 7) === mA);
    const cumpridos = doMes.filter(z => z.concluido).length;
    const doMesP = prazos.filter(z => z.vencimento && z.vencimento.slice(0, 7) === mP), cumpridosP = doMesP.filter(z => z.concluido).length;
    const velhos = chamados.filter(c => c.criado_em && dias(c.criado_em, iso(hoje)) > 15);
    const blocos = [{ titulo: 'Jurídico', itens: [
      { rotulo: 'Processos ativos', valor: String(proc.length) },
      { rotulo: `Parados há mais de ${lim} dias`, valor: String(parados.length), cor: parados.length ? 'amarelo' : 'verde' },
      { rotulo: 'Prazos do mês', valor: `${cumpridos} de ${doMes.length} cumpridos`, ant: `${cumpridosP} de ${doMesP.length} cumpridos` },
      { rotulo: 'Prazos vencidos (em aberto)', valor: String(vencidos.length), cor: vencidos.length ? 'vermelho' : 'verde' },
      { rotulo: `Prazos nos próximos ${alerta} dias`, valor: String(proximos.length), cor: proximos.length ? 'amarelo' : '' },
      { rotulo: 'Chamados abertos há mais de 15 dias', valor: String(velhos.length), cor: velhos.length ? 'amarelo' : 'verde' },
    ] }];
    if (vencidos.length) sug.push({ chave: 'jur_prazos_vencidos', gravidade: 3, titulo: `${vencidos.length} prazo(s) vencido(s) sem baixa`, detalhe: vencidos.slice(0, 8).map(z => `${z.referencia || 'prazo'} (${z.vencimento.split('-').reverse().join('/')})`).join(' · '), dados: { valor: vencidos.length, meta: 0, pior: 'maior' } });
    if (proximos.length) sug.push({ chave: `jur_prazos_proximos|${iso(segunda(hoje))}`, gravidade: 2, titulo: `${proximos.length} prazo(s) nos próximos ${alerta} dias`, detalhe: proximos.slice(0, 8).map(z => `${z.referencia || 'prazo'} (${z.vencimento.split('-').reverse().join('/')})`).join(' · '), dados: { valor: proximos.length, meta: 0, pior: 'maior' } });
    if (parados.length) sug.push({ chave: 'jur_parados', gravidade: 2, titulo: `${parados.length} processo(s) sem andamento há mais de ${lim} dias`, detalhe: parados.slice(0, 10).map(p => p.numero || p.id).join(' · '), dados: { valor: parados.length, meta: 0, pior: 'maior' } });
    if (velhos.length) sug.push({ chave: 'jur_chamados', gravidade: 2, titulo: `${velhos.length} chamado(s) jurídico(s) abertos há mais de 15 dias`, detalhe: '', dados: { valor: velhos.length, meta: 0, pior: 'maior' } });
    return { blocos, sug };
  }

  async function adm() {
    const sug = [];
    const ini3 = mesAdd(mA, -3) + '-01';
    const [cham, andam, chaves, altas] = await Promise.all([
      todas('manutencao_chamados?select=protocolo,data,status,responsabilidade,valor,criado_em').catch(() => []),
      todas('manutencao_andamentos?select=protocolo,em').catch(() => []),
      todas('chaves_processos?select=*&cancelado=is.false'),
      todas('fin_alertas?select=chave&gravidade=eq.3'),
    ]);
    const fechado = s => /conclu|fechad|cancel/i.test(s || '');
    const abertos = cham.filter(c => !fechado(c.status));
    const lim = meta('adm', 'manut_aberto_dias') || 30, h1 = meta('adm', 'manut_primeira_resposta') || 24, h2 = meta('adm', 'manut_responsabilidade') || 48;
    const criado = c => c.data || c.criado_em;
    // prazos de resposta (24 h / 48 h) só para chamados abertos no portal (a carga da planilha foi em 23/11/2026; os de antes não têm andamentos)
    const SLA_DESDE = '2026-11-24', noPortal = c => String(c.criado_em || '') >= SLA_DESDE;
    const primeira = new Map(); andam.forEach(a => { const k = a.protocolo; if (!primeira.has(k) || a.em < primeira.get(k)) primeira.set(k, a.em); });
    const semResp = abertos.filter(c => noPortal(c) && !primeira.has(c.protocolo) && (Date.now() - new Date(c.criado_em)) / 36e5 > h1);
    const semResponsab = abertos.filter(c => noPortal(c) && !c.responsabilidade && (Date.now() - new Date(c.criado_em)) / 36e5 > h2);
    const velhos = abertos.filter(c => criado(c) && dias(criado(c), iso(hoje)) > lim);
    const custo = m => cham.filter(c => String(c.data || '').slice(0, 7) === m).reduce((s, c) => s + Number(c.valor || 0), 0);
    const custo3 = media3(custo), custoA = custo(mA);
    const abertosMes = cham.filter(c => String(c.data || '').slice(0, 7) === mA).length, abertosMesP = cham.filter(c => String(c.data || '').slice(0, 7) === mP).length;
    // entrega de chaves: mesma regra de prazos do portal (chaves-resumo.js), simplificada: etapa atual parada além do prazo
    const ETAPAS = [['data_agendada', 'data_cadastro', 3], ['data_entrega', 'data_agendada', 1], ['data_vistoria_agendada', 'data_entrega', 1], ['data_vistoria', 'data_vistoria_agendada', 1], ['data_liberacao', 'data_vistoria', 20]];
    const atrasChaves = chaves.filter(p => { const et = ETAPAS.find(e => !p[e[0]]); if (!et || !p[et[1]]) return false; return dias(p[et[1]], iso(hoje)) > et[2]; });
    const entreguesMes = chaves.filter(p => String(p.data_entrega || '').slice(0, 7) === mA).length, entreguesMesP = chaves.filter(p => String(p.data_entrega || '').slice(0, 7) === mP).length;
    const blocos = [{ titulo: 'Manutenção', itens: [
      { rotulo: 'Chamados em aberto hoje', valor: String(abertos.length) },
      { rotulo: 'Chamados novos', valor: String(abertosMes), ant: String(abertosMesP) },
      { rotulo: `Sem primeira resposta em ${h1} h`, valor: String(semResp.length), cor: semResp.length ? 'vermelho' : 'verde' },
      { rotulo: `Sem responsabilidade definida em ${h2} h`, valor: String(semResponsab.length), cor: semResponsab.length ? 'amarelo' : 'verde' },
      { rotulo: `Abertos há mais de ${lim} dias`, valor: String(velhos.length), cor: velhos.length ? 'amarelo' : 'verde' },
      { rotulo: 'Custo de manutenção', valor: R$(custoA), ant: R$(custo(mP)), ritmo: `ritmo ${R$(custoA / fracMes)} · média 3 meses ${R$(custo3)}`, cor: !cedo && custo3 && custoA / fracMes > custo3 * (1 + QUEDA / 100) ? 'vermelho' : '' },
    ] }, { titulo: 'Entrega de chaves', itens: [
      { rotulo: 'Em andamento', valor: String(chaves.filter(p => !p.data_devolucao && !p.data_debitos).length) },
      { rotulo: 'Com etapa atrasada', valor: String(atrasChaves.length), cor: atrasChaves.length ? 'vermelho' : 'verde' },
      { rotulo: 'Entregas de chaves', valor: String(entreguesMes), ant: String(entreguesMesP) },
    ] }, { titulo: 'Financeiro', itens: [
      { rotulo: 'Pendências altas na Conferência', valor: String(altas.length), cor: altas.length ? 'vermelho' : 'verde' },
    ] }];
    if (semResp.length) sug.push({ chave: 'adm_manut_resposta', gravidade: 3, titulo: `${semResp.length} chamado(s) de manutenção sem primeira resposta em ${h1} h`, detalhe: 'Meta das Regras: primeira resposta em até 24 h.', dados: { valor: semResp.length, meta: 0, pior: 'maior' } });
    if (semResponsab.length) sug.push({ chave: 'adm_manut_responsab', gravidade: 2, titulo: `${semResponsab.length} chamado(s) sem responsabilidade definida em ${h2} h`, detalhe: 'Meta das Regras: responsabilidade (proprietário, inquilino ou condomínio) definida em até 48 h.', dados: { valor: semResponsab.length, meta: 0, pior: 'maior' } });
    if (velhos.length) sug.push({ chave: 'adm_manut_velhos', gravidade: 2, titulo: `${velhos.length} chamado(s) de manutenção abertos há mais de ${lim} dias`, detalhe: '', dados: { valor: velhos.length, meta: 0, pior: 'maior' } });
    if (custo3 && custoA / fracMes > custo3 * (1 + QUEDA / 100) && hoje.getUTCDate() >= 8) sug.push({ chave: `adm_manut_custo|${mA}`, gravidade: 2, titulo: `Custo de manutenção no ritmo de ${R$(custoA / fracMes)} em ${nomeMes(mA)}`, detalhe: `Média dos 3 meses anteriores: ${R$(custo3)}.`, dados: { valor: custoA / fracMes, meta: custo3, pior: 'maior' } });
    if (atrasChaves.length) sug.push({ chave: 'adm_chaves_atraso', gravidade: 2, titulo: `${atrasChaves.length} entrega(s) de chaves com etapa atrasada`, detalhe: 'Ver Administração → Entrega de chaves.', dados: { valor: atrasChaves.length, meta: 0, pior: 'maior' } });
    const saiSem = INT ? (INT.captadores_saidos || []).filter(x => !x.equipe && x.venda > 0) : [];
    if (saiSem.length) sug.push({ chave: 'adm_captador_saiu', gravidade: 2, titulo: `${saiSem.reduce((s, x) => s + x.venda, 0)} imóveis de venda com captador fora das equipes (sem equipe conhecida)`, detalhe: saiSem.map(x => `${x.nome}: ${x.venda}`).join(' · '), dados: { valor: saiSem.length, meta: 0, pior: 'maior' } });
    if (altas.length) sug.push({ chave: 'adm_fin_altas', gravidade: 2, titulo: `${altas.length} pendência(s) alta(s) na Conferência do financeiro`, detalhe: 'Ver Financeiro → Conferência, gravidade alta.', dados: { valor: altas.length, meta: 0, pior: 'maior' } });
    return { blocos, sug };
  }

  // ── notícia da quinzena (uma por área; reaproveitada nas reuniões da área) ──
  const quinzena = `${mA}-${hoje.getUTCDate() <= 15 ? 1 : 2}`;
  const noticias = {};
  async function noticia(area) {
    if (noticias[area] !== undefined) return noticias[area];
    const [ja] = await rest(`pauta_noticias?select=*&area=eq.${area}&quinzena=eq.${quinzena}`).then(r => r.json()).catch(() => []);
    if (ja) return (noticias[area] = ja);
    const ak = process.env.ANTHROPIC_API_KEY; if (!ak) { log.push('noticia: sem ANTHROPIC_API_KEY'); return (noticias[area] = null); }
    try {
      const n = await pesquisarNoticia(ak, area, iso(addD(hoje, -15)), iso(hoje));
      if (!n) return (noticias[area] = null);
      const row = { area, quinzena, titulo: String(n.titulo || '').slice(0, 300), resumo: String(n.resumo || '').slice(0, 1200), fonte: String(n.fonte || '').slice(0, 120), link: String(n.link || '').slice(0, 600), publicada_em: /^\d{4}-\d{2}-\d{2}$/.test(n.data || '') ? n.data : null };
      const r = await rest('pauta_noticias?on_conflict=area,quinzena', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(row) });
      const j = await r.json(); return (noticias[area] = Array.isArray(j) ? j[0] : row);
    } catch (e) { log.push(`noticia ${area}: ${e.message}`); return (noticias[area] = null); }
  }
  async function pesquisarNoticia(ak, area, de, ate) {
    const pedido = `Você monta a pauta de uma reunião interna da Nova São Paulo, imobiliária de São Paulo (Zona Sul: Saúde, Vila Mariana, Moema, Campo Belo, Ipiranga e região) que vende, aluga e administra imóveis.
Pesquise na web e escolha A NOTÍCIA MAIS IMPACTANTE para o negócio publicada entre ${de} e ${ate} sobre: ${NOTICIA_AREAS[area]}.
Prefira fontes jornalísticas ou oficiais confiáveis (Valor, Folha, Estadão, G1, InfoMoney, Exame, Secovi-SP, ABRAINC, FipeZap, Banco Central, STJ, TJSP, Câmara/Senado, Diário Oficial). Ignore conteúdo patrocinado e notícias fora do período.
Responda SOMENTE com um objeto JSON, sem texto antes ou depois, neste formato:
{"titulo": "título objetivo em português", "resumo": "2 frases: o que aconteceu e por que importa para uma imobiliária de São Paulo", "fonte": "nome do veículo", "link": "URL da notícia", "data": "AAAA-MM-DD"}`;
    let messages = [{ role: 'user', content: pedido }], resp = null;
    for (let i = 0; i < 4; i++) {   // pause_turn: reenviar o histórico para o servidor continuar a pesquisa
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
        headers: { 'x-api-key': ak, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 16000, fallbacks: 'default', output_config: { effort: 'medium' },
          tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 8, user_location: { type: 'approximate', city: 'São Paulo', region: 'São Paulo', country: 'BR', timezone: 'America/Sao_Paulo' } }],
          messages }) });
      resp = await r.json();
      if (!r.ok) throw new Error(`API ${r.status}: ${JSON.stringify(resp.error || resp).slice(0, 200)}`);
      if (resp.stop_reason !== 'pause_turn') break;
      messages = [{ role: 'user', content: pedido }, { role: 'assistant', content: resp.content }];
    }
    if (!resp || resp.stop_reason === 'refusal') throw new Error('sem resposta (' + (resp && resp.stop_reason) + ')');
    const txt = (resp.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('resposta sem JSON');
    const j = JSON.parse(m[0]);
    if (!j.titulo || !/^https?:\/\//.test(j.link || '')) throw new Error('notícia incompleta');
    return j;
  }

  // ── gravar: retrato + sugestões de cada reunião ──
  const res = {};
  const cache = {};
  for (const k of so) {
    const cfg = REUNIOES[k], dia = proxima(cfg, hoje); if (!dia) continue;
    const semana = iso(segunda(dia));
    try {
      let out;
      if (cfg.area === 'vendas') out = vendas(cfg);
      else if (cfg.area === 'mkt') out = mkt();
      else if (cfg.area === 'locacao') out = cache.loc || (cache.loc = await locacao());
      else if (cfg.area === 'juridico') out = cache.jur || (cache.jur = await juridico());
      else out = cache.adm || (cache.adm = await adm());
      const sug = out.sug.map((s, i) => ({ ...s, tipo: 'dado', ordem: i }));
      if (cfg.area !== 'locacao') {   // locação: só números (Rodrigo 01/12/2026)
        const n = await noticia(cfg.area);
        if (n) sug.push({ chave: `noticia|${quinzena}`, tipo: 'noticia', gravidade: 1, ordem: 90, titulo: n.titulo, detalhe: n.resumo, fonte: n.fonte, link: n.link, dados: { publicada_em: n.publicada_em } });
      }
      await rest('pauta_retratos?on_conflict=reuniao,data_reuniao', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ reuniao: cfg.aba, data_reuniao: semana, gerado_em: new Date().toISOString(),
          dados: { titulo: cfg.titulo, dia: iso(dia), mes: mA, mes_ant: mP, ate: iso(addD(hoje, -1)), fracao_mes: Math.round(fracMes * 100), blocos: out.blocos, numeros: out.numeros || {} } }) });
      // recusadas nos últimos 60 dias: não voltam se o número não piorou
      const recus = await todas(`pauta_sugestoes?select=chave,dados&reuniao=eq.${cfg.aba}&status=eq.recusada&criado_em=gte.${iso(addD(hoje, -60))}`);
      const piorou = (s, r) => { const a = Number((s.dados || {}).valor), b = Number((r.dados || {}).valor); if (!Number.isFinite(a) || !Number.isFinite(b)) return false; return (s.dados.pior === 'menor') ? a < b : a > b; };
      const validas = sug.filter(s => { const r = recus.find(x => x.chave === s.chave); return !r || piorou(s, r); });
      const exist = await todas(`pauta_sugestoes?select=id,chave,status&reuniao=eq.${cfg.aba}&data_reuniao=eq.${semana}`);
      const porChave = new Map(exist.map(e => [e.chave, e]));
      const novas = [], agora = new Date().toISOString();
      for (const s of validas) {
        const e = porChave.get(s.chave), linha = { titulo: s.titulo, detalhe: s.detalhe || '', dados: s.dados || {}, fonte: s.fonte || '', link: s.link || '', gravidade: s.gravidade || 2, ordem: s.ordem || 0, tipo: s.tipo, atualizado_em: agora };
        if (!e) novas.push({ reuniao: cfg.aba, data_reuniao: semana, chave: s.chave, ...linha });
        else if (e.status === 'pendente') await rest(`pauta_sugestoes?id=eq.${e.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(linha) });
      }
      if (novas.length) { const r = await rest('pauta_sugestoes', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(novas) }); if (!r.ok) throw new Error('gravar sugestões ' + r.status + ' ' + (await r.text()).slice(0, 160)); }
      // pendentes que não se aplicam mais saem (decididas ficam)
      const vale = new Set(validas.map(s => s.chave));
      const sair = exist.filter(e => e.status === 'pendente' && !vale.has(e.chave)).map(e => e.id);
      if (sair.length) await rest(`pauta_sugestoes?id=in.(${sair.join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      res[k] = { dia: iso(dia), sugestoes: validas.length, novas: novas.length, removidas: sair.length };
    } catch (e) { res[k] = { erro: String(e.message).slice(0, 200) }; console.error('[pauta-gerar]', k, e.message); }
  }
  console.log('[pauta-gerar]', JSON.stringify({ res, log, segundos: Math.round((Date.now() - t0) / 1000) }));
  return { statusCode: 200 };
};
// para testar sem banco
exports._t = { proxima, paridade, PAR, spHoje, diasUteis, REUNIOES };
