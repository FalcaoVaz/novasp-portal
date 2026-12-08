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
  // /api/interno/pauta = números gerais; /api/interno/pauta-producao (2.26, 04/12/2026) = produção da equipe por corretor
  let INT = null, PR = null;
  const vendasOuLoc = so.some(k => ['vendas', 'locacao', 'adm', 'mkt'].includes(REUNIOES[k].area));
  if (vendasOuLoc) {
    const pedir = async (rota) => {
      const seg = process.env.PAUTA_SECRET || ''; if (seg.length < 32) throw new Error('PAUTA_SECRET não configurado');
      const m = Math.floor(Date.now() / 60000), sig = crypto.createHmac('sha256', seg).update(`pauta|${m}`).digest('hex');
      const r = await fetch((process.env.INTEL_URL || 'https://nspintel.netlify.app') + rota, { method: 'POST', headers: { 'x-pauta': `${m}.${sig}`, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    };
    const prodTb = so.some(k => ['vendas', 'locacao'].includes(REUNIOES[k].area));
    [INT, PR] = await Promise.all([
      pedir('/api/interno/pauta').catch(e => { log.push('intelligence: ' + e.message); return null; }),
      prodTb ? pedir('/api/interno/pauta-producao').catch(e => { log.push('intelligence produção: ' + e.message); return null; }) : null,
    ]);
  }
  const atend = (eq, mes, fin) => (INT ? INT.atendimento : []).filter(x => (!eq || x.equipe === eq) && x.mes === mes && (!fin || x.finalidade === fin))
    .reduce((s, x) => ({ leads: s.leads + x.leads, visitas: s.visitas + x.visitas, propostas: s.propostas + x.propostas, fechamentos: s.fechamentos + x.fechamentos }), { leads: 0, visitas: 0, propostas: 0, fechamentos: 0 });
  const negs = (eq, mes, fin) => (INT ? INT.negocios : []).filter(x => x.equipe === eq && x.mes === mes && x.finalidade === fin).reduce((s, x) => ({ n: s.n + x.negocios, vgv: s.vgv + x.vgv }), { n: 0, vgv: 0 });
  const media3 = (f) => { const v = [1, 2, 3].map(i => f(mesAdd(mA, -i))); return v.reduce((a, b) => a + b, 0) / 3; };

  // ── PRODUÇÃO DA EQUIPE (04/12/2026) — reuniões de vendas (1:1 com o gerente) e de locação ──
  // A reunião é o Rodrigo chamando a atenção do gerente: o retrato abre com PONTOS DE ATENÇÃO (com nomes e números) e DESTAQUES,
  // depois o funil, o atendimento ao lead, visitas, comparação com as outras equipes, canais, por corretor e carteira.
  // Fonte: Intelligence /api/interno/pauta-producao (atendimentos e visitas do Imoview, negócios oficiais, Farol). Mês atual × anterior.
  const fmtMin = m => m == null || m === '' ? '—' : m < 60 ? `${Math.round(m)} min` : m < 600 ? `${(m / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h` : `${Math.round(m / 60)} h`;
  const pc = (a, b) => b ? Math.round(a * 100 / b) + '%' : '—';
  const ehSistema = nome => /^imoview$/i.test(String(nome || '').trim());   // conta genérica do Imoview: lead que não foi para nenhum corretor
  const nomeCor = cod => { const n = PR && (PR.nomes || []).find(x => String(x.codigo) === String(cod)); return n ? (ehSistema(n.nome) ? 'Conta "imoview" (sem corretor)' : n.nome) : (cod ? 'cód. ' + cod : 'sem corretor'); };
  const primeiro = t => String(t || '').split(/\s+/).slice(0, 2).join(' ');
  const somar = (lista, campos) => lista.reduce((t, x) => { campos.forEach(c => { t[c] = (t[c] || 0) + (Number(x[c]) || 0); }); return t; }, {});
  const CF = ['leads', 'descartados', 'com_visita', 'com_proposta', 'negocios', 'respondidos', 'resp_15', 'resp_60', 'sem_resposta', 'repique', 'quentes'];
  const eqMes = (eq, fin, mes) => { const r = PR ? (PR.equipes || []).find(x => x.equipe === eq && x.finalidade === fin && x.mes === mes) : null; return r || { leads: 0 }; };
  function producao(eq, fin, area, comparar = true) {
    const vazio = { atencao: null, blocos: [], sug: [] };
    if (!PR) return { ...vazio, blocos: [{ titulo: `${eq} — produção da equipe`, itens: [{ rotulo: 'Números da produção indisponíveis agora (Intelligence)', valor: '—' }] }] };
    const TR = !!PR.tem_resposta, limResp = meta(area, 'tempo_resposta_min') || 30;
    const tA = eqMes(eq, fin, mA), tP = eqMes(eq, fin, mP), n = (o, k) => Number((o || {})[k] || 0);
    // por corretor
    const cods = new Set();
    const fun = mes => { const m = new Map(); (PR.funil || []).filter(x => x.equipe === eq && x.finalidade === fin && x.mes === mes).forEach(x => { m.set(String(x.codigo), x); cods.add(String(x.codigo)); }); return m; };
    const fA = fun(mA), fP = fun(mP);
    const vis = mes => { const m = new Map(); (PR.visitas || []).filter(x => x.equipe === eq && x.finalidade === fin && x.mes === mes).forEach(x => { const k = String(x.codigo); const o = m.get(k) || {}; ['realizadas', 'sem_baixa', 'agendadas'].forEach(c => o[c] = (o[c] || 0) + n(x, c)); m.set(k, o); cods.add(k); }); return m; };
    const vA = vis(mA), vP = vis(mP);
    const visT = (m) => somar([...m.values()], ['realizadas', 'sem_baixa', 'agendadas']);
    const vTA = visT(vA), vTP = visT(vP);
    const vis3 = media3(mes => visT(vis(mes)).realizadas);
    const par = new Map(); (PR.parados || []).filter(x => x.equipe === eq && x.finalidade === fin).forEach(x => { par.set(String(x.codigo), x); cods.add(String(x.codigo)); });
    const parT = somar([...par.values()], ['em_atendimento', 'parados_7', 'parados_15', 'quentes_parados']);
    const cartL = (PR.carteira || []).filter(x => x.finalidade === fin && (fin === 'locacao' ? true : x.equipe === eq));
    const cart = new Map(); cartL.filter(x => x.equipe === eq).forEach(x => cart.set(String(x.codigo), x));
    const cartT = somar(cartL, ['ativos', 'destacar', 'ajustar_preco', 'melhorar_anuncio', 'rever_tudo', 'conferir', 'sem_lead_60']);
    const negL = mes => (PR.negocios || []).filter(x => x.equipe === eq && x.finalidade === fin && x.mes === mes);
    const ngA = negL(mA), ngP = negL(mP), ngT = l => somar(l, ['negocios', 'vgv']);
    const capt = new Map(((INT && INT.corretores) || []).filter(c => c.equipe === eq).map(c => [String(c.codigo), c]));
    const captDe = (c, k) => !c ? 0 : fin === 'locacao' ? c[k].locacao_area + 0 : c[k].venda_area + c[k].locacao_area;
    const lead3 = media3(mes => n(eqMes(eq, fin, mes), 'leads')), conv3 = media3(mes => { const t = eqMes(eq, fin, mes); return t.leads ? t.com_visita / t.leads : 0; });
    // equipes de comparação (vendas)
    const outras = fin === 'venda' ? EQUIPES_VENDA.filter(e => e !== eq) : [];
    const media = (f) => { const v = outras.map(f).filter(x => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

    const linhas = [...cods].filter(k => k && k !== 'null').map(k => {
      const a = fA.get(k) || {}, p = fP.get(k) || {}, va = vA.get(k) || {}, vp = vP.get(k) || {}, pa = par.get(k) || {}, ca = cart.get(k) || {}, cc = capt.get(k);
      const nm = (PR.nomes || []).find(z => String(z.codigo) === k);
      return { k, nome: nomeCor(k), sist: !!(nm && ehSistema(nm.nome)), a, p, va, vp, pa, ca, captA: cc ? captDe(cc, 'mes_atual') : null, captP: cc ? captDe(cc, 'mes_anterior') : null };
    }).filter(x => n(x.a, 'leads') || n(x.p, 'leads') || n(x.va, 'realizadas') || n(x.pa, 'em_atendimento') || x.captA)
      .sort((x, y) => n(y.a, 'leads') - n(x.a, 'leads') || n(y.p, 'leads') - n(x.p, 'leads'));
    const lista = (arr, f, max = 5) => arr.slice(0, max).map(f).join(', ') + (arr.length > max ? ` e mais ${arr.length - max}` : '');

    // ── PONTOS DE ATENÇÃO e DESTAQUES ──
    const at = [], sug = [];
    const ponto = (nivel, texto, s) => { at.push({ nivel, texto }); if (s) sug.push(s); };
    if (TR && n(tA, 'sem_resposta')) { const q = linhas.filter(x => n(x.a, 'sem_resposta')).sort((x, y) => n(y.a, 'sem_resposta') - n(x.a, 'sem_resposta'));
      ponto('vermelho', `${n(tA, 'sem_resposta')} leads do mês SEM NENHUMA RESPOSTA: ${lista(q, x => `${primeiro(x.nome)} (${n(x.a, 'sem_resposta')})`)}`,
        { chave: `sem_resposta|${eq}|${mA}`, gravidade: 3, titulo: `${n(tA, 'sem_resposta')} leads sem resposta na ${eq}`, detalhe: q.map(x => `${x.nome} (${n(x.a, 'sem_resposta')})`).join(' · '), dados: { valor: n(tA, 'sem_resposta'), meta: 0, pior: 'maior', lista: q.map(x => ({ nome: x.nome, v: n(x.a, 'sem_resposta') })) } }); }
    if (TR && tA.resp_mediana != null && tA.resp_mediana > limResp && n(tA, 'leads') >= 10) { const q = linhas.filter(x => x.a.resp_mediana != null && n(x.a, 'leads') >= 3 && x.a.resp_mediana > limResp).sort((x, y) => y.a.resp_mediana - x.a.resp_mediana);
      ponto(tA.resp_mediana > limResp * 2 ? 'vermelho' : 'amarelo', `Tempo de resposta ${fmtMin(tA.resp_mediana)} (meta ${limResp} min, horário comercial)${tP.resp_mediana != null ? ` · ${nomeMes(mP)}: ${fmtMin(tP.resp_mediana)}` : ''}. Mais lentos: ${lista(q, x => `${primeiro(x.nome)} ${fmtMin(x.a.resp_mediana)}`, 4)}`,
        { chave: `tempo_resposta|${eq}|${mA}`, gravidade: tA.resp_mediana > limResp * 2 ? 3 : 2, titulo: `Tempo de resposta da ${eq}: ${fmtMin(tA.resp_mediana)} (meta ${limResp} min)`, detalhe: q.map(x => `${x.nome} (${fmtMin(x.a.resp_mediana)})`).join(' · '), dados: { valor: tA.resp_mediana, meta: limResp, pior: 'maior' } }); }
    if (TR && n(parT, 'quentes_parados')) { const q = linhas.filter(x => n(x.pa, 'quentes_parados')).sort((x, y) => n(y.pa, 'quentes_parados') - n(x.pa, 'quentes_parados'));
      ponto('vermelho', `${n(parT, 'quentes_parados')} clientes QUENTES sem contato há 3+ dias: ${lista(q, x => `${primeiro(x.nome)} (${n(x.pa, 'quentes_parados')})`)}`); }
    if (TR && n(parT, 'parados_7')) { const q = linhas.filter(x => n(x.pa, 'parados_7')).sort((x, y) => n(y.pa, 'parados_7') - n(x.pa, 'parados_7'));
      ponto(n(parT, 'parados_7') > n(parT, 'em_atendimento') / 3 ? 'vermelho' : 'amarelo', `${n(parT, 'parados_7')} de ${n(parT, 'em_atendimento')} atendimentos em aberto sem interação há 7+ dias (${n(parT, 'parados_15')} há 15+): ${lista(q, x => `${primeiro(x.nome)} (${n(x.pa, 'parados_7')})`)}`,
        { chave: `parados|${eq}|${iso(segunda(hoje))}`, gravidade: 2, titulo: `${n(parT, 'parados_7')} atendimentos da ${eq} parados há mais de 7 dias`, detalhe: q.map(x => `${x.nome} (${n(x.pa, 'parados_7')})`).join(' · '), dados: { valor: n(parT, 'parados_7'), meta: 0, pior: 'maior' } }); }
    if (vTA.sem_baixa) { const q = linhas.filter(x => n(x.va, 'sem_baixa')).sort((x, y) => n(y.va, 'sem_baixa') - n(x.va, 'sem_baixa'));
      ponto('amarelo', `${vTA.sem_baixa} visitas com data passada e sem baixa no Imoview (não contam como realizadas${vTP.sem_baixa ? `; em ${nomeMes(mP)} ficaram ${vTP.sem_baixa}` : ''}): ${lista(q, x => `${primeiro(x.nome)} (${n(x.va, 'sem_baixa')})`)}`,
        vTA.sem_baixa >= 3 ? { chave: `visita_sem_baixa|${eq}|${mA}`, gravidade: 2, titulo: `${vTA.sem_baixa} visitas da ${eq} sem baixa no Imoview`, detalhe: q.map(x => `${x.nome} (${n(x.va, 'sem_baixa')})`).join(' · '), dados: { valor: vTA.sem_baixa, meta: 0, pior: 'maior' } } : null); }
    const convA = tA.leads ? tA.com_visita / tA.leads : null, convP = tP.leads ? tP.com_visita / tP.leads : null;
    const convOut = media(e => { const t = eqMes(e, fin, mP); return t.leads >= 20 ? t.com_visita / t.leads : null; });
    if (fin === 'venda' && convOut && convP != null && tP.leads >= 30 && convP < convOut * 0.8) ponto('amarelo', `Em ${nomeMes(mP)}, ${pc(tP.com_visita, tP.leads)} dos leads viraram visita; nas outras equipes, ${Math.round(convOut * 100)}%`);
    if (fin === 'locacao' && conv3 && convA != null && !cedo && tA.leads >= 30 && convA < conv3 * 0.8) ponto('amarelo', `Só ${pc(tA.com_visita, tA.leads)} dos leads do mês viraram visita (média dos 3 meses: ${Math.round(conv3 * 100)}%)`);
    const sist = linhas.find(x => x.sist);
    if (sist && (n(sist.a, 'leads') || n(sist.p, 'leads') || n(sist.pa, 'em_atendimento'))) ponto('vermelho', `${n(sist.a, 'leads')} leads do mês (${nomeMes(mP)}: ${n(sist.p, 'leads')}) ficaram na conta "imoview", sem corretor${n(sist.pa, 'em_atendimento') ? ` · ${n(sist.pa, 'em_atendimento')} ainda em aberto nela` : ''}`,
      { chave: `conta_imoview|${eq}|${mA}`, gravidade: 3, titulo: `Leads da ${eq} parados na conta "imoview", sem corretor`, detalhe: `${n(sist.a, 'leads')} no mês atual e ${n(sist.p, 'leads')} em ${nomeMes(mP)}. Distribuir para um corretor no Imoview.`, dados: { valor: n(sist.a, 'leads') + n(sist.p, 'leads'), meta: 0, pior: 'maior' } });
    const corrs = linhas.filter(x => !x.sist);
    const semVisita = corrs.filter(x => n(x.p, 'leads') >= 10 && !n(x.p, 'com_visita'));
    if (semVisita.length) ponto('amarelo', `Receberam 10+ leads em ${nomeMes(mP)} e não levaram nenhum à visita: ${lista(semVisita, x => `${primeiro(x.nome)} (${n(x.p, 'leads')} leads)`)}`);
    const descarte = corrs.filter(x => n(x.p, 'leads') >= 10 && n(x.p, 'descartados') / n(x.p, 'leads') > 0.6);
    if (descarte.length) ponto('amarelo', `Descartaram mais de 60% dos leads em ${nomeMes(mP)}: ${lista(descarte, x => `${primeiro(x.nome)} (${pc(n(x.p, 'descartados'), n(x.p, 'leads'))})`)}`);
    if (TR && n(tA, 'repique')) ponto('amarelo', `${n(tA, 'repique')} leads do mês voltaram para a piscina (repique) por falta de atendimento`);
    if (fin === 'venda') { const metaCapt = meta('vendas', 'captacoes_mes') || 5; const q = linhas.filter(x => x.captP != null && x.captP < metaCapt).sort((x, y) => x.captP - y.captP);
      if (q.length) ponto('amarelo', `Abaixo de ${metaCapt} captações na área em ${nomeMes(mP)}: ${lista(q, x => `${primeiro(x.nome)} (${x.captP})`, 8)}`); }
    if (cartT.ativos) { const sl = pc(cartT.sem_lead_60, cartT.ativos); if (cartT.sem_lead_60 / cartT.ativos > 0.5) ponto('amarelo', `${sl} da carteira (${cartT.sem_lead_60} de ${cartT.ativos} imóveis) sem nenhum lead há 60 dias · Farol: ${cartT.ajustar_preco} para ajustar preço, ${cartT.melhorar_anuncio + cartT.rever_tudo} para melhorar o anúncio`); }
    // destaques (para elogiar)
    const dest = [];
    if (ngA.length) dest.push(`Negócios em ${nomeMes(mA)}: ${ngA.map(x => `${primeiro(x.corretor)}${x.vgv ? ' ' + R$(x.vgv) : ''}`).join(', ')}`);
    if (ngP.length) dest.push(`Fecharam em ${nomeMes(mP)}: ${ngP.map(x => `${primeiro(x.corretor)}${x.negocios > 1 ? ` (${x.negocios})` : ''}${x.vgv ? ' ' + R$(x.vgv) : ''}`).join(', ')}`);
    const melhorConv = corrs.filter(x => n(x.p, 'leads') >= 10).sort((x, y) => n(y.p, 'com_visita') / n(y.p, 'leads') - n(x.p, 'com_visita') / n(x.p, 'leads'))[0];
    if (melhorConv && n(melhorConv.p, 'com_visita')) dest.push(`Melhor conversão em ${nomeMes(mP)}: ${primeiro(melhorConv.nome)}, ${pc(n(melhorConv.p, 'com_visita'), n(melhorConv.p, 'leads'))} dos leads em visita`);
    if (TR) { const r = corrs.filter(x => x.a.resp_mediana != null && n(x.a, 'leads') >= 5).sort((x, y) => x.a.resp_mediana - y.a.resp_mediana)[0]; if (r && r.a.resp_mediana <= limResp) dest.push(`Mais rápido no mês: ${primeiro(r.nome)}, responde em ${fmtMin(r.a.resp_mediana)}`); }
    const topVis = linhas.filter(x => n(x.va, 'realizadas')).sort((x, y) => n(y.va, 'realizadas') - n(x.va, 'realizadas'))[0];
    if (topVis) dest.push(`Mais visitas realizadas no mês: ${primeiro(topVis.nome)} (${n(topVis.va, 'realizadas')})`);
    if (fin === 'venda') { const metaCapt = meta('vendas', 'captacoes_mes') || 5; const q = linhas.filter(x => x.captA != null && x.captA >= metaCapt); if (q.length) dest.push(`Já bateram a meta de captação no mês: ${q.map(x => `${primeiro(x.nome)} (${x.captA})`).join(', ')}`); }
    dest.forEach(t => at.push({ nivel: 'verde', texto: t }));
    if (!TR) at.push({ nivel: 'info', texto: 'Tempo de resposta, leads sem resposta e atendimentos parados aparecem depois da varredura dos atendimentos no Intelligence.' });
    const ORD = { vermelho: 0, amarelo: 1, verde: 2, info: 3 }; at.sort((x, y) => ORD[x.nivel] - ORD[y.nivel]);   // estável: mantém a ordem dentro do nível
    const atencao = { titulo: `${eq} — pontos de atenção`, tipo: 'atencao', itens: at.length ? at : [{ nivel: 'verde', texto: 'Nada fora do esperado.' }] };

    // ── números de apoio ──
    const blocos = [];
    const etapas = [{ rotulo: 'Leads', a: n(tA, 'leads'), p: n(tP, 'leads') }];
    if (TR) etapas.push({ rotulo: 'Respondidos', a: n(tA, 'respondidos'), p: n(tP, 'respondidos') });
    etapas.push({ rotulo: 'Com visita', a: n(tA, 'com_visita'), p: n(tP, 'com_visita') }, { rotulo: 'Com proposta', a: n(tA, 'com_proposta'), p: n(tP, 'com_proposta') }, { rotulo: 'Negócio', a: n(tA, 'negocios'), p: n(tP, 'negocios') });
    blocos.push({ titulo: `${eq} — funil dos leads do mês`, tipo: 'funil', nota: 'Leads que entraram no mês e até onde chegaram (descartados ficam no meio do caminho).', etapas, itens: etapas.map(e => ({ rotulo: e.rotulo, valor: String(e.a), ant: String(e.p) })) });
    const itAt = [];
    if (TR) itAt.push(
      { rotulo: 'Tempo de resposta (mediana)', valor: fmtMin(tA.resp_mediana), ant: fmtMin(tP.resp_mediana), meta: `meta ${limResp} min · horário comercial`, cor: tA.resp_mediana == null ? '' : tA.resp_mediana <= limResp ? 'verde' : tA.resp_mediana <= limResp * 2 ? 'amarelo' : 'vermelho' },
      { rotulo: 'Respondidos em até 15 min', valor: pc(n(tA, 'resp_15'), n(tA, 'leads')), ant: pc(n(tP, 'resp_15'), n(tP, 'leads')), nota: `em até 1 h: ${pc(n(tA, 'resp_60'), n(tA, 'leads'))}` },
      { rotulo: 'Sem nenhuma resposta', valor: String(n(tA, 'sem_resposta')), ant: String(n(tP, 'sem_resposta')), cor: n(tA, 'sem_resposta') ? 'vermelho' : 'verde' },
      { rotulo: 'Voltaram à piscina (repique)', valor: String(n(tA, 'repique')), ant: String(n(tP, 'repique')), cor: n(tA, 'repique') ? 'amarelo' : '' },
      { rotulo: 'Em aberto sem interação há 7+ dias', valor: `${n(parT, 'parados_7')} de ${n(parT, 'em_atendimento')}`, nota: `${n(parT, 'quentes_parados')} quentes parados há 3+ dias`, cor: n(parT, 'parados_7') ? 'amarelo' : 'verde' });
    itAt.push({ rotulo: 'Descartados', valor: pc(n(tA, 'descartados'), n(tA, 'leads')), ant: pc(n(tP, 'descartados'), n(tP, 'leads')), nota: `${n(tA, 'descartados')} de ${n(tA, 'leads')} leads` },
      { rotulo: 'Leads do mês', valor: String(n(tA, 'leads')), ant: String(n(tP, 'leads')), var: varx(n(tA, 'leads'), lead3), ritmo: `ritmo ${Math.round(n(tA, 'leads') / fracMes)} · média 3 meses ${Math.round(lead3)}`, cor: !cedo && lead3 && n(tA, 'leads') / fracMes < lead3 * (1 - QUEDA / 100) ? 'vermelho' : '' });
    blocos.push({ titulo: `${eq} — atendimento ao lead`, itens: itAt });
    const nA = ngT(ngA), nP = ngT(ngP);
    blocos.push({ titulo: `${eq} — visitas e fechamentos`, itens: [
      { rotulo: 'Visitas realizadas (pela data da visita)', valor: String(vTA.realizadas || 0), ant: String(vTP.realizadas || 0), var: varx(vTA.realizadas || 0, vis3), ritmo: `ritmo ${Math.round((vTA.realizadas || 0) / fracMes)} · média 3 meses ${Math.round(vis3)}`, cor: !cedo && vis3 && (vTA.realizadas || 0) / fracMes < vis3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
      { rotulo: 'Visitas sem baixa no Imoview', valor: String(vTA.sem_baixa || 0), ant: String(vTP.sem_baixa || 0), cor: vTA.sem_baixa ? 'amarelo' : 'verde' },
      { rotulo: 'Visitas agendadas (próximos dias)', valor: String(vTA.agendadas || 0) },
      { rotulo: 'Leads com proposta', valor: String(n(tA, 'com_proposta')), ant: String(n(tP, 'com_proposta')), nota: `visita → proposta ${pc(n(tA, 'com_proposta'), n(tA, 'com_visita'))}` },
      { rotulo: fin === 'venda' ? 'Negócios (oficiais)' : 'Contratos fechados (oficiais)', valor: `${nA.negocios || 0}${nA.vgv ? ' · ' + R$(nA.vgv) : ''}`, ant: `${nP.negocios || 0}${nP.vgv ? ' · ' + R$(nP.vgv) : ''}`, nota: ngA.length ? ngA.map(x => primeiro(x.corretor)).join(', ') : ngP.length ? `${nomeMes(mP)}: ${ngP.map(x => primeiro(x.corretor)).join(', ')}` : '' },
    ] });
    // comparação
    if (fin === 'venda' && comparar) {
      const linhaEq = (e) => { const a = eqMes(e, fin, mA), p = eqMes(e, fin, mP), nc = (PR.funil || []).filter(x => x.equipe === e && x.finalidade === fin && x.mes === mP && x.leads > 0).length;
        const vgvP = negs(e, mP, 'venda').vgv;
        return { nome: e.replace('Equipe ', ''), destaque: e === eq, cel: { leads: { v: a.leads || 0, ant: p.leads || 0 }, lpc: { v: nc ? Math.round((p.leads || 0) / nc) : '—' },
          resp: { v: TR ? fmtMin(a.resp_mediana) : '—', ant: TR ? fmtMin(p.resp_mediana) : null }, semr: { v: TR ? pc(a.sem_resposta || 0, a.leads) : '—' },
          conv: { v: pc(a.com_visita || 0, a.leads), ant: pc(p.com_visita || 0, p.leads) }, neg: { v: a.negocios || 0, ant: p.negocios || 0 }, vgv: { v: vgvP ? R$(vgvP) : '—' } } }; };
      blocos.push({ titulo: 'Comparação com as outras equipes de venda', tipo: 'tabela', nota: `Mês atual (${nomeMes(mA)}) com ${nomeMes(mP)} embaixo. Leads por corretor e VGV: ${nomeMes(mP)} fechado.`,
        colunas: [{ k: 'leads', rotulo: 'Leads' }, { k: 'lpc', rotulo: `Leads/corretor (${nomeMes(mP)})` }, { k: 'resp', rotulo: 'Resposta' }, { k: 'semr', rotulo: 'Sem resposta' }, { k: 'conv', rotulo: 'Lead → visita' }, { k: 'neg', rotulo: 'Negócios' }, { k: 'vgv', rotulo: `VGV ${nomeMes(mP)}` }],
        linhas: EQUIPES_VENDA.map(linhaEq), itens: [] });
    } else {
      const meses = [-3, -2, -1, 0].map(i => mesAdd(mA, i));
      blocos.push({ titulo: `${eq} — evolução dos últimos meses`, tipo: 'tabela', nota: 'Leads que entraram em cada mês e o que aconteceu com eles.',
        colunas: [{ k: 'leads', rotulo: 'Leads' }, { k: 'resp', rotulo: 'Resposta' }, { k: 'semr', rotulo: 'Sem resposta' }, { k: 'conv', rotulo: 'Lead → visita' }, { k: 'prop', rotulo: 'Com proposta' }, { k: 'neg', rotulo: 'Negócio' }, { k: 'desc', rotulo: 'Descartados' }],
        linhas: meses.map(m => { const t = eqMes(eq, fin, m); return { nome: nomeMes(m) + (m === mA ? ' (até hoje)' : ''), destaque: m === mA, cel: { leads: { v: t.leads || 0 }, resp: { v: TR ? fmtMin(t.resp_mediana) : '—' }, semr: { v: TR ? (t.sem_resposta || 0) : '—' }, conv: { v: pc(t.com_visita || 0, t.leads) }, prop: { v: t.com_proposta || 0 }, neg: { v: t.negocios || 0 }, desc: { v: pc(t.descartados || 0, t.leads) } } }; }), itens: [] });
    }
    // canais
    const can = mes => (PR.canais || []).filter(x => x.equipe === eq && x.finalidade === fin && x.mes === mes);
    const cA = can(mA), cP = can(mP), canais = [...new Set([...cA, ...cP].map(x => x.canal))];
    const cRow = (l, c) => l.find(x => x.canal === c) || {};
    const cOrd = canais.map(c => ({ c, a: cRow(cA, c), p: cRow(cP, c) })).sort((x, y) => (n(y.p, 'leads') + n(y.a, 'leads')) - (n(x.p, 'leads') + n(x.a, 'leads'))).slice(0, 8);
    if (cOrd.length) blocos.push({ titulo: `${eq} — de onde vêm os leads`, tipo: 'tabela', nota: `Mês atual com ${nomeMes(mP)} embaixo.`,
      colunas: [{ k: 'leads', rotulo: 'Leads' }, { k: 'conv', rotulo: 'Lead → visita' }, { k: 'neg', rotulo: 'Negócios' }],
      linhas: cOrd.map(x => ({ nome: x.c, cel: { leads: { v: n(x.a, 'leads'), ant: n(x.p, 'leads') }, conv: { v: pc(n(x.a, 'com_visita'), n(x.a, 'leads')), ant: pc(n(x.p, 'com_visita'), n(x.p, 'leads')) }, neg: { v: n(x.a, 'negocios'), ant: n(x.p, 'negocios') } } })), itens: [] });
    // por corretor
    if (linhas.length) {
      const corR = x => x.a.resp_mediana == null ? '' : x.a.resp_mediana <= limResp ? 'verde' : x.a.resp_mediana <= limResp * 2 ? 'amarelo' : 'vermelho';
      const colunas = [{ k: 'leads', rotulo: 'Leads' }];
      if (TR) colunas.push({ k: 'resp', rotulo: 'Resposta' }, { k: 'semr', rotulo: 'Sem resposta' }, { k: 'par', rotulo: 'Parados 7d+' });
      colunas.push({ k: 'vis', rotulo: 'Visitas' }, { k: 'conv', rotulo: 'Lead → visita' }, { k: 'prop', rotulo: 'Com proposta' }, { k: 'neg', rotulo: 'Negócio' }, { k: 'capt', rotulo: fin === 'venda' ? 'Captações na área' : 'Captações' }, { k: 'cart', rotulo: 'Carteira sem lead 60d' });
      blocos.push({ titulo: `${eq} — por corretor`, tipo: 'tabela', nota: `Mês atual com ${nomeMes(mP)} embaixo. Visitas pela data da visita; o resto pelos leads que entraram no mês.`, colunas,
        linhas: linhas.map(x => ({ nome: x.nome, cel: {
          leads: { v: n(x.a, 'leads'), ant: n(x.p, 'leads') },
          resp: { v: fmtMin(x.a.resp_mediana), ant: fmtMin(x.p.resp_mediana), cor: corR(x) },
          semr: { v: n(x.a, 'sem_resposta'), ant: n(x.p, 'sem_resposta'), cor: n(x.a, 'sem_resposta') ? 'vermelho' : '' },
          par: { v: n(x.pa, 'parados_7'), cor: n(x.pa, 'parados_7') >= 5 ? 'amarelo' : '' },
          vis: { v: n(x.va, 'realizadas'), ant: n(x.vp, 'realizadas'), cor: n(x.va, 'sem_baixa') ? 'amarelo' : '', nota: n(x.va, 'sem_baixa') ? `${n(x.va, 'sem_baixa')} sem baixa` : '' },
          conv: { v: pc(n(x.a, 'com_visita'), n(x.a, 'leads')), ant: pc(n(x.p, 'com_visita'), n(x.p, 'leads')) },
          prop: { v: n(x.a, 'com_proposta'), ant: n(x.p, 'com_proposta') },
          neg: { v: n(x.a, 'negocios'), ant: n(x.p, 'negocios'), cor: n(x.a, 'negocios') ? 'verde' : '' },
          capt: { v: x.captA == null ? '—' : x.captA, ant: x.captP == null ? null : x.captP },
          cart: { v: x.ca.ativos ? `${x.ca.sem_lead_60} de ${x.ca.ativos}` : '—' } } })), itens: [] });
    }
    // carteira
    if (cartT.ativos) blocos.push({ titulo: fin === 'locacao' ? 'Carteira de locação — Farol do Intelligence' : `${eq} — carteira (Farol do Intelligence)`, itens: [
      { rotulo: 'Imóveis ativos', valor: String(cartT.ativos) },
      { rotulo: 'Sem lead há 60 dias', valor: `${cartT.sem_lead_60} (${pc(cartT.sem_lead_60, cartT.ativos)})`, cor: cartT.sem_lead_60 / cartT.ativos > 0.5 ? 'amarelo' : '' },
      { rotulo: 'Destacar', valor: String(cartT.destacar), nota: 'bom preço: vale anunciar mais' },
      { rotulo: 'Ajustar preço', valor: String(cartT.ajustar_preco), nota: 'acima do mercado', cor: cartT.ajustar_preco > cartT.ativos / 3 ? 'amarelo' : '' },
      { rotulo: 'Melhorar anúncio / rever tudo', valor: String(cartT.melhorar_anuncio + cartT.rever_tudo) },
    ] });
    return { atencao, blocos, sug };
  }

  // ── blocos por área ──
  const cedo = hoje.getUTCDate() < 8;   // começo do mês: ritmo ainda não diz nada → sem cor
  // 08/12/2026 (Rodrigo): ▲▼ claro em cada número do mês — atual × esperado até hoje (média dos 3 meses anteriores × % do mês)
  const varx = (a, m3, { maiorPior = false, base = 'média de 3 meses' } = {}) => {
    if (cedo || !m3) return null;
    const d = a / (m3 * fracMes) - 1, bom = maiorPior ? d < 0 : d > 0;
    return { txt: `${d >= 0 ? '▲' : '▼'} ${d > 0 ? '+' : ''}${Math.round(d * 100)}% vs esperado (${base})`, cor: Math.abs(d) < 0.05 ? '' : bom ? 'verde' : Math.abs(d) >= QUEDA / 100 ? 'vermelho' : 'amarelo' };
  };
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
      const pr = producao(eq, 'venda', 'vendas', eq === cfg.equipes[0]); if (pr.atencao) blocos.push(pr.atencao);
      blocos.push({ titulo: `${eq} — resultado do mês`, itens: [
        { rotulo: 'VGV', valor: R$(nA.vgv), ant: R$(nP.vgv), var: varx(nA.vgv, metaVgv, { base: 'meta do mês' }), meta: `${R$(esperado)} esperado até hoje (meta ${R$(metaVgv)})`, ritmo: `ritmo para fechar em ${R$(proj)}`, cor: cor(nA.vgv, esperado) },
        { rotulo: 'Negócios', valor: String(nA.n), ant: String(nP.n), nota: `${nomeMes(mP)}: ${pos}º VGV entre ${rank.length} equipes` },
        { rotulo: `Captações na área (${corr.length} corretores)`, valor: String(corr.reduce((s, c) => s + capt(c), 0)), ant: String(corr.reduce((s, c) => s + captP(c), 0)), meta: `${metaCapt} por corretor no mês`, ritmo: `${abaixoAgora} abaixo do ritmo hoje · ${nomeMes(mP)}: ${abaixoP.length} abaixo da meta`, cor: cedo ? '' : abaixoAgora === 0 ? 'verde' : abaixoAgora <= corr.length / 3 ? 'amarelo' : 'vermelho' },
        { rotulo: 'Leads', valor: String(aA.leads), ant: String(aP.leads), var: varx(aA.leads, lead3), ritmo: `ritmo ${Math.round(aA.leads / fracMes)} · média 3 meses ${Math.round(lead3)}`, cor: !cedo && lead3 && aA.leads / fracMes < lead3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
        { rotulo: 'Visitas', valor: String(aA.visitas), ant: String(aP.visitas), var: varx(aA.visitas, vis3), ritmo: `ritmo ${Math.round(aA.visitas / fracMes)} · média 3 meses ${Math.round(vis3)}`, cor: !cedo && vis3 && aA.visitas / fracMes < vis3 * (1 - QUEDA / 100) ? 'vermelho' : '' },
      ].filter(it => !(PR && ['Leads', 'Visitas'].includes(it.rotulo))) });   // com a produção, leads e visitas estão no funil
      blocos.push(...pr.blocos); sug.push(...pr.sug);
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
    // portais que a NovaSP não usa mais (Rodrigo 08/12/2026): Casa Mineira e C2S — fora do bloco e das sugestões
    const CANAIS_FORA = /casa\s*mineira|^c2s$|^cs2$/i;
    const C = (INT.canais || []).filter(x => !CANAIS_FORA.test(String(x.canal || '').trim())), FIN = { venda: 'venda', locacao: 'locação' };
    const de = (mes, fin) => C.filter(x => x.mes === mes && x.finalidade === fin);
    // 08/12/2026 (Rodrigo): deixar claro o que PIOROU e o que MELHOROU. Mês atual × esperado até hoje (média do trimestre anterior
    // proporcional ao mês percorrido) e o mês anterior fechado (leads → visita → proposta → negócio) × o trimestre antes dele.
    // Números com a mesma conta da tela Análises → Canais do Intelligence (leads válidos pela data de entrada; negócios oficiais).
    const N = (o, k) => Number((o || {})[k] || 0), soma = (l, k) => l.reduce((t, x) => t + N(x, k), 0);
    const mediaDe = (ref, f) => [1, 2, 3].reduce((t, i) => t + f(mesAdd(ref, -i)), 0) / 3;
    const TRI = `${nomeMes(mesAdd(mA, -3))} a ${nomeMes(mP)}`, TRIP = `${nomeMes(mesAdd(mP, -3))} a ${nomeMes(mesAdd(mP, -1))}`;
    const pcx = (a, b) => b ? (a * 100 / b).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
    const ruim = [], bom = [], tabs = [];
    for (const fin of ['venda', 'locacao']) {
      const CAMPOS = ['leads', 'atend_visita', 'visitas', 'propostas', 'negocios', 'vgv', 'comissao'];
      const tot = mes => { const l = de(mes, fin), o = {}; CAMPOS.forEach(k => o[k] = soma(l, k)); return o; };
      const doCanal = c => mes => de(mes, fin).find(x => x.canal === c) || {};
      const linha = (nome, get, total) => {
        const a = get(mA), p = get(mP), m3 = mediaDe(mA, m => N(get(m), 'leads')), esp = m3 * fracMes;
        const lT = mediaDe(mP, m => N(get(m), 'leads')), vT = mediaDe(mP, m => N(get(m), 'atend_visita')), nT = mediaDe(mP, m => N(get(m), 'negocios'));
        return { nome, total, a, p, m3, esp, dv: esp ? N(a, 'leads') / esp - 1 : null, convP: N(p, 'leads') ? N(p, 'atend_visita') / N(p, 'leads') : null, convT: lT ? vT / lT : null, lT, nT };
      };
      const lin = [...new Set(C.filter(x => x.finalidade === fin).map(x => x.canal))].map(c => linha(c, doCanal(c), false))
        .filter(x => (x.m3 >= 5 || N(x.a, 'leads') >= 5) && !CANAIS_FORA.test(x.nome) && (N(x.a, 'leads') > 0 || N(x.p, 'leads') > 0))   // sem portal desligado nem canal parado
        .sort((x, y) => y.m3 - x.m3);
      const T = linha(`Total de ${FIN[fin]}`, tot, true);
      const sinal = (d, forte = QUEDA / 100) => d == null || Math.abs(d) < 0.05 ? '' : d > 0 ? 'verde' : d <= -forte ? 'vermelho' : 'amarelo';
      const seta = d => d == null ? '—' : `${d >= 0 ? '▲' : '▼'} ${d > 0 ? '+' : ''}${Math.round(d * 100)}%`;
      const cel = x => {
        const dc = x.convP != null && x.convT ? x.convP / x.convT - 1 : null, dn = x.nT ? N(x.p, 'negocios') / x.nT - 1 : null;
        return { nome: x.nome, destaque: x.total, cel: {
          la: { v: N(x.a, 'leads') }, esp: { v: Math.round(x.esp), ant: `média ${Math.round(x.m3)}/mês` },
          var: { v: cedo ? '—' : seta(x.dv), cor: cedo ? '' : sinal(x.dv) },
          lp: { v: N(x.p, 'leads'), ant: `média ${Math.round(x.lT)}` },
          cv: { v: pcx(N(x.p, 'atend_visita'), N(x.p, 'leads')), ant: x.convT != null ? `${TRIP}: ${(x.convT * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : null, cor: N(x.p, 'leads') >= 30 ? sinal(dc) : '' },
          vis: { v: N(x.p, 'atend_visita'), ant: N(x.p, 'visitas') !== N(x.p, 'atend_visita') ? `${N(x.p, 'visitas')} visitas` : null },
          pr: { v: N(x.p, 'propostas') },
          ng: { v: N(x.p, 'negocios'), ant: `média ${x.nT.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}`, cor: x.nT >= 1 ? sinal(dn, 0.3) : '' } } };
      };
      tabs.push({ titulo: `Leads de ${FIN[fin]} por canal — ${nomeMes(mA)} até hoje e ${nomeMes(mP)} fechado`, tipo: 'tabela', email: true,
        nota: `Esperado = média de ${TRI} × ${Math.round(fracMes * 100)}% do mês já percorrido (dias úteis). ${nomeMes(mP)}: o que aconteceu com os leads que entraram no mês (embaixo, a média de ${TRIP}).`,
        colunas: [{ k: 'la', rotulo: `Leads ${nomeMes(mA)}` }, { k: 'esp', rotulo: 'Esperado até hoje' }, { k: 'var', rotulo: 'Variação' }, { k: 'lp', rotulo: `Leads ${nomeMes(mP)}` },
          { k: 'vis', rotulo: `Com visita ${nomeMes(mP)}` }, { k: 'cv', rotulo: 'Lead → visita' }, { k: 'pr', rotulo: 'Propostas' }, { k: 'ng', rotulo: `Negócios ${nomeMes(mP)}` }],
        linhas: [T, ...lin.slice(0, 8)].map(cel), itens: [] });
      // o que piorou / melhorou
      const nomeL = x => x.total ? `Total de leads de ${FIN[fin]}` : `${x.nome} (${FIN[fin]})`;
      for (const x of [T, ...lin]) {
        if (!cedo && x.dv != null && (x.total || x.m3 >= 30)) {
          const txt = `${nomeL(x)}: ${N(x.a, 'leads')} leads até hoje; pela média de ${TRI} eram esperados ${Math.round(x.esp)} (${seta(x.dv)})`;
          if (x.dv <= -QUEDA / 100) ruim.push({ nivel: x.dv <= -2 * QUEDA / 100 ? 'vermelho' : 'amarelo', texto: txt, peso: x.dv });
          else if (x.dv >= QUEDA / 100) bom.push({ nivel: 'verde', texto: txt, peso: -x.dv });
        }
        if (x.convP != null && x.convT && N(x.p, 'leads') >= (x.total ? 30 : 50)) {
          const d = x.convP / x.convT - 1, txt = `${nomeL(x)}: em ${nomeMes(mP)}, ${pcx(N(x.p, 'atend_visita'), N(x.p, 'leads'))} dos leads viraram visita (${N(x.p, 'atend_visita')} de ${N(x.p, 'leads')}); média de ${TRIP}: ${(x.convT * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
          if (d <= -0.2) ruim.push({ nivel: d <= -0.4 ? 'vermelho' : 'amarelo', texto: txt, peso: d });
          else if (d >= 0.2) bom.push({ nivel: 'verde', texto: txt, peso: -d });
        }
        if (x.nT >= (x.total ? 1 : 2)) {
          const d = N(x.p, 'negocios') / x.nT - 1, txt = `${nomeL(x)}: ${N(x.p, 'negocios')} negócio(s) em ${nomeMes(mP)}${N(x.p, 'vgv') ? ` (${R$(N(x.p, 'vgv'))})` : ''}; média de ${TRIP}: ${x.nT.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}`;
          if (d <= -0.3) ruim.push({ nivel: 'amarelo', texto: txt, peso: d });
          else if (d >= 0.3) bom.push({ nivel: 'verde', texto: txt, peso: -d });
        }
      }
      // sugestões (mesmas chaves de antes)
      const totP = N(T.p, 'leads'), tot3P = T.lT, convMedia = T.convP || 0;
      if (tot3P && totP < tot3P * (1 - QUEDA / 100)) sug.push({ chave: `mkt_total|${fin}|${mP}`, gravidade: 2, titulo: `Leads de ${FIN[fin]} em ${nomeMes(mP)}: ${totP} (${pct((totP / tot3P - 1) * 100)} contra a média de ${TRIP})`, detalhe: `Média de ${TRIP}: ${Math.round(tot3P)} por mês.`, dados: { valor: totP, meta: tot3P, pior: 'menor' } });
      for (const x of lin) {
        if (!cedo && x.m3 >= 30 && x.dv != null && x.dv < -QUEDA / 100) sug.push({ chave: `mkt_queda|${fin}|${x.nome}|${mA}`, gravidade: 2, titulo: `Leads de ${FIN[fin]} do ${x.nome} ${pct(x.dv * 100)} contra o esperado pela média de ${TRI}`,
          detalhe: `${N(x.a, 'leads')} até hoje × ${Math.round(x.esp)} esperados (média ${Math.round(x.m3)}/mês).`, dados: { valor: N(x.a, 'leads'), meta: x.esp, pior: 'menor' } });
        if (N(x.p, 'leads') >= 50 && convMedia && x.convP != null && x.convP < convMedia * 0.5) sug.push({ chave: `mkt_conv|${fin}|${x.nome}|${mP}`, gravidade: 2, titulo: `${x.nome} (${FIN[fin]}): ${N(x.p, 'leads')} leads e só ${N(x.p, 'atend_visita')} com visita em ${nomeMes(mP)}`,
          detalhe: `Conversão de ${pcx(N(x.p, 'atend_visita'), N(x.p, 'leads'))} × ${(convMedia * 100).toFixed(1).replace('.', ',')}% na média dos canais. Vale olhar qualidade do lead, tempo de resposta e anúncio.`, dados: { valor: x.convP, meta: convMedia, pior: 'menor' } });
      }
    }
    const ORDN = { vermelho: 0, amarelo: 1, verde: 2 };
    const ordem = (l, max) => l.sort((x, y) => ORDN[x.nivel] - ORDN[y.nivel] || x.peso - y.peso).slice(0, max).map(({ nivel, texto }) => ({ nivel, texto }));
    const itAt = [...ordem(ruim, 8), ...ordem(bom, 6)];   // o resto está nas tabelas (coluna Variação e as cores)
    const propP = soma(C.filter(x => x.mes === mP), 'propostas');
    itAt.push({ nivel: 'info', texto: `Mesma conta da tela Análises → Canais do Intelligence: leads válidos pela data de entrada, visitas dos atendimentos e negócios oficiais pela origem do lead.${propP < 10 ? ` Propostas: o Imoview tem poucas lançadas com data (${propP} em ${nomeMes(mP)}), por isso o funil olha visita e negócio.` : ''}` });
    if (cedo) itAt.push({ nivel: 'info', texto: 'Começo do mês: a comparação do mês atual com o esperado ainda não diz muito; vale o mês anterior.' });
    blocos.push({ titulo: 'Marketing — o que piorou e o que melhorou', tipo: 'atencao', tag_ruim: 'Piorou', tag_bom: 'Melhorou', email: true,
      itens: itAt.some(i => i.nivel !== 'info') ? itAt : [{ nivel: 'verde', texto: 'Nada mudou mais de 20% em relação à média do trimestre.' }, ...itAt] }, ...tabs);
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
      blocos.push({ titulo: `Investimento em portais — ${nomeMes(mP)}`, periodo: true, itens: [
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
        const falta = mesesInv.filter(m => m > mRes[mRes.length - 1] && m <= mP).map(nomeMes);   // 08/12: meses com investimento e ainda sem negócios na planilha
        blocos.push({ titulo: `Retorno dos portais — ${per} (planilha de ROI)`, periodo: true, nota: `Negócios e comissão que a planilha de ROI do BI atribui a cada portal, nos últimos meses em que ela já tem os negócios lançados.${falta.length ? ` ${falta.join(' e ')}: a planilha ainda só tem o investimento — entra aqui quando os negócios forem lançados.` : ''}`, itens: ret.map(x => ({ rotulo: NOME[x.pt] || x.pt,
          valor: `${String(Math.round(x.conv * 10) / 10).replace('.', ',')} negócio${x.conv === 1 ? '' : 's'}`, nota: `comissão ${R$(x.com)} · investido ${R$(x.inv)} · ${x.inv ? (x.com / x.inv).toFixed(1).replace('.', ',') + '× o investido' : ''}`,
          cor: !x.conv && x.inv >= 9000 ? 'vermelho' : x.com >= x.inv ? 'verde' : '' })) });
        for (const x of ret.filter(x => !x.conv && x.inv >= 9000)) sug.push({ chave: `mkt_sem_retorno|${x.pt}|${mRes[mRes.length - 1]}`, gravidade: 2,
          titulo: `${NOME[x.pt] || x.pt}: ${R$(x.inv)} investidos em ${per} e nenhum negócio atribuído`, detalhe: 'Pela planilha de ROI do BI. Manter, renegociar ou cortar?', dados: { valor: x.inv, meta: 0, pior: 'maior' } });
      }
    }
    const MID = (INT.midia || []).filter(x => x.mes === mP && x.gasto > 0);
    if (MID.length) blocos.push({ titulo: `Mídia paga (Meta / Google) — ${nomeMes(mP)}`, periodo: true, itens: MID.map(x => ({ rotulo: x.plataforma, valor: R$(x.gasto),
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
      if (!PR) itens.unshift({ rotulo: 'Leads de locação', valor: String(aA.leads), ant: String(aP.leads), var: varx(aA.leads, lead3), ritmo: `ritmo ${Math.round(aA.leads / fracMes)} · média 3 meses ${Math.round(lead3)}` },
        { rotulo: 'Atendimentos com visita', valor: String(aA.visitas), ant: String(aP.visitas), var: varx(aA.visitas, vis3), ritmo: `ritmo ${Math.round(aA.visitas / fracMes)} · média 3 meses ${Math.round(vis3)}` },
        { rotulo: 'Propostas / fechamentos', valor: `${aA.propostas} / ${n.n}`, ant: `${aP.propostas} / ${nP.n}` });
      if (hoje.getUTCDate() >= 8 && lead3 && aA.leads / fracMes < lead3 * (1 - QUEDA / 100)) sug.push({ chave: `loc_leads|${mA}`, gravidade: 2, titulo: `Leads de locação ${pct((aA.leads / fracMes / lead3 - 1) * 100)} contra a média de 3 meses`, detalhe: `${aA.leads} até hoje (ritmo ${Math.round(aA.leads / fracMes)}) × média ${Math.round(lead3)}/mês.`, dados: { valor: aA.leads / fracMes, meta: lead3, pior: 'menor' } });
      if (hoje.getUTCDate() >= 8 && vis3 && aA.visitas / fracMes < vis3 * (1 - QUEDA / 100)) sug.push({ chave: `loc_visitas|${mA}`, gravidade: 2, titulo: `Visitas de locação ${pct((aA.visitas / fracMes / vis3 - 1) * 100)} contra a média de 3 meses`, detalhe: `${aA.visitas} até hoje × média ${Math.round(vis3)}/mês.`, dados: { valor: aA.visitas / fracMes, meta: vis3, pior: 'menor' } });
    }
    const saiL = INT ? (INT.captadores_saidos || []).filter(x => x.locacao > 0) : [];
    if (saiL.length) { const n = saiL.reduce((s, x) => s + x.locacao, 0); sug.push({ chave: 'loc_captador_saiu', gravidade: 3, titulo: `${n} imóveis de locação ainda com captador que saiu da empresa`,
      detalhe: saiL.map(x => `${x.nome}: ${x.locacao}`).join(' · ') + '. Trocar o captador no Imoview.', dados: { valor: n, meta: 0, pior: 'maior' } }); }
    const pr = producao('Equipe Locação', 'locacao', 'locacao'); if (pr.atencao) blocos.push(pr.atencao);
    blocos.push({ titulo: 'Locação — resultado do mês', itens });
    blocos.push(...pr.blocos); sug.push(...pr.sug);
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
      { rotulo: 'Custo de manutenção', valor: R$(custoA), ant: R$(custo(mP)), var: varx(custoA, custo3, { maiorPior: true }), ritmo: `ritmo ${R$(custoA / fracMes)} · média 3 meses ${R$(custo3)}`, cor: !cedo && custo3 && custoA / fracMes > custo3 * (1 + QUEDA / 100) ? 'vermelho' : '' },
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
