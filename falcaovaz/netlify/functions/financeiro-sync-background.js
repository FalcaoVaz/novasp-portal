// ÁREA DO FINANCEIRO (28/11/2026) — cópia financeira do Imoview + conferência. Função de FUNDO (até 15 min).
// Disparada por financeiro-sync.js (agendada 4x/dia e botão "Atualizar agora" do portal). Só aceita o cabeçalho x-sync.
// Cada execução:
//   1) contratos ATIVOS (RetornarContratos situacao=1) → fin_contratos (CPF/CNPJ de locatário e locadores desde 03/12/2026: nota fiscal dos locadores)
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
const digitos = s => String(s || '').replace(/\D/g, '');   // CPF/CNPJ só p/ a nota fiscal dos locadores (03/12/2026)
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
    locatario_codigo: c.locatariocodigo || null, locatario_nome: c.locatarionome || '', locatario_pj: dig(c.locatariocpf) === 14, locatario_doc: digitos(c.locatariocpf), imovel: Object.fromEntries(Object.entries(im).filter(([, v]) => v == null || typeof v !== 'object')),   // doc: nota fiscal dos locadores (03/12/2026)
    valor_aluguel: num(c.valoraluguel), taxa_adm: num(c.taxaadministracao), tipo_taxa_adm: c.tipotaxaadministracao || '',
    taxa_intermediacao: num(c.taxaintermediacao), tipo_taxa_intermediacao: c.tipotaxaintermediacao || '',
    data_inicio: iso(c.datainicio), data_fim: iso(c.datafim), data_proximo_reajuste: iso(c.dataproximoreajuste), data_proximo_aluguel: iso(c.dataproximoaluguel), guess_prox_reajuste: null,
    indice_reajuste: c.indicereajuste || '', dia_vencimento: c.diavencimentoaluguel || null, garantia: c.garantia || '', garantido: c.garantido || '', destinacao: c.destinacao || '',
    locadores: (c.imoveis || []).flatMap(i => (i.locadores || []).map(l => ({ codigo: l.codigo, nome: l.nome || '', percentual: num(l.percentual) || 0, forma_repasse: l.formarepasse || '', pj: dig(l.cpfcnpj) === 14, doc: digitos(l.cpfcnpj) }))),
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
  // Guess × Imoview (fase 4, 30/11/2026) — base do Guess carregada no portal (guess_fin_*), posição do último backup
  guess_pago_aberto: 'O Guess registra o pagamento destes meses, mas no Imoview eles estão em aberto: o locatário pode ser cobrado de novo. Dar baixa no Imoview (Acerto de contas → Quitar) com a data do pagamento do Guess. Se o valor do mês no Imoview for diferente do Guess, lançar antes a linha "Ajuste conforme Guess".',
  guess_repasse_aberto: 'O proprietário já recebeu pelo Guess, mas o repasse continua em aberto no Imoview: risco de pagar duas vezes (o repasse agora sai por TED). Baixar o repasse no Imoview com a data do Guess, sem gerar TED.',
  guess_so_imoview: 'O Imoview cobra estes meses e o Guess não tem cobrança no mesmo mês. Conferir se o mês é devido (ex.: contrato novo, acordo) ou se deve ser cancelado no Imoview.',
  guess_aluguel: 'O aluguel do próximo boleto no Imoview é diferente do Guess. Conferir o valor do contrato (Ações → Alterar valor, alterando os movimentos) e o mês do reajuste.',
  guess_reajuste_mes: 'O Imoview já cobra o aluguel reajustado e o Guess (posição do último backup) ainda não. Normal no mês do reajuste (aluguel vencido: reajuste no boleto seguinte ao aniversário). Conferir só o índice e o valor.',
  guess_bonif: 'A bonificação (desconto) do mês é diferente no Imoview e no Guess. Conferir a conta extra "Bonificação" (desconto, plano 155): valor, parcelas e início.',
  guess_dia: 'O dia de vencimento do aluguel é diferente no Imoview e no Guess. Conferir qual está certo (Ações → Alterar datas).',
  guess_taxa: 'A taxa de administração é diferente no Imoview e no Guess. Conferir o contrato de administração e acertar em Ações → Alterar valor.',
  guess_props: 'A participação dos proprietários é diferente no Imoview e no Guess (afeta o repasse e o IR de cada um). Conferir e acertar em Ações → Alterar relacionamentos.',
  guess_situacao: 'O contrato está ativo no Imoview, mas no cadastro do Guess a situação não é "A". Conferir se o contrato ainda está vigente.',
  guess_sem_imoview: 'O contrato está ativo no Guess, com pagamento recente e boletos futuros, mas não há contrato ativo no Imoview com este número do Guess. Sem isso não sai boleto nem repasse: conferir se foi rescindido (rescindir no Guess) ou se falta criar/ativar no Imoview.',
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
    if (c.taxa_adm === 0 && /%/.test(c.tipo_taxa_adm)) {
      // 30/11: média (Rodrigo desconfia de erro), exceto contrato só da família, que não paga taxa (Rodrigo 30/11) → 0 = confere
      const donos = c.locadores.filter(l => l.percentual > 0), soFamilia = donos.length && donos.every(l => FAMILIA_SEM_TAXA.has(+l.codigo));
      add(c, 'repasse', 'taxa_zero', soFamilia ? 0 : 2, '', 'Taxa de administração 0%', soFamilia ? 'Família: não paga taxa de administração.' : '');
    }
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

