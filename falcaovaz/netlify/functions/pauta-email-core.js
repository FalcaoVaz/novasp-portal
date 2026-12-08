// E-MAIL DA PAUTA aos participantes quando o Rodrigo APROVA a apresentação final, normalmente antes da reunião (03/12/2026;
// antes era um lembrete às 7h30 que nunca foi ligado). Números do mês atual × anterior, pauta e notícia aprovada.
// Usado por pauta-email-teste.js (botão ✉ do portal = só para quem pediu; modo 'participantes' = botão "Aprovar e enviar").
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
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const brD = s => String(s || '').slice(0, 10).split('-').reverse().join('/');

// números do retrato para o e-mail. Blocos de itens: mês atual × anterior, com ▲▼ (08/12/2026). Pontos de atenção e tabelas por
// corretor ficam na reunião; os marcados com email: true (Marketing: o que piorou/melhorou e tabelas por canal) vão no e-mail.
const COR_VAR = { verde: '#047857', amarelo: '#b45309', vermelho: '#b91c1c' };
function numerosHtml(R) {
  if (!R) return '';
  const td = 'padding:5px 7px;border-bottom:1px solid #f1f5f9;vertical-align:top';
  const cab = `<tr style="background:#f8fafc;font-size:12px;color:#475569"><th style="${td};text-align:left"></th><th style="${td};text-align:left">${esc(nomeMes(R.mes))}${R.ate ? ` <span style="font-weight:400">(até ${esc(brD(R.ate).slice(0, 5))})</span>` : ''}</th><th style="${td};text-align:left">${esc(nomeMes(R.mes_ant))}</th><th style="${td};text-align:left;font-weight:400">observação</th></tr>`;
  const doEmail = b => b.email || (b.tipo !== 'atencao' && b.tipo !== 'tabela' && (b.itens || []).length);
  const bloco = b => {
    const tit = `<div style="margin:14px 0 4px;font-weight:700">${esc(b.titulo)}</div>${b.nota ? `<div style="font-size:12px;color:#64748b;margin-bottom:4px">${esc(b.nota)}</div>` : ''}`;
    if (b.tipo === 'atencao') {
      const SIM = { vermelho: ['●', '#b91c1c'], amarelo: ['●', '#b45309'], verde: ['▲', '#047857'], info: ['ℹ', '#64748b'] };
      const grupo = (rot, l) => l.length ? `<div style="font-size:12px;font-weight:700;color:#475569;margin-top:6px">${esc(rot)}</div><ul style="margin:2px 0 6px;padding-left:18px;font-size:13px;line-height:1.5">${l.map(i => `<li style="list-style:none;margin-left:-14px"><span style="color:${(SIM[i.nivel] || SIM.info)[1]}">${(SIM[i.nivel] || SIM.info)[0]}</span> ${esc(i.texto)}</li>`).join('')}</ul>` : '';
      const ruim = b.itens.filter(i => i.nivel === 'vermelho' || i.nivel === 'amarelo'), bom = b.itens.filter(i => i.nivel === 'verde'), info = b.itens.filter(i => i.nivel === 'info');
      return tit + grupo(b.tag_ruim || 'Pontos de atenção', ruim) + grupo(b.tag_bom || 'Destaques', bom) + (info.length ? `<div style="font-size:11px;color:#64748b">${info.map(i => esc(i.texto)).join('<br>')}</div>` : '');
    }
    if (b.tipo === 'tabela') return tit + `<table style="border-collapse:collapse;font-size:12px;width:100%"><tr style="background:#f8fafc;color:#475569"><th style="${td};text-align:left"></th>${b.colunas.map(c => `<th style="${td};text-align:right">${esc(c.rotulo)}</th>`).join('')}</tr>${b.linhas.map(l =>
      `<tr${l.destaque ? ' style="background:#f0fdfa;font-weight:700"' : ''}><td style="${td}">${esc(l.nome)}</td>${b.colunas.map(c => { const x = l.cel[c.k] || {};
        return `<td style="${td};text-align:right;white-space:nowrap;${x.cor ? `color:${COR_VAR[x.cor]};font-weight:700` : ''}">${esc(x.v == null ? '—' : x.v)}${x.ant != null ? `<div style="font-size:10px;color:#94a3b8;font-weight:400">${esc(x.ant)}</div>` : ''}</td>`; }).join('')}</tr>`).join('')}</table>`;
    const varx = i => i.var ? `<span style="color:${COR_VAR[i.var.cor] || '#475569'};font-weight:700">${esc(i.var.txt)}</span>` : '';
    return tit + `<table style="border-collapse:collapse;font-size:13px;width:100%">${b.periodo ? '' : cab}${b.itens.map(i =>
      `<tr><td style="${td};color:#475569">${esc(i.rotulo)}</td><td style="${td};font-weight:700;color:${COR[i.cor] || '#0f172a'};white-space:nowrap">${esc(i.valor)}</td>
        <td style="${td};color:#334155;white-space:nowrap">${b.periodo ? '' : esc(i.ant || '')}</td><td style="${td};color:#64748b;font-size:12px">${[varx(i), ...[i.meta, i.ritmo, i.nota].filter(Boolean).map(esc)].filter(Boolean).join(' · ')}</td></tr>`).join('')}</table>`;
  };
  const resto = R.blocos.some(b => !doEmail(b) && (b.tipo === 'atencao' || b.tipo === 'tabela'));
  return R.blocos.filter(doEmail).map(bloco).join('') + (resto ? '<p style="font-size:12px;color:#64748b">Pontos de atenção e detalhamento por corretor na apresentação da reunião.</p>' : '');
}

