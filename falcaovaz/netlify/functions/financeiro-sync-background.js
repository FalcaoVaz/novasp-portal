// ÁREA DO FINANCEIRO (28/11/2026) — cópia financeira do Imoview + conferência. Função de FUNDO (até 15 min).
// Disparada por financeiro-sync.js (agendada 4x/dia e botão "Atualizar agora" do portal). Só aceita o cabeçalho x-sync.
// Cada execução:
//   1) contratos ATIVOS (RetornarContratos situacao=1) → fin_contratos (sem CPF; só se o locatário/locador é PJ)
//   2) movimentos da JANELA (mês anterior até +3 meses) → fin_movimentos; o que sumiu da janela (regerado/excluído no Imoview) é apagado
//   3) histórico: recua 3 meses por execução até 12 meses; depois, só o que mudou (dataHoraInicialUltimaAlteracao)
//   4) conferência → fin_alertas (reescrita inteira; as marcações do financeiro ficam em fin_tratativas, pela chave)
// Variáveis: IMOVIEW_CHAVE, IMOVIEW_INTEG_EMAIL, IMOVIEW_INTEG_SENHA, SUPABASE_URL, SUPABASE_KEY.
// O usuário de integração tem UMA sessão: se outra rotina (imoview-sync, inadimplencia) logar no meio, refaz o login (até 3x).
const crypto = require('crypto');
const API = 'https://api.imoview.com.br/';
const P = n => String(n).padStart(2, '0');
const brDia = d => `${P(d.getUTCDate())}/${P(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const brHora = d => { const x = new Date(d.getTime() - 3 * 3600e3); return `${brDia(x)} ${P(x.getUTCHours())}:${P(x.getUTCMinutes())}`; };
const iso = s => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const num = v => typeof v === 'number' ? v : (v == null || v === '' ? null : Number(String(v).replace(/\./g, '').replace(',', '.')));
const dig = s => String(s || '').replace(/\D/g, '').length;
const R$ = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesDe = s => String(s || '').slice(0, 7);
const addMes = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
const fimMes = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0));

const PL_ALUGUEL = 117, PL_DESCONTO = 155, PL_IRRF = [149, 130];

let _sess = null;
async function sessao(imv, forcar) {
  if (_sess && !forcar) return _sess;
  const r = await fetch(API + 'Usuario/Integracao_ValidarAcesso', { method: 'POST', headers: { chave: imv, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.IMOVIEW_INTEG_EMAIL, senha: process.env.IMOVIEW_INTEG_SENHA }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.codigoacesso) throw new Error('login de integração: ' + (j.mensagem || r.status));
  _sess = { codigousuario: String(j.codigousuario), codigoacesso: String(j.codigoacesso) };
  return _sess;
}
async function imv(chave, rota) {
  for (let t = 0; t < 4; t++) {
    const s = await sessao(chave, t > 0);
    const r = await fetch(API + rota, { headers: { chave, Accept: 'application/json', ...s } });
    if (r.status === 401) { await new Promise(ok => setTimeout(ok, 1500 * (t + 1))); continue; }
    if (!r.ok) throw new Error(`Imoview ${r.status} em ${rota.split('?')[0]}`);
    return r.json();
  }
  throw new Error('sessão do Imoview recusada 4x (outra rotina usando o usuário de integração?)');
}
async function paginas(chave, base, porPag, limite) {
  const out = [];
  for (let p = 1; p < 2000; p++) {
    if (limite && Date.now() > limite) throw new Error('tempo esgotado em ' + base.split('?')[0]);
    const l = ((await imv(chave, `${base}&numeroPagina=${p}&numeroRegistros=${porPag}`)) || {}).lista || [];
    out.push(...l);
    if (l.length < porPag) return out;
  }
  return out;
}

const linha = x => ({ plano: x.codigoplanoconta, nome: x.nomeplanoconta || '', descricao: String(x.descricao || '').slice(0, 160), valor: num(x.valor) });
const movimento = (m, agora) => ({
  codigo: m.codigo, contrato: m.codigocontratoaluguel || 0, tipo_cliente: m.tipocliente || '', vencimento: iso(m.datavencimento), pagamento: iso(m.datapagamento),
  saldo: num(m.saldo) || 0, historico: String(m.historico || '').slice(0, 200), tem_boleto: !!m.temboletoativo,
  detalhes: (m.detalhes || []).map(linha),
  repasses: (m.repasses || []).map(r => ({ cliente: r.codigocliente, nome: r.nomecliente || '', vencimento: iso(r.datavencimento), pagamento: iso(r.datapagamento),
    saldo: num(r.saldo), bloqueado: !!r.bloqueado, detalhes: (r.detalhes || []).map(linha) })),
  quitacoes: (m.formasquitacao || []).map(q => ({ forma: q.forma || '', situacao: q.situacao || '', data: iso(q.data), valor: num(q.valor) })),
  atualizado_em: agora });
const contrato = (c, agora) => { const im = (c.imoveis || [])[0] || {}, si = c.seguroincendio || {}, gl = c.garantialocaticia || {};
  return { codigo: c.codigo, codigo_auxiliar: (c.codigoauxiliar || '').trim(), situacao: c.situacao || '', status: c.status || '', endereco: im.endereco || '',
    locatario_codigo: c.locatariocodigo || null, locatario_nome: c.locatarionome || '', locatario_pj: dig(c.locatariocpf) === 14,
    valor_aluguel: num(c.valoraluguel), taxa_adm: num(c.taxaadministracao), tipo_taxa_adm: c.tipotaxaadministracao || '',
    taxa_intermediacao: num(c.taxaintermediacao), tipo_taxa_intermediacao: c.tipotaxaintermediacao || '',
    data_inicio: iso(c.datainicio), data_fim: iso(c.datafim), data_proximo_reajuste: iso(c.dataproximoreajuste), data_proximo_aluguel: iso(c.dataproximoaluguel), guess_prox_reajuste: null,
    indice_reajuste: c.indicereajuste || '', dia_vencimento: c.diavencimentoaluguel || null, garantia: c.garantia || '', garantido: c.garantido || '', destinacao: c.destinacao || '',
    locadores: (c.imoveis || []).flatMap(i => (i.locadores || []).map(l => ({ codigo: l.codigo, nome: l.nome || '', percentual: num(l.percentual) || 0, forma_repasse: l.formarepasse || '', pj: dig(l.cpfcnpj) === 14 }))),
    seguro_incendio: { seguradora: si.seguradora || '', inicio: iso(si.datainicio), fim: iso(si.datafim), valor: num(si.valor) },
    garantia_locaticia: { forma: gl.forma || '', tipo: gl.tipo || '', seguradora: gl.seguradora || '', inicio: iso(gl.datainicio), fim: iso(gl.datafim), valor: num(gl.valor) },
    atualizado_em: agora }; };

// ── conferência ────────────────────────────────────────────────
const COMO = {
  aluguel_dif: 'Conferir o valor do contrato (Ações → Alterar valor). Se o contrato está certo, o mês foi gerado com outro valor: relançar o mês ou acertar no movimento antes da remessa.',
  sem_aluguel: 'O boleto do mês não tem a linha de aluguel. Conferir no Acerto de contas se o aluguel saiu em outro movimento ou se foi apagado.',
  linha_zero: 'Linha com R$ 0,00 (normalmente conta extra gravada com ponto de milhar). Excluir a conta extra e lançar de novo com o valor sem ponto (ex.: 1221,63).',
  duplicada: 'A mesma cobrança aparece duas vezes no boleto. Conferir as contas extras do contrato e excluir a repetida antes da remessa.',
  dois_alugueis: 'Duas cobranças de aluguel no mesmo mês. Conferir no Acerto de contas e excluir a que sobra.',
  bonif_fim: 'É a última parcela da bonificação: a partir do mês seguinte o Imoview cobra o aluguel cheio. Se o desconto continua, lançar nova conta extra "Bonificação".',
  sem_cobranca: 'Contrato ativo sem cobrança gerada para os próximos 45 dias. Conferir datas do contrato (Ações → Alterar datas) ou se ele deveria estar rescindido.',
  aluguel_muda: 'O aluguel muda de um mês para o outro sem ser mês de reajuste. Conferir se é escalonado/proporcional ou erro de lançamento.',
  repasse_imob: 'O repasse deste(s) proprietário(s) fica "Na imobiliária" (não sai TED). Cadastrar a conta bancária do proprietário e mudar a forma de repasse para Transferência bancária.',
  percentual: 'A soma da participação dos proprietários não dá 100%. Corrigir em Ações → Alterar relacionamentos.',
  taxa_zero: 'Taxa de administração 0%. Conferir se é contrato sem administração (ex.: só intermediação) ou cadastro errado.',
  reajuste_vencido: 'A data do próximo reajuste já passou e o reajuste não foi aplicado. Aplicar o reajuste e ajustar a data (Ações → Alterar datas).',
  reajuste_guess: 'A data do próximo reajuste está a 2 meses ou mais da data-base do Guess. Conferir o aniversário do contrato e acertar em Ações → Alterar datas.',
  irrf: 'Locatário pessoa jurídica pagando a proprietário pessoa física sem retenção de IRRF no boleto. Conferir se a retenção deve ser ligada (Ações → Alterar valor → Reter IRRF).',
  sem_guess: 'Contrato sem o número do Guess (código auxiliar). Preencher para cruzar com o histórico e o acervo.',
  aux_dup: 'Mais de um contrato ativo com o mesmo número do Guess. Conferir qual é o certo e rescindir/cancelar o outro.',
  fianca_venc: 'Seguro fiança vencido ou vencendo. Renovar com a seguradora e atualizar as datas da garantia no contrato.',
  incendio_venc: 'Seguro incêndio vencido ou vencendo. Renovar e atualizar no contrato.',
};
function conferir(ctrs, movs, hoje) {
  const A = [], add = (c, grupo, tipo, grav, comp, titulo, detalhe, valor, mov) =>
    A.push({ chave: [tipo, c.codigo, comp || ''].join('|') + (mov && tipo === 'duplicada' ? '|' + mov.k : ''), contrato: c.codigo, grupo, tipo, gravidade: grav, competencia: comp || '',
      titulo, detalhe: detalhe || '', como_corrigir: COMO[tipo] || '', valor: valor == null ? null : Math.round(valor * 100) / 100, movimento: mov ? mov.codigo : null });
  const hojeS = hoje.toISOString().slice(0, 10), lim45 = new Date(hoje.getTime() + 45 * 864e5).toISOString().slice(0, 10), lim30 = new Date(hoje.getTime() + 30 * 864e5).toISOString().slice(0, 10);
  const porC = new Map();
  for (const m of movs) if (/^locat/i.test(m.tipo_cliente) && m.contrato) { if (!porC.has(m.contrato)) porC.set(m.contrato, []); porC.get(m.contrato).push(m); }
  const soma = (m, f) => m.detalhes.filter(f).reduce((s, x) => s + (x.valor || 0), 0);
  const aluguel = m => soma(m, x => x.plano === PL_ALUGUEL);
  const auxCount = {}; ctrs.forEach(c => { if (c.codigo_auxiliar) auxCount[c.codigo_auxiliar] = (auxCount[c.codigo_auxiliar] || 0) + 1; });
  for (const c of ctrs) {
    const ms = (porC.get(c.codigo) || []).filter(m => m.vencimento).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const prox = ms.filter(m => m.vencimento >= hojeS && m.vencimento <= lim45 && !m.pagamento);
    const porMes = {}; ms.forEach(m => { const k = mesDe(m.vencimento); (porMes[k] = porMes[k] || []).push(m); });
    // boleto
    if (!prox.length && !ms.some(m => m.vencimento > lim45)) add(c, 'boleto', 'sem_cobranca', 3, '', 'Contrato ativo sem cobrança nos próximos 45 dias');
    for (const m of prox) {
      const comp = mesDe(m.vencimento), al = aluguel(m), mesM = porMes[comp] || [];
      const inicio = c.data_inicio && (new Date(m.vencimento) - new Date(c.data_inicio)) < 45 * 864e5;
      if (!al && !mesM.some(o => aluguel(o))) add(c, 'boleto', 'sem_aluguel', 2, comp, 'Boleto sem a linha de aluguel', `Vencimento ${m.vencimento.split('-').reverse().join('/')} · total ${R$(m.saldo)}`, m.saldo, m);
      if (al && c.valor_aluguel && Math.abs(al - c.valor_aluguel) > 0.02 && !inicio)
        add(c, 'boleto', 'aluguel_dif', 2, comp, 'Aluguel do boleto diferente do valor do contrato', `Boleto ${R$(al)} × contrato ${R$(c.valor_aluguel)} (diferença ${R$(al - c.valor_aluguel)})`, al - c.valor_aluguel, m);
      for (const x of m.detalhes) if (x.valor != null && Math.abs(x.valor) < 0.005) add(c, 'boleto', 'linha_zero', 3, comp, `Linha com R$ 0,00: ${x.nome}`, x.descricao, 0, m);
      const vist = {};
      for (const x of m.detalhes) { if (x.plano === PL_ALUGUEL) continue; const k = x.plano + '|' + x.valor; vist[k] = (vist[k] || 0) + 1;
        if (vist[k] === 2) add(c, 'boleto', 'duplicada', 2, comp, `Cobrança repetida no boleto: ${x.nome} ${R$(x.valor)}`, x.descricao, x.valor, { codigo: m.codigo, k: x.plano + '-' + x.valor }); }
      if (mesM.filter(o => aluguel(o) > 0).length > 1 && mesM[0] === m) add(c, 'boleto', 'dois_alugueis', 2, comp, 'Duas cobranças de aluguel no mesmo mês', mesM.map(o => `${o.vencimento.split('-').reverse().join('/')} ${R$(aluguel(o))}`).join(' · '), null, m);
      const bon = o => o.detalhes.some(x => x.plano === PL_DESCONTO && /bonif/i.test(x.descricao));
      const seg = porMes[mesDe(addMes(new Date(m.vencimento + 'T12:00:00Z'), 1).toISOString())];
      if (bon(m) && seg && !seg.some(bon)) add(c, 'boleto', 'bonif_fim', 1, comp, 'Última parcela da bonificação', `A partir de ${mesDe(addMes(new Date(m.vencimento + 'T12:00:00Z'), 1).toISOString()).split('-').reverse().join('/')} o aluguel volta a ser cobrado cheio`, null, m);
      // (28/11) 'aluguel muda de um mês para o outro' saiu: quando o novo valor = contrato é reajuste aplicado; quando ≠ contrato, aluguel_dif já aponta
    }
    // repasse
    const imob = c.locadores.filter(l => l.percentual > 0 && /imobili/i.test(l.forma_repasse));
    if (imob.length) add(c, 'repasse', 'repasse_imob', 2, '', imob.length === c.locadores.filter(l => l.percentual > 0).length ? 'Repasse fica na imobiliária (nenhum proprietário recebe por TED)' : 'Parte dos proprietários com repasse "Na imobiliária"', imob.map(l => `${l.nome} (${l.percentual}%)`).join(' · '));
    const sp = c.locadores.reduce((s, l) => s + (l.percentual || 0), 0);
    if (c.locadores.length && Math.abs(sp - 100) > 0.01) add(c, 'repasse', 'percentual', 3, '', `Participação dos proprietários soma ${sp.toLocaleString('pt-BR')}%`, c.locadores.map(l => `${l.nome} ${l.percentual}%`).join(' · '));
    if (c.taxa_adm === 0 && /%/.test(c.tipo_taxa_adm)) add(c, 'repasse', 'taxa_zero', 1, '', 'Taxa de administração 0%');
    // cadastro
    if (c.data_proximo_reajuste && c.data_proximo_reajuste < hojeS) add(c, 'cadastro', 'reajuste_vencido', 3, '', 'Data do próximo reajuste já passou', `Reajuste previsto para ${c.data_proximo_reajuste.split('-').reverse().join('/')} (${c.indice_reajuste})`);
    if (c.data_proximo_reajuste && c.guess_prox_reajuste) {
      const im = new Date(c.data_proximo_reajuste), g = new Date(c.guess_prox_reajuste);
      let dm = (((im.getUTCMonth() - g.getUTCMonth()) % 12) + 12) % 12; if (dm > 6) dm -= 12;   // compara o MÊS de aniversário (o ano pode já ter rodado num dos sistemas)
      if (Math.abs(dm) >= 2) add(c, 'cadastro', 'reajuste_guess', 2, '', `Mês do reajuste ${Math.abs(dm)} meses ${dm > 0 ? 'depois' : 'antes'} do Guess`, `Imoview ${c.data_proximo_reajuste.split('-').reverse().join('/')} × Guess ${c.guess_prox_reajuste.split('-').reverse().join('/')}`);
    }
    if (c.locatario_pj && c.locadores.some(l => !l.pj && l.percentual > 0) && prox.length && !prox.some(m => m.detalhes.some(x => PL_IRRF.includes(x.plano)) || m.repasses.some(r => r.detalhes.some(x => PL_IRRF.includes(x.plano)))))
      add(c, 'cadastro', 'irrf', 2, '', 'Locatário PJ e proprietário pessoa física sem retenção de IRRF');
    if (!c.codigo_auxiliar) add(c, 'cadastro', 'sem_guess', 1, '', 'Contrato sem o número do Guess');
    else if (auxCount[c.codigo_auxiliar] > 1) add(c, 'cadastro', 'aux_dup', 3, '', `Número do Guess ${c.codigo_auxiliar} em mais de um contrato ativo`);
    // garantia
    const gf = c.garantia_locaticia || {}, si = c.seguro_incendio || {};
    if (/seguro/i.test(c.garantia) && gf.fim && gf.fim < lim30) add(c, 'garantia', 'fianca_venc', gf.fim < hojeS ? 3 : 2, '', gf.fim < hojeS ? 'Seguro fiança vencido' : 'Seguro fiança vence em até 30 dias', `Fim da vigência: ${gf.fim.split('-').reverse().join('/')}${gf.seguradora ? ' · ' + gf.seguradora : ''}`);
    if (si.fim && si.fim < lim30) add(c, 'garantia', 'incendio_venc', si.fim < hojeS ? 1 : 2, '', si.fim < hojeS ? 'Seguro incêndio vencido' : 'Seguro incêndio vence em até 30 dias', `Fim da vigência: ${si.fim.split('-').reverse().join('/')}${si.seguradora ? ' · ' + si.seguradora : ''}`);
  }
  return A;
}

exports.handler = async (event) => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, chave = process.env.IMOVIEW_CHAVE;
  const tok = key ? crypto.createHash('sha256').update(key + '|financeiro-sync').digest('hex') : '';
  if (!event || ((event.headers || {})['x-sync'] || '') !== tok) { console.error('[financeiro-sync] chamada sem autorização'); return { statusCode: 401 }; }
  if (!key || !chave || !process.env.IMOVIEW_INTEG_EMAIL || !process.env.IMOVIEW_INTEG_SENHA) { console.error('[financeiro-sync] configuracao'); return { statusCode: 503 }; }
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (path, opt) => fetch(`${sb}/rest/v1/${path}`, { ...opt, headers: { ...H, ...((opt || {}).headers || {}) } });
  const upsert = async (tab, todas, conflito) => {
    // PostgREST exige as mesmas chaves em todas as linhas do lote e não aceita a mesma chave 2x no mesmo lote
    const mapa = new Map(); todas.forEach(r => mapa.set(r[conflito], r));
    const cols = [...new Set([...mapa.values()].flatMap(Object.keys))];
    const rows = [...mapa.values()].map(r => { const o = {}; cols.forEach(k => { o[k] = k in r ? r[k] : null; }); return o; });
    for (let i = 0; i < rows.length; i += 500) {
      const w = await rest(`${tab}?on_conflict=${conflito}`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 500)) });
      if (!w.ok) throw new Error(`gravar ${tab} ${w.status} ${(await w.text()).slice(0, 150)}`);
    }
  };
  const sync = d => rest('fin_sync?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(d) });
  const t0 = Date.now(), limite = t0 + 13.5 * 60e3, agora = new Date().toISOString(), res = {};
  const est = ((await rest('fin_sync?select=*&id=eq.1').then(r => r.json()))[0]) || {};
  if (est.situacao === 'atualizando' && est.inicio && t0 - new Date(est.inicio) < 15 * 60e3) { console.log('[financeiro-sync] já rodando'); return { statusCode: 200 }; }
  await sync({ inicio: agora, situacao: 'atualizando' });
  try {
    const hoje = new Date(Date.now() - 3 * 3600e3); hoje.setUTCHours(0, 0, 0, 0);
    // 1) contratos ativos
    const ctrs = (await paginas(chave, 'ContratoAluguel/RetornarContratos?ordenacao=1&situacao=1', 50, limite)).map(c => contrato(c, agora));
    const guess = {};
    for (let i = 0; ; i += 1000) {
      const r = await rest('guess_contratos?select=contrato,prox_reajuste&prox_reajuste=not.is.null&order=contrato', { headers: { Range: `${i}-${i + 999}` } }).then(x => x.json());
      if (!Array.isArray(r)) break; r.forEach(g => { guess[g.contrato] = g.prox_reajuste; }); if (r.length < 1000) break;
    }
    for (const c of ctrs) {   // data-base do Guess rolada para o próximo aniversário a partir deste mês
      let g = guess[+String(c.codigo_auxiliar).replace(/\D/g, '')]; if (!g) continue;
      let d = new Date(g + 'T12:00:00Z'); const ini = addMes(hoje, 0);
      while (d < ini) d = new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate(), 12));
      c.guess_prox_reajuste = d.toISOString().slice(0, 10);
    }
    await upsert('fin_contratos', ctrs, 'codigo');
    await rest(`fin_contratos?atualizado_em=lt.${encodeURIComponent(agora)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    res.contratos = ctrs.length;
    // 2) janela: busca de 2 meses antes até 4 à frente; apaga o que sumiu entre 1 antes e 3 à frente (o filtro de data do Imoview não é exatamente o vencimento)
    const jIni = addMes(hoje, -2), jFim = fimMes(hoje, 4), aIni = addMes(hoje, -1).toISOString().slice(0, 10), aFim = fimMes(hoje, 3).toISOString().slice(0, 10);
    const janela = (await paginas(chave, `Movimento/RetornarMovimentos?situacao=1&dataVencimentoInicial=${brDia(jIni)}&dataVencimentoFinal=${brDia(jFim)}`, 50, limite)).map(m => movimento(m, agora));
    await upsert('fin_movimentos', janela, 'codigo');
    await rest(`fin_movimentos?vencimento=gte.${aIni}&vencimento=lte.${aFim}&atualizado_em=lt.${encodeURIComponent(agora)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    res.janela = janela.length;
    // 3) histórico (recua 3 meses por vez até 12 meses) e, depois, só o que mudou
    const alvo = addMes(hoje, -12), desde = est.historico_desde ? new Date(est.historico_desde + 'T00:00:00Z') : jIni;
    if (desde > alvo && Date.now() < limite - 4 * 60e3) {
      const ini = addMes(desde, -3) < alvo ? alvo : addMes(desde, -3);
      const h = (await paginas(chave, `Movimento/RetornarMovimentos?situacao=1&dataVencimentoInicial=${brDia(ini)}&dataVencimentoFinal=${brDia(new Date(desde.getTime() - 864e5))}`, 50, limite)).map(m => movimento(m, agora));
      await upsert('fin_movimentos', h, 'codigo'); res.historico = `${h.length} (desde ${ini.toISOString().slice(0, 10)})`;
      await sync({ historico_desde: ini.toISOString().slice(0, 10) });
    } else if (est.ultimo_incremental && Date.now() < limite - 3 * 60e3) {
      const mud = (await paginas(chave, `Movimento/RetornarMovimentos?situacao=1&dataVencimentoInicial=${brDia(alvo)}&dataVencimentoFinal=${brDia(jIni)}&dataHoraInicialUltimaAlteracao=${encodeURIComponent(brHora(new Date(new Date(est.ultimo_incremental).getTime() - 30 * 60e3)))}`, 50, limite)).map(m => movimento(m, agora));
      await upsert('fin_movimentos', mud, 'codigo'); res.alterados_historico = mud.length;
    }
    if (!(desde > alvo)) await sync({ ultimo_incremental: agora });
    // 4) conferência
    const alertas = conferir(ctrs, janela, hoje).map(a => ({ ...a, atualizado_em: agora }));
    const vistos = new Set(); const unicos = alertas.filter(a => !vistos.has(a.chave) && vistos.add(a.chave));
    await upsert('fin_alertas', unicos, 'chave');
    await rest(`fin_alertas?atualizado_em=lt.${encodeURIComponent(agora)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    // "corrigido" que não aparece mais → sai das tratativas; "corrigido" que continua aparecendo fica (a tela mostra "ainda aparece")
    const corr = await rest('fin_tratativas?select=chave&situacao=eq.corrigido').then(r => r.json());
    const sumiram = (corr || []).map(x => x.chave).filter(k => !vistos.has(k));
    for (let i = 0; i < sumiram.length; i += 100) await rest(`fin_tratativas?chave=in.(${sumiram.slice(i, i + 100).map(k => '"' + k.replace(/"/g, '') + '"').join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    res.alertas = unicos.length; res.segundos = Math.round((Date.now() - t0) / 1000);
    await sync({ fim: new Date().toISOString(), situacao: 'ok', resumo: res });
    console.log('[financeiro-sync]', JSON.stringify(res));
    return { statusCode: 200 };
  } catch (e) {
    console.error('[financeiro-sync]', e.message, JSON.stringify(res));
    await sync({ fim: new Date().toISOString(), situacao: 'erro: ' + String(e.message).slice(0, 150), resumo: res });
    return { statusCode: 500 };
  }
};
exports._t = { conferir, contrato, movimento };
