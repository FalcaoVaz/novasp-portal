// E-MAIL DA PAUTA (02/12/2026): na manhã do dia da reunião, lembrete aos participantes com o retrato do mês, os itens da pauta
// (inclui as sugestões que o Rodrigo aprovou) e a notícia da quinzena aprovada. Usado por pauta-email.js (agendada, 7h30 de SP,
// só com PAUTA_EMAIL_ATIVO=1) e por pauta-email-teste.js (botão do portal, manda só para o admin que pediu).
// Não é função para chamar direto: o handler abaixo devolve 404.
const ORDEM = ['terca', 'felippe', 'emilia', 'renata', 'christiane', 'quarta', 'juridico', 'locacao'];
// mesma configuração do portal (js/08-pauta.js) — dia, hora e participantes
const REU = {
  terca:      { aba: 'PAUTA_TERCA',      dow: 2, q: null,  hora: '15:00', titulo: 'Reunião de Marketing',   pag: 'Pauta Mkt',                  part: ['Rodrigo Falcão Vaz', 'Thais', 'Anderson'] },
  felippe:    { aba: 'PAUTA_FELIPPE',    dow: 4, q: 'p5a', hora: '10:00', titulo: '1:1 Felippe',            pag: 'Pauta Vendas — Felippe',     part: ['Rodrigo Falcão Vaz', 'Felippe'] },
  emilia:     { aba: 'PAUTA_EMILIA',     dow: 4, q: 'p5a', hora: '11:00', titulo: '1:1 Emília',             pag: 'Pauta Vendas — Emilia',      part: ['Rodrigo Falcão Vaz', 'Emilia'] },
  renata:     { aba: 'PAUTA_RENATA',     dow: 4, q: 'p5b', hora: '10:00', titulo: '1:1 Renata (Moema)',     pag: 'Pauta Vendas — Renata',      part: ['Rodrigo Falcão Vaz', 'Renata Navarro'] },
  christiane: { aba: 'PAUTA_CHRISTIANE', dow: 4, q: 'p5b', hora: '11:00', titulo: '1:1 Christiane',         pag: 'Pauta Vendas — Christiane',  part: ['Rodrigo Falcão Vaz', 'Christiane'] },
  quarta:     { aba: 'PAUTA_QUARTA',     dow: 3, q: 'adm', hora: '11:00', titulo: 'Reunião de Administração', pag: 'Pauta Adm',               part: ['Rodrigo Falcão Vaz', 'Vivian', 'Nogueira', 'João Marcos'] },
  juridico:   { aba: 'PAUTA_JURIDICO',   dow: 3, q: 'jur', hora: '11:00', titulo: 'Reunião do Jurídico',    pag: 'Pauta Jurídico',             part: ['Rodrigo Falcão Vaz', 'Fernanda Araujo', 'Vitor Cordeiro', 'Edna Rebesco', 'Durval Falcão Vaz', 'Janaina Alves'] },
  locacao:    { aba: 'PAUTA_LOCACAO',    dow: 5, q: null,  hora: '14:30', titulo: 'Follow-up de Locação',   pag: 'Pauta Locação',              part: ['Rodrigo Falcão Vaz', 'Vivian'] },
};
// grupos de cada reunião para as "Tarefas do grupo" — igual ao portal (js/02-manutencao.js GRUPOS + js/08-pauta.js pautaTarefasDoGrupo)
const GRUPOS = { terca: ['Anderson', 'Thais', 'Rodrigo Falcão Vaz'], quarta: ['Vivian', 'Nogueira', 'João Marcos', 'Rodrigo Falcão Vaz'],
  juridico: ['Fernanda Araujo', 'Vitor Cordeiro', 'Edna Rebesco', 'Janaina Alves', 'Rodrigo Falcão Vaz'],
  renata: ['Renata Navarro'], felippe: ['Felippe'], christiane: ['Christiane'], emilia: ['Emilia'], locacao: ['Vivian'] };