async function montar(rest, k, dia) {
  const c = REU[k], semana = iso(segunda(dia));
  const [[ret], itens, sug, tars] = await Promise.all([
    rest(`pauta_retratos?select=dados,gerado_em&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}`).then(r => r.json()),
    rest(`calendar_pauta?select=item,responsavel,status,data_reuniao&reuniao=eq.${c.aba}&data_reuniao=lte.${semana}&order=data_reuniao.asc,id.asc`).then(r => r.json()),
    rest(`pauta_sugestoes?select=tipo,titulo,detalhe,fonte,link&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}&status=eq.aprovada&order=gravidade.desc,ordem.asc`).then(r => r.json()),
    rest('calendar_tarefas?select=titulo,responsavel,status').then(r => r.json()).catch(() => []),
  ]);
  const abertos = (Array.isArray(itens) ? itens : []).filter(i => !/conclu/i.test(i.status || ''));
  // + tarefas do grupo em aberto
  const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const vistos = new Set(abertos.map(i => nrm(i.item)));
  for (const t of tarefasDoGrupo(k, tars)) { const n = nrm(t.titulo); if (n && !vistos.has(n)) { vistos.add(n); abertos.push({ item: t.titulo, responsavel: t.responsavel }); } }
  const noticia = (Array.isArray(sug) ? sug : []).find(s => s.tipo === 'noticia');
  const R = ret && ret.dados;
  const numeros = numerosHtml(R);
  const li = i => `<li>${esc(String(i.item).replace(/^➡️\s*/, ''))}${i.responsavel ? ` <span style="color:#64748b">— ${esc(i.responsavel)}</span>` : ''}</li>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:720px">
    <p>Segue a pauta da <b>${esc(c.titulo)}</b> de ${esc(DIAS[dia.getUTCDay()])}, ${esc(brD(iso(dia)))}, às <b>${c.hora}</b>.</p>
    <h3 style="margin:18px 0 4px">📋 Pauta (${abertos.length})</h3>
    ${abertos.length ? `<ol style="font-size:14px;line-height:1.5">${abertos.map(li).join('')}</ol>` : '<p style="color:#64748b">Sem itens em aberto.</p>'}
    ${R ? `<h3 style="margin:18px 0 4px">📊 Números</h3>${numeros}` : ''}
    ${noticia ? `<h3 style="margin:18px 0 4px">📰 Notícia da quinzena</h3><p style="font-size:14px"><b>${esc(noticia.titulo)}</b><br>${esc(noticia.detalhe)}${noticia.link ? `<br><a href="${esc(noticia.link)}">${esc(noticia.fonte || 'fonte')}</a>` : ''}</p>` : ''}
    <p style="font-size:13px;color:#64748b;margin-top:20px">Pauta e apresentação no portal: <a href="https://novasp.netlify.app/">novasp.netlify.app</a> → Calendar → ${esc(c.pag)}.</p></div>`;
  return { assunto: `Pauta: ${c.titulo} — ${brD(iso(dia)).slice(0, 5)} às ${c.hora}`, html, itens: abertos.length };
}

