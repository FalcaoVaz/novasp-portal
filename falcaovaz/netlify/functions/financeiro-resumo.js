// Resumo diário do FINANCEIRO por e-mail (29/11/2026 — fase 2 da área do Financeiro no portal).
// Agendado de segunda a sexta às 8h (netlify.toml), depois da sincronização das 7h40. Lê as tabelas fin_* (cópia do Imoview).
// Mostra: situação da sincronização, pendências NOVAS desde o último dia útil, os de gravidade alta em aberto,
// repasses a pagar (locatário já pagou), boletos vencendo hoje e o recebido no dia útil anterior.
// Destinatários: Nogueira + quem está abaixo dele na Gestão (mesma regra de financeiro_pode()), lidos do banco a cada envio.
// Variáveis: SUPABASE_URL, SUPABASE_KEY, RESEND_API_KEY; FIN_RESUMO_ATIVO=1 liga o envio;
//   FIN_RESUMO_PARA (opcional, e-mails separados por vírgula) substitui os destinatários — útil para testar só com o Rodrigo.
const NOGUEIRA = '464e6ac3-92aa-4142-937d-a8836fc43f1d';
const NOMES = { aluguel_dif: 'Aluguel do boleto ≠ contrato', sem_aluguel: 'Boleto sem aluguel', linha_zero: 'Linha com R$ 0,00', duplicada: 'Cobrança repetida no boleto',
  dois_alugueis: 'Dois aluguéis no mesmo mês', bonif_fim: 'Última parcela da bonificação', sem_cobranca: 'Contrato sem cobrança gerada',
  repasse_imob: 'Repasse "Na imobiliária" (sem TED)', percentual: 'Participação ≠ 100%', taxa_zero: 'Taxa de administração 0%', reajuste_vencido: 'Reajuste com data vencida',
  reajuste_guess: 'Mês do reajuste ≠ Guess', irrf: 'PJ → pessoa física sem IRRF', sem_guess: 'Sem número do Guess', aux_dup: 'Nº do Guess em 2 contratos',
  fianca_venc: 'Seguro fiança vencido/vencendo', incendio_venc: 'Seguro incêndio vencido/vencendo',
  guess_pago_aberto: 'Pago no Guess, aberto no Imoview', guess_repasse_aberto: 'Repasse pago no Guess, aberto no Imoview', guess_so_imoview: 'Cobrado no Imoview, sem cobrança no Guess',
  guess_aluguel: 'Aluguel ≠ Guess', guess_reajuste_mes: 'Reajuste já no Imoview (Guess ainda não)', guess_bonif: 'Bonificação ≠ Guess', guess_dia: 'Dia de vencimento ≠ Guess',
  guess_taxa: 'Taxa de administração ≠ Guess', guess_props: 'Participação dos proprietários ≠ Guess', guess_situacao: 'Situação no Guess não é ativo', guess_sem_imoview: 'Ativo no Guess, sem contrato no Imoview' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
const R$ = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const emailOk = x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x || '').trim());
const pagou = m => m.pagamento || (m.quitacoes || []).some(q => q.data);
const totalMov = m => (m.detalhes || []).reduce((s, x) => s + (x.valor || 0), 0);

