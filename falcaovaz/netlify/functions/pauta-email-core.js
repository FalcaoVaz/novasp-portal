// E-MAIL DA PAUTA: RESUMO aos participantes quando o Rodrigo fecha a apresentação da reunião (03/12/2026; antes era um lembrete
// às 7h30 que nunca foi ligado). Números do mês atual × anterior, encaminhamentos, pauta tratada e notícia aprovada.
// Usado por pauta-email-teste.js (botão ✉ do portal = só para quem pediu; modo 'participantes' = ao fechar a apresentação).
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

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeMes = k => k ? MESES[+k.slice(5, 7) - 1] + '/' + k.slice(2, 4) : '';
const brD = s => String(s || '').slice(0, 10).split('-').reverse().join('/');

// RESUMO DA REUNIÃO (03/12/2026): sai quando o Rodrigo fecha a apresentação (antes era lembrete às 7h30, nunca ligado).
// Números do mês atual × mês anterior, pauta tratada, encaminhamentos decididos e notícia aprovada.
async function montar(rest, k, dia) {
  const c = REU[k], semana = iso(segunda(dia));
  const [[ret], itens, sug, tars, encs] = await Promise.all([
    rest(`pauta_retratos?select=dados,gerado_em&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}`).then(r => r.json()),
    rest(`calendar_pauta?select=item,responsavel,status,data_reuniao&reuniao=eq.${c.aba}&data_reuniao=lte.${semana}&order=data_reuniao.asc,id.asc`).then(r => r.json()),
    rest(`pauta_sugestoes?select=tipo,titulo,detalhe,fonte,link&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}&status=eq.aprovada&order=gravidade.desc,ordem.asc`).then(r => r.json()),
    rest('calendar_tarefas?select=titulo,responsavel,status').then(r => r.json()).catch(() => []),
    // encaminhamentos feitos no último slide: vão para a próxima ocorrência com "➡️ " no início
    rest(`calendar_pauta?select=item,responsavel,data_reuniao&reuniao=eq.${c.aba}&data_reuniao=gt.${semana}&item=like.${encodeURIComponent('➡️*')}&order=id.asc`).then(r => r.json()).catch(() => []),
  ]);
  const abertos = (Array.isArray(itens) ? itens : []).filter(i => !/conclu/i.test(i.status || ''));
  // + tarefas do grupo em aberto
  const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const vistos = new Set(abertos.map(i => nrm(i.item)));
  for (const t of tarefasDoGrupo(k, tars)) { const n = nrm(t.titulo); if (n && !vistos.has(n)) { vistos.add(n); abertos.push({ item: t.titulo, responsavel: t.responsavel }); } }
  const enc = Array.isArray(encs) ? encs : [];
  const noticia = (Array.isArray(sug) ? sug : []).find(s => s.tipo === 'noticia');
  const R = ret && ret.dados;
  const td = 'padding:5px 7px;border-bottom:1px solid #f1f5f9;vertical-align:top';
  const cab = R ? `<tr style="background:#f8fafc;font-size:12px;color:#475569"><th style="${td};text-align:left"></th><th style="${td};text-align:left">${esc(nomeMes(R.mes))}${R.ate ? ` <span style="font-weight:400">(até ${esc(brD(R.ate).slice(0, 5))})</span>` : ''}</th><th style="${td};text-align:left">${esc(nomeMes(R.mes_ant))}</th><th style="${td};text-align:left;font-weight:400">observação</th></tr>` : '';
  const bloco = b => `<div style="margin:12px 0 4px;font-weight:700">${esc(b.titulo)}</div><table style="border-collapse:collapse;font-size:13px;width:100%">${cab}${b.itens.map(i =>
    `<tr><td style="${td};color:#475569">${esc(i.rotulo)}</td><td style="${td};font-weight:700;color:${COR[i.cor] || '#0f172a'};white-space:nowrap">${esc(i.valor)}</td>
      <td style="${td};color:#334155;white-space:nowrap">${esc(i.ant || '')}</td><td style="${td};color:#64748b;font-size:12px">${esc([i.meta, i.ritmo, i.nota].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>`;
  const li = i => `<li>${esc(String(i.item).replace(/^➡️\s*/, ''))}${i.responsavel ? ` <span style="color:#64748b">— ${esc(i.responsavel)}</span>` : ''}</li>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:720px">
    <p>Resumo da <b>${esc(c.titulo)}</b> de ${esc(brD(iso(dia)))}.</p>
    <h3 style="margin:18px 0 4px">➡️ Encaminhamentos (${enc.length})</h3>
    ${enc.length ? `<ol style="font-size:14px;line-height:1.5">${enc.map(li).join('')}</ol><div style="font-size:12px;color:#64748b">Entram na pauta da próxima reunião (semana de ${esc(brD(enc[0].data_reuniao))}).</div>` : '<p style="color:#64748b">Nenhum encaminhamento registrado na apresentação.</p>'}
    ${R ? `<h3 style="margin:18px 0 4px">📊 Números</h3>${R.blocos.map(bloco).join('')}` : ''}
    <h3 style="margin:18px 0 4px">📋 Pauta tratada (${abertos.length})</h3>
    ${abertos.length ? `<ol style="font-size:14px;line-height:1.5">${abertos.map(li).join('')}</ol>` : '<p style="color:#64748b">Sem itens em aberto.</p>'}
    ${noticia ? `<h3 style="margin:18px 0 4px">📰 Notícia da quinzena</h3><p style="font-size:14px"><b>${esc(noticia.titulo)}</b><br>${esc(noticia.detalhe)}${noticia.link ? `<br><a href="${esc(noticia.link)}">${esc(noticia.fonte || 'fonte')}</a>` : ''}</p>` : ''}
    <p style="font-size:13px;color:#64748b;margin-top:20px">Pauta e apresentação no portal: <a href="https://novasp.netlify.app/">novasp.netlify.app</a> → Calendar → ${esc(c.pag)}.</p></div>`;
  return { assunto: `Resumo: ${c.titulo} de ${brD(iso(dia)).slice(0, 5)}`, html, itens: abertos.length, encaminhamentos: enc.length };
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

async function enviar({ rest, rk, k, dia, para, momento = 'depois', quem = '' }) {
  const e = await montar(rest, k, dia);
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Portal Nova São Paulo <avisos@novasaopaulo.com.br>', to: para, subject: e.assunto, html: e.html }) });
  const txt = (await r.text()).slice(0, 300);
  await rest('pauta_envios', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ reuniao: REU[k].aba, data_reuniao: iso(segunda(dia)), momento, para, enviado_por: quem, resultado: (r.ok ? 'ok ' : 'erro ') + txt }) }).catch(() => {});
  return { ok: r.ok, status: r.status, resultado: txt, encaminhamentos: e.encaminhamentos };
}

module.exports = { REU, ORDEM, spHoje, ehHoje, iso, segunda, montar, destinatarios, enviar };
exports.handler = async () => ({ statusCode: 404 });
module.exports.handler = exports.handler;