// ATA (08/12/2026, Rodrigo): depois da reunião — decisões (sugestões aprovadas), o que foi tratado, ENCAMINHAMENTOS com responsável
// (os itens ➡️ gravados para a próxima ocorrência) e os números da reunião.
const proximaApos = (c, dia) => { let d = new Date(dia.getTime() + 864e5); for (let i = 0; i < 22 && !ehHoje(c, d); i++) d = new Date(d.getTime() + 864e5); return d; };
async function montarAta(rest, k, dia) {
  const c = REU[k], semana = iso(segunda(dia)), prox = proximaApos(c, dia), semProx = iso(segunda(prox));
  const [[ret], itens, sug] = await Promise.all([
    rest(`pauta_retratos?select=dados,gerado_em&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}`).then(r => r.json()),
    rest(`calendar_pauta?select=id,item,responsavel,status,data_reuniao,atualizado_em&reuniao=eq.${c.aba}&data_reuniao=lte.${semProx}&order=data_reuniao.asc,id.asc`).then(r => r.json()),
    rest(`pauta_sugestoes?select=tipo,titulo,detalhe,fonte,link&reuniao=eq.${c.aba}&data_reuniao=eq.${semana}&status=eq.aprovada&order=gravidade.desc,ordem.asc`).then(r => r.json()),
  ]);
  const L = Array.isArray(itens) ? itens : [], S = Array.isArray(sug) ? sug : [];
  const decisoesTit = new Set(S.map(x => x.titulo));   // sugestão aprovada vira item 📊/📰 da pauta: aparece só uma vez
  const ehEnc = i => /^➡️/.test(String(i.item || ''));
  const enc = L.filter(i => ehEnc(i) && i.data_reuniao === semProx);
  // tratados: itens da pauta desta reunião (até esta semana), sem os encaminhamentos novos; concluídos a partir do dia da reunião contam
  const diaIso = iso(dia);
  const tratados = L.filter(i => i.data_reuniao <= semana && !(ehEnc(i) && i.data_reuniao === semProx) && !(decisoesTit.has(String(i.item).replace(/^(📊|📰)\s*/u, ''))))
    .filter(i => !/conclu/i.test(i.status || '') || String(i.atualizado_em || '').slice(0, 10) >= diaIso);
  const decisoes = S.filter(s => s.tipo !== 'noticia'), noticia = S.find(s => s.tipo === 'noticia');
  const R = ret && ret.dados;
  const li = i => `<li>${esc(String(i.item).replace(/^(➡️|📊|📰)\s*/u, ''))}${i.responsavel ? ` <span style="color:#64748b">— ${esc(i.responsavel)}</span>` : ''}${/conclu/i.test(i.status || '') ? ' <span style="color:#047857">✓ concluído</span>' : i.status && !/pendente|não iniciado/i.test(i.status) ? ` <span style="color:#64748b">(${esc(i.status)})</span>` : ''}</li>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:720px">
    <p><b>Ata da ${esc(c.titulo)}</b> — ${esc(DIAS[dia.getUTCDay()])}, ${esc(brD(diaIso))}.<br><span style="color:#64748b">Participantes: ${esc(c.part.join(', '))}</span></p>
    <h3 style="margin:18px 0 4px">➡️ Encaminhamentos (${enc.length})</h3>
    ${enc.length ? `<table style="border-collapse:collapse;font-size:14px;width:100%"><tr style="background:#f8fafc;font-size:12px;color:#475569"><th style="padding:5px 7px;text-align:left">O quê</th><th style="padding:5px 7px;text-align:left">Responsável</th></tr>${enc.map(i => `<tr><td style="padding:6px 7px;border-bottom:1px solid #f1f5f9">${esc(String(i.item).replace(/^➡️\s*/u, ''))}</td><td style="padding:6px 7px;border-bottom:1px solid #f1f5f9;white-space:nowrap"><b>${esc(i.responsavel || '—')}</b></td></tr>`).join('')}</table>
      <p style="font-size:12px;color:#64748b">Já estão na pauta da próxima reunião: ${esc(DIAS[prox.getUTCDay()])}, ${esc(brD(iso(prox)))}.</p>` : '<p style="color:#64748b">Nenhum encaminhamento registrado.</p>'}
    ${decisoes.length ? `<h3 style="margin:18px 0 4px">✅ Pontos levados à reunião</h3><ul style="font-size:14px;line-height:1.5">${decisoes.map(s => `<li><b>${esc(s.titulo)}</b>${s.detalhe ? `<br><span style="color:#475569;font-size:13px">${esc(s.detalhe)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    <h3 style="margin:18px 0 4px">📋 Pauta (${tratados.length})</h3>
    ${tratados.length ? `<ol style="font-size:14px;line-height:1.5">${tratados.map(li).join('')}</ol>` : '<p style="color:#64748b">Sem itens.</p>'}
    ${noticia ? `<h3 style="margin:18px 0 4px">📰 Notícia da quinzena</h3><p style="font-size:14px"><b>${esc(noticia.titulo)}</b><br>${esc(noticia.detalhe)}${noticia.link ? `<br><a href="${esc(noticia.link)}">${esc(noticia.fonte || 'fonte')}</a>` : ''}</p>` : ''}
    ${R ? `<h3 style="margin:18px 0 4px">📊 Números apresentados</h3>${numerosHtml(R)}` : ''}
    <p style="font-size:13px;color:#64748b;margin-top:20px">Pauta e apresentação no portal: <a href="https://novasp.netlify.app/">novasp.netlify.app</a> → Calendar → ${esc(c.pag)}.</p></div>`;
  return { assunto: `Ata: ${c.titulo} — ${brD(diaIso).slice(0, 5)}`, html, itens: enc.length };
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

async function enviar({ rest, rk, k, dia, para, momento = 'antes', quem = '', ata = false }) {
  const e = await (ata ? montarAta : montar)(rest, k, dia);
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Portal Nova São Paulo <avisos@novasaopaulo.com.br>', to: para, subject: e.assunto, html: e.html }) });
  const txt = (await r.text()).slice(0, 300);
  await rest('pauta_envios', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ reuniao: REU[k].aba, data_reuniao: iso(segunda(dia)), momento, para, enviado_por: quem, resultado: (r.ok ? 'ok ' : 'erro ') + txt }) }).catch(() => {});
  return { ok: r.ok, status: r.status, resultado: txt };
}

module.exports = { REU, ORDEM, spHoje, ehHoje, iso, segunda, montar, montarAta, destinatarios, enviar };
exports.handler = async () => ({ statusCode: 404 });
module.exports.handler = exports.handler;