// ── conferência Guess × Imoview (fase 4) ───────────────────────
// gc = guess_fin_contratos; gb = guess_fin_boletos (dez/25 em diante); movs = movimentos de locatário do Imoview; corte = posição do Guess (AAAA-MM-DD)
// locadores da família (códigos do Imoview) que não pagam taxa de administração — Rodrigo, 30/11/2026
const FAMILIA_SEM_TAXA = new Set([455652, 461386, 451422, 450664, 469501]);
const auxN = c => +String(c.codigo_auxiliar || '').replace(/\D/g, '') || 0;
const mmaa = k => k.slice(5, 7) + '/' + k.slice(0, 4);
const brD = s => s ? s.split('-').reverse().join('/') : '';
function conferirGuess(ctrs, movs, gc, gb, corte, hoje) {
  const A = [], add = (c, g, tipo, grav, titulo, detalhe, valor, comp) =>
    A.push({ chave: [tipo, c ? c.codigo : 0, c ? '' : g].join('|'), contrato: c ? c.codigo : 0, guess: g, grupo: 'guess', tipo, gravidade: grav, competencia: comp || '',
      titulo, detalhe: detalhe || '', como_corrigir: COMO[tipo] || '', valor: valor == null ? null : Math.round(valor * 100) / 100, movimento: null });
  const hojeS = hoje.toISOString().slice(0, 10), G = new Map(gc.map(k => [k.contrato, k]));
  const GB = new Map(); for (const b of gb) { if (!b.contrato) continue; if (!GB.has(b.contrato)) GB.set(b.contrato, new Map()); const m = GB.get(b.contrato); if (!m.has(b.competencia)) m.set(b.competencia, []); m.get(b.competencia).push(b); }
  const IM = new Map(); for (const m of movs) { if (!m.contrato || !m.vencimento) continue; if (!IM.has(m.contrato)) IM.set(m.contrato, new Map()); const x = IM.get(m.contrato), k = mesDe(m.vencimento); if (!x.has(k)) x.set(k, []); x.get(k).push(m); }
  const pago = m => !!m.pagamento || (m.quitacoes || []).some(q => q.data);
  const soma = (m, f) => (m.detalhes || []).filter(f).reduce((s, x) => s + (x.valor || 0), 0);
  const alug = m => soma(m, x => x.plano === PL_ALUGUEL);
  const bonif = m => Math.abs(soma(m, x => x.plano === PL_DESCONTO && /bonif/i.test(x.descricao || x.nome || '')));
  const lista = L => L.slice(0, 6).join(' · ') + (L.length > 6 ? ` e mais ${L.length - 6}` : '');
  const ativosAux = new Set();
  for (const c of ctrs) {
    const g = auxN(c); if (!g) continue; ativosAux.add(g);
    const k = G.get(g); if (!k) continue;
    const gm = GB.get(g) || new Map(), im = IM.get(c.codigo) || new Map();
    // meses até a posição do Guess
    const pagoAb = [], repAb = [], soIm = []; let vPago = 0, vRep = 0;
    const comps = new Set([...gm.keys(), ...im.keys()]);
    for (const comp of [...comps].sort()) {
      if (comp > corte.slice(0, 7)) continue;
      const bs = gm.get(comp) || [], ms = (im.get(comp) || []).filter(m => m.vencimento <= corte);
      const gp = bs.filter(b => b.status === 'P' && b.pagamento && b.pagamento <= corte);
      if (gp.length && ms.length && ms.every(m => !pago(m))) { pagoAb.push(`${mmaa(comp)} (pago ${brD(gp[0].pagamento)})`); vPago += gp.reduce((s, b) => s + (+b.total_pago || 0), 0); }
      const gr = bs.flatMap(b => b.repasses || []).filter(r => r.pago_em && r.pago_em <= corte);
      const ir = ms.filter(pago).flatMap(m => m.repasses || []).filter(r => (r.saldo || 0) < 0);
      if (gr.length && ir.length && !ir.some(r => r.pagamento)) { repAb.push(`${mmaa(comp)} (pago ${brD(gr[0].pago_em)})`); vRep += gr.reduce((s, r) => s + (+r.valor || 0), 0); }
      if (!bs.length && gm.size && comp >= '2026-01' && ms.some(m => !pago(m) && alug(m) > 0)) soIm.push(mmaa(comp));
    }
    if (pagoAb.length) add(c, g, 'guess_pago_aberto', 3, `${pagoAb.length} ${pagoAb.length > 1 ? 'meses pagos' : 'mês pago'} no Guess e em aberto no Imoview`, lista(pagoAb), vPago);
    if (repAb.length) add(c, g, 'guess_repasse_aberto', 3, `Repasse já pago pelo Guess e em aberto no Imoview (${repAb.length} ${repAb.length > 1 ? 'meses' : 'mês'})`, lista(repAb), vRep);
    if (soIm.length) add(c, g, 'guess_so_imoview', 2, `${soIm.length} ${soIm.length > 1 ? 'meses cobrados' : 'mês cobrado'} no Imoview sem cobrança no Guess`, lista(soIm));
    // próximo boleto do Imoview × mesmo mês no Guess
    const prox = [...im.values()].flat().filter(m => m.vencimento >= hojeS && !pago(m) && alug(m) > 0).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
    if (prox) {
      const comp = mesDe(prox.vencimento), bs = gm.get(comp) || [];
      const ia = alug(prox), ga = bs.length ? bs.reduce((s, b) => s + (+b.aluguel || 0), 0) : (k.aluguel == null ? null : +k.aluguel);
      if (ga != null && ga > 0 && Math.abs(ia - ga) > 0.05) {
        // reajuste PÓS: Guess cobra o reajuste no boleto do mês seguinte ao aniversário; o backup do Guess pode ser anterior ao reajuste
        const am = k.prox_reajuste ? +k.prox_reajuste.slice(5, 7) : 0, cm = +comp.slice(5, 7), dm = am ? (((cm - am) % 12) + 12) % 12 : 99;
        const reaj = ia > ga && ia / ga - 1 < 0.15 && dm <= 2;
        add(c, g, reaj ? 'guess_reajuste_mes' : 'guess_aluguel', reaj ? 0 : 2,   // gravidade 0 = confere (Imoview certo, Guess com backup anterior ao reajuste)
        reaj ? `Aluguel de ${mmaa(comp)} já reajustado no Imoview` : `Aluguel de ${mmaa(comp)} diferente do Guess`,
          `Imoview ${R$(ia)} × Guess ${R$(ga)} (diferença ${R$(ia - ga)}, ${((ia / ga - 1) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)${am ? ` · aniversário no Guess: ${brD(k.prox_reajuste).slice(3)}` : ''}`, ia - ga, comp);
      }
      if (bs.length) { const ib = bonif(prox), gbn = bs.reduce((s, b) => s + (+b.bonificacao || 0), 0);
        if (Math.abs(ib - gbn) > 0.05) add(c, g, 'guess_bonif', 2, `Bonificação de ${mmaa(comp)} diferente do Guess`, `Imoview ${R$(ib)} × Guess ${R$(gbn)}`, ib - gbn, comp); }
    }
    // cadastro
    if (k.dia_vencimento && c.dia_vencimento && +c.dia_vencimento !== +k.dia_vencimento) add(c, g, 'guess_dia', 2, 'Dia de vencimento diferente do Guess', `Imoview dia ${c.dia_vencimento} × Guess dia ${k.dia_vencimento}`);
    if (k.taxa_adm != null && c.taxa_adm != null && /%/.test(c.tipo_taxa_adm || '%') && Math.abs(+c.taxa_adm - +k.taxa_adm) > 0.01)
      add(c, g, 'guess_taxa', 2, 'Taxa de administração diferente do Guess', `Imoview ${(+c.taxa_adm).toLocaleString('pt-BR')}% × Guess ${(+k.taxa_adm).toLocaleString('pt-BR')}%`);
    const pg = (k.proprietarios || []).map(p => +p.pct || 0).filter(x => x > 0).sort((a, b) => a - b), pi = (c.locadores || []).map(l => +l.percentual || 0).filter(x => x > 0).sort((a, b) => a - b);
    if (pg.length && pi.length && (pg.length !== pi.length || pg.some((x, i) => Math.abs(x - pi[i]) > 0.05)))
      add(c, g, 'guess_props', 2, 'Participação dos proprietários diferente do Guess', `Imoview ${pi.map(x => x.toLocaleString('pt-BR') + '%').join(' · ')} × Guess ${pg.map(x => x.toLocaleString('pt-BR') + '%').join(' · ')}`);
    if (k.situacao && k.situacao !== 'A') add(c, g, 'guess_situacao', 1, `Ativo no Imoview; no Guess a situação é "${k.situacao}"`, k.ultimo_pagamento ? `Último pagamento no Guess: ${brD(k.ultimo_pagamento)}` : '');
  }
  // ativos no Guess sem contrato ativo no Imoview (pagamento nos 90 dias antes da posição + boleto futuro)
  const lim = new Date(new Date(corte + 'T12:00:00Z').getTime() - 90 * 864e5).toISOString().slice(0, 10);
  for (const k of gc) if (k.situacao === 'A' && k.proximo_vencimento && k.ultimo_pagamento && k.ultimo_pagamento >= lim && !ativosAux.has(k.contrato))
    add(null, k.contrato, 'guess_sem_imoview', 3, `Contrato Guess ${k.contrato} ativo e sem contrato ativo no Imoview`, `Último pagamento no Guess ${brD(k.ultimo_pagamento)} · próximo vencimento ${brD(k.proximo_vencimento)}${k.aluguel ? ' · aluguel ' + R$(k.aluguel) : ''}`, k.aluguel);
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
    let alertas = conferir(ctrs, janela, hoje);
    // 4b) Guess × Imoview (só se a base do Guess estiver carregada; erro aqui não derruba a atualização)
    try {
      const carga = ((await rest('guess_fin_carga?select=dados_ate&id=eq.1').then(r => r.json())) || [])[0];
      if (carga && carga.dados_ate) {
        const todas = async path => { const out = []; for (let i = 0; ; i += 1000) { const r = await rest(path, { headers: { Range: `${i}-${i + 999}` } }).then(x => x.json());
          if (!Array.isArray(r)) throw new Error('ler ' + path.split('?')[0]); out.push(...r); if (r.length < 1000) return out; } };
        const ate = fimMes(hoje, 4).toISOString().slice(0, 7);
        const gc = await todas('guess_fin_contratos?select=*&order=contrato');
        const gb = await todas(`guess_fin_boletos?select=contrato,competencia,vencimento,status,pagamento,aluguel,bonificacao,total_pago,irrf,repasses&competencia=gte.2025-12&competencia=lte.${ate}&order=documento`);
        const hist = await todas(`fin_movimentos?select=codigo,contrato,vencimento,pagamento,quitacoes,repasses,detalhes&tipo_cliente=like.Locat*&vencimento=gte.2025-12-01&vencimento=lte.${carga.dados_ate}&order=codigo`);
        const movsG = hist.concat(janela.filter(m => /^locat/i.test(m.tipo_cliente) && m.vencimento > carga.dados_ate));
        const ag = conferirGuess(ctrs, movsG, gc, gb, carga.dados_ate, hoje);
        alertas = alertas.concat(ag); res.guess = `${ag.length} pendências (Guess até ${carga.dados_ate})`;
        // IRRF: se o Guess também não retinha neste contrato, não é erro da migração → gravidade 0 (confere com o Guess; pergunta para a contabilidade)
        const gIr = new Set(gb.filter(b => +b.irrf > 0).map(b => b.contrato)), gAt = new Set(gc.map(k => k.contrato)), auxDe = new Map(ctrs.map(c => [c.codigo, auxN(c)]));
        alertas = alertas.map(a => { if (a.tipo !== 'irrf') return a; const g = auxDe.get(a.contrato);
          return g && gAt.has(g) && !gIr.has(g) ? { ...a, gravidade: 0, detalhe: 'Igual ao Guess: lá também não havia retenção. Confirmar com a contabilidade se este locatário PJ deve reter.' } : a; });
      }
    } catch (e) { res.guess_erro = String(e.message).slice(0, 150); console.error('[financeiro-sync] guess', e.message); }
    alertas = alertas.map(a => res.guess ? { guess: null, ...a, atualizado_em: agora } : { ...a, atualizado_em: agora });   // coluna guess só existe depois do SQL da fase 4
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
exports._t = { conferir, conferirGuess, contrato, movimento };