function tarefasDoGrupo(k, todas) {
  const nomes = (GRUPOS[k] || []).map(n => n.toLowerCase().split(' ')[0]).filter(Boolean);
  return (Array.isArray(todas) ? todas : []).filter(x => {
    if (/conclu/i.test(x.status || '')) return false;
    const partes = String(x.responsavel || '').toLowerCase().split(/[,;]/).map(t => t.trim()).filter(Boolean);
    const outros = partes.filter(t => !t.startsWith('rodrigo')), alvo = outros.length ? outros : partes;
    return alvo.some(t => nomes.some(n => t.includes(n)));
  });
}
const POR_ID = { Nogueira: '464e6ac3-92aa-4142-937d-a8836fc43f1d' };   // nome no cadastro é diferente do usado na pauta
const SP = 3 * 3600e3, SEMANA = 6048e5;
const spHoje = () => { const d = new Date(Date.now() - SP); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
const iso = d => d.toISOString().slice(0, 10);
const segunda = d => new Date(d.getTime() - (((d.getUTCDay() || 7)) - 1) * 864e5);
const paridade = d => Math.floor((segunda(d).getTime() + SP) / SEMANA) % 2;
const PJ = paridade(new Date(Date.UTC(2026, 5, 17))), P5 = paridade(new Date(Date.UTC(2026, 5, 25)));
const PAR = { jur: PJ, adm: PJ ^ 1, p5a: P5, p5b: P5 ^ 1 };
const ehHoje = (c, d) => d.getUTCDay() === c.dow && (!c.q || paridade(d) === PAR[c.q]);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const COR = { verde: '#047857', amarelo: '#b45309', vermelho: '#b91c1c' };

async function montar(rest, k, dia) {
  const c = REU[k], semana = iso(segunda(dia));
  const [[ret], itens, sug, tars] = await Promise.all([
    rest(`pauta_retratos?select=dados,gerado_em&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}`).then(r => r.json()),
    rest(`calendar_pauta?select=item,responsavel,status,data_reuniao&reuniao=eq.${c.aba}&data_reuniao=lte.${semana}&order=data_reuniao.asc,id.asc`).then(r => r.json()),
    rest(`pauta_sugestoes?select=tipo,titulo,detalhe,fonte,link&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}&status=eq.aprovada&order=gravidade.desc,ordem.asc`).then(r => r.json()),
    rest('calendar_tarefas?select=titulo,responsavel,status').then(r => r.json()).catch(() => []),
  ]);
  const abertos = (Array.isArray(itens) ? itens : []).filter(i => !/conclu/i.test(i.status || ''));
  // + tarefas do grupo em aberto (02/12/2026 — antes o e-mail só tinha os itens cadastrados na pauta)
  const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const vistos = new Set(abertos.map(i => nrm(i.item)));
  for (const t of tarefasDoGrupo(k, tars)) { const n = nrm(t.titulo); if (n && !vistos.has(n)) { vistos.add(n); abertos.push({ item: t.titulo, responsavel: t.responsavel }); } }
  const noticia = (Array.isArray(sug) ? sug : []).find(s => s.tipo === 'noticia');
  const R = ret && ret.dados;
  const bloco = b => `<div style="margin:10px 0 4px;font-weight:700">${esc(b.titulo)}</div><table style="border-collapse:collapse;font-size:13px;width:100%">${b.itens.map(i =>
    `<tr><td style="padding:4px 6px;border-bottom:1px solid #f1f5f9;color:#475569">${esc(i.rotulo)}</td><td style="padding:4px 6px;border-bottom:1px solid #f1f5f9;font-weight:700;color:${COR[i.cor] || '#0f172a'}">${esc(i.valor)}</td>
      <td style="padding:4px 6px;border-bottom:1px solid #f1f5f9;color:#64748b;font-size:12px">${esc([i.meta, i.ritmo, i.nota].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:680px">
    <p>Bom dia! Hoje tem <b>${esc(c.titulo)}</b> às <b>${c.hora}</b>.</p>
    ${R ? `<h3 style="margin:18px 0 4px">📊 Retrato do mês até hoje</h3><div style="font-size:12px;color:#64748b">${R.fracao_mes}% do mês (dias úteis)</div>${R.blocos.map(bloco).join('')}` : ''}
    <h3 style="margin:18px 0 4px">📋 Pauta (${abertos.length})</h3>
    ${abertos.length ? `<ol style="font-size:14px;line-height:1.5">${abertos.map(i => `<li>${esc(i.item)}${i.responsavel ? ` <span style="color:#64748b">— ${esc(i.responsavel)}</span>` : ''}</li>`).join('')}</ol>` : '<p style="color:#64748b">Sem itens em aberto.</p>'}
    ${noticia ? `<h3 style="margin:18px 0 4px">📰 Notícia da quinzena</h3><p style="font-size:14px"><b>${esc(noticia.titulo)}</b><br>${esc(noticia.detalhe)}${noticia.link ? `<br><a href="${esc(noticia.link)}">${esc(noticia.fonte || 'fonte')}</a>` : ''}</p>` : ''}
    <p style="font-size:13px;color:#64748b;margin-top:20px">A apresentação está no portal: <a href="https://novasp.netlify.app/">novasp.netlify.app</a> → Calendar → ${esc(c.pag)} → 📊 Números e apresentação.</p></div>`;
  return { assunto: `Hoje ${c.hora}: ${c.titulo} — pauta e números`, html, itens: abertos.length };
}

async function destinatarios(rest, k) {
  const us = await rest('usuarios?select=id,nome,email,ativo').then(r => r.json());
  const out = [], falta = [];
  for (const p of REU[k].part) {
    let u = POR_ID[p] ? us.find(x => x.id === POR_ID[p]) : null;
    if (!u) { const ex = us.filter(x => norm(x.nome) === norm(p)), st = us.filter(x => norm(x.nome).startsWith(norm(p))); const m = ex.length ? ex : st; if (m.length === 1) u = m[0]; }
    if (u && u.email && u.ativo !== false) out.push(u.email); else falta.push(p);
  }
  return { para: [...new Set(out)], falta };
}

async function enviar({ rest, rk, k, dia, para, momento = 'antes', quem = '' }) {
  const e = await montar(rest, k, dia);
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Portal Nova São Paulo <avisos@novasaopaulo.com.br>', to: para, subject: e.assunto, html: e.html }) });
  const txt = (await r.text()).slice(0, 300);
  await rest('pauta_envios', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ reuniao: REU[k].aba, data_reuniao: iso(segunda(dia)), momento, para, enviado_por: quem, resultado: (r.ok ? 'ok ' : 'erro ') + txt }) }).catch(() => {});
  return { ok: r.ok, status: r.status, resultado: txt };
}

module.exports = { REU, ORDEM, spHoje, ehHoje, iso, segunda, montar, destinatarios, enviar };
exports.handler = async () => ({ statusCode: 404 });
module.exports.handler = exports.handler;