// monta o e-mail a partir dos dados (separado para testar sem banco)
function montar({ hojeS, ontemS, desdeISO, sync, alertas, trat, ctr, movs }) {
  const C = new Map(ctr.map(c => [c.codigo, c]));
  const abertos = alertas.filter(a => !trat[a.chave]);
  const novos = abertos.filter(a => a.criado_em && a.criado_em >= desdeISO).sort((a, b) => b.gravidade - a.gravidade || a.contrato - b.contrato);
  const altos = abertos.filter(a => a.gravidade === 3);
  const loc = movs.filter(m => /^locat/i.test(m.tipo_cliente || ''));
  const repPend = []; loc.filter(pagou).forEach(m => (m.repasses || []).forEach(r => { if (!r.pagamento && (r.saldo || 0) < 0) repPend.push({ m, r }); }));
  const repVenc = repPend.filter(x => x.r.vencimento && x.r.vencimento <= hojeS).sort((a, b) => String(a.r.vencimento).localeCompare(String(b.r.vencimento)));
  const vencHoje = loc.filter(m => m.vencimento === hojeS && !pagou(m));
  const recebOntem = loc.flatMap(m => (m.quitacoes || []).filter(q => q.data === ontemS));
  const reaj = ctr.filter(c => (c.data_proximo_reajuste || '').slice(0, 7) === hojeS.slice(0, 7));
  const desat = !sync.fim || Date.now() - new Date(sync.fim) > 26 * 3600e3 || /^erro/.test(sync.situacao || '');
  const ct = cod => { const c = C.get(cod) || {}; return `<b>${cod}</b>${c.codigo_auxiliar ? ` <span style="color:#64748b">(Guess ${esc(c.codigo_auxiliar)})</span>` : ''}<br><span style="color:#64748b;font-size:12px">${esc(c.endereco || '')}</span>`; };
  const tab = (cab, linhas) => linhas.length ? `<table style="border-collapse:collapse;font-size:13px;width:100%">${'<tr>' + cab.map(c => `<th style="text-align:left;border-bottom:1px solid #cbd5e1;padding:4px 6px">${c}</th>`).join('') + '</tr>'}${linhas.map(l => '<tr>' + l.map(c => `<td style="border-bottom:1px solid #f1f5f9;padding:4px 6px;vertical-align:top">${c}</td>`).join('') + '</tr>').join('')}</table>` : '<p style="color:#64748b">Nada.</p>';
  const porTipo = {}; novos.forEach(a => { porTipo[a.tipo] = (porTipo[a.tipo] || 0) + 1; });
  const kpi = (lb, v, sub) => `<td style="padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;vertical-align:top"><div style="font-size:12px;color:#64748b">${lb}</div><div style="font-size:18px;font-weight:700">${v}</div><div style="font-size:12px;color:#64748b">${sub}</div></td>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:760px">
    <h2 style="margin:0 0 4px">Financeiro — resumo de ${br(hojeS)}</h2>
    <p style="color:${desat ? '#b91c1c' : '#64748b'};margin:0 0 12px">${desat ? '⚠️ ' : ''}Dados do Imoview de ${sync.fim ? new Date(sync.fim).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—'}${/^erro/.test(sync.situacao || '') ? ' · última atualização falhou: ' + esc(sync.situacao) : ''}</p>
    <table style="border-collapse:separate;border-spacing:6px;width:100%"><tr>
      ${kpi('Pendências novas', novos.length, abertos.length + ' em aberto no total')}${kpi('Gravidade alta', altos.length, 'em aberto')}
      ${kpi('Repasses a pagar', R$(repPend.reduce((s, x) => s - x.r.saldo, 0)), `${repPend.length} (${repVenc.length} vencidos ou vencendo hoje)`)}
      ${kpi('Boletos vencendo hoje', vencHoje.length, R$(vencHoje.reduce((s, m) => s + totalMov(m), 0)))}${kpi('Recebido em ' + br(ontemS).slice(0, 5), R$(recebOntem.reduce((s, q) => s + (q.valor || 0), 0)), recebOntem.length + ' baixas')}</tr></table>
    <h3>🆕 Pendências novas (${novos.length})</h3>
    ${novos.length ? `<p style="font-size:13px;color:#334155">${Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(NOMES[t] || t)}: <b>${n}</b>`).join(' · ')}</p>` : ''}
    ${tab(['Contrato', 'Pendência', 'Mês'], novos.slice(0, 40).map(a => [ct(a.contrato), `${a.gravidade === 3 ? '🔴 ' : a.gravidade === 2 ? '🟠 ' : ''}<b>${esc(a.titulo)}</b>${a.detalhe ? '<br>' + esc(a.detalhe) : ''}`, a.competencia ? a.competencia.slice(5, 7) + '/' + a.competencia.slice(0, 4) : '']))}
    ${novos.length > 40 ? `<p style="font-size:12px;color:#64748b">… e mais ${novos.length - 40} no portal.</p>` : ''}
    <h3>🔴 Gravidade alta em aberto (${altos.length})</h3>
    ${tab(['Contrato', 'Pendência'], altos.slice(0, 20).map(a => [ct(a.contrato), `<b>${esc(a.titulo)}</b>${a.detalhe ? '<br>' + esc(a.detalhe) : ''}`]))}
    <h3>💸 Repasses vencidos ou vencendo hoje, com o locatário já pago (${repVenc.length})</h3>
    ${tab(['Vencimento', 'Proprietário', 'Contrato', 'Valor'], repVenc.slice(0, 30).map(x => [br(x.r.vencimento), esc(x.r.nome), ct(x.m.contrato), R$(-x.r.saldo) + (x.r.bloqueado ? ' <b style="color:#b91c1c">bloqueado</b>' : '')]))}
    <p style="font-size:13px;color:#334155">📅 ${reaj.length} contrato(s) com reajuste neste mês.</p>
    <p style="margin-top:18px"><a href="https://novasp.netlify.app">Abrir o portal → Financeiro</a> (Conferência para tratar os pontos, Relatórios para as planilhas)</p>
    <p style="font-size:12px;color:#64748b">Pendências marcadas como "Corrigi" ou "Ignorar" no portal não entram neste resumo.</p></div>`;
  const assunto = `Financeiro ${br(hojeS).slice(0, 5)}: ${novos.length} pendência(s) nova(s), ${repVenc.length} repasse(s) vencido(s)` + (desat ? ' — ⚠️ dados desatualizados' : '');
  return { html, assunto, n: { novos: novos.length, altos: altos.length, repPend: repPend.length, repVenc: repVenc.length, vencHoje: vencHoje.length } };
}

exports.handler = async () => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, rk = process.env.RESEND_API_KEY;
  if (process.env.FIN_RESUMO_ATIVO !== '1') { console.log('[financeiro-resumo] desligado (FIN_RESUMO_ATIVO)'); return { statusCode: 204 }; }
  if (!key || !rk) return { statusCode: 503 };
  const H = { apikey: key, Authorization: 'Bearer ' + key };
  const get = async path => { const out = []; for (let i = 0; ; i += 1000) { const r = await fetch(`${sb}/rest/v1/${path}`, { headers: { ...H, Range: `${i}-${i + 999}` } });
    const b = await r.json(); if (!r.ok || !Array.isArray(b)) throw new Error(`ler ${path.split('?')[0]}: ${r.status}`); out.push(...b); if (b.length < 1000) return out; } };
  const agora = new Date(Date.now() - 3 * 3600e3), hojeS = agora.toISOString().slice(0, 10);
  const dow = agora.getUTCDay(), voltar = dow === 1 ? 3 : 1;   // segunda: desde sexta
  const ontemS = new Date(agora.getTime() - voltar * 864e5).toISOString().slice(0, 10);
  const desdeISO = new Date(Date.now() - (voltar * 24 + 1) * 3600e3).toISOString();
  const ini = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() - 3, 1)).toISOString().slice(0, 10);
  const [sync, alertas, tr, ctr, movs] = await Promise.all([
    get('fin_sync?select=*&id=eq.1').then(r => r[0] || {}),
    get('fin_alertas?select=chave,contrato,tipo,gravidade,competencia,titulo,detalhe,criado_em&order=chave'),
    get('fin_tratativas?select=chave&order=chave'),
    get('fin_contratos?select=codigo,codigo_auxiliar,endereco,data_proximo_reajuste&order=codigo'),
    get(`fin_movimentos?select=contrato,tipo_cliente,vencimento,pagamento,detalhes,quitacoes,repasses&vencimento=gte.${ini}&vencimento=lte.${hojeS}&order=codigo`)]);
  const trat = {}; tr.forEach(t => { trat[t.chave] = 1; });
  const e = montar({ hojeS, ontemS, desdeISO, sync, alertas, trat, ctr, movs });
  let para = String(process.env.FIN_RESUMO_PARA || '').split(/[,;\s]+/).filter(emailOk);
  if (!para.length) {
    const lid = await get(`gestao_liderados?select=colaborador_id&lider_id=eq.${NOGUEIRA}&ativo=is.true&order=colaborador_id`);
    const ids = [NOGUEIRA, ...lid.map(l => l.colaborador_id)];
    const us = await get(`usuarios?select=email,ativo&id=in.(${ids.join(',')})&order=email`);
    para = [...new Set(us.filter(u => u.ativo !== false && emailOk(u.email)).map(u => u.email.trim().toLowerCase()))];
  }
  if (!para.length) { console.log('[financeiro-resumo] sem destinatários'); return { statusCode: 204 }; }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Portal Nova São Paulo <avisos@novasaopaulo.com.br>', to: para, subject: e.assunto, html: e.html }) });
  console.log('[financeiro-resumo]', r.status, para.length, 'destinatário(s)', JSON.stringify(e.n));
  return { statusCode: r.ok ? 200 : 502 };
};
exports._t = { montar };
