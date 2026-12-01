// ════════════════════════════════════════════════════════
// PROCESSOS ADMINISTRATIVOS — Procon, Reclame Aqui, CRECI, Consumidor.gov e outros (02/12/2026)
// Tabelas processos_adm + processos_adm_andamentos (portal/sql/2026-12-02-processos-administrativos.sql), só o jurídico.
// O prazo de resposta entra no Controle de Prazos (tabela prazos, módulo 'administrativo', chave_automatica 'padm-<id>')
// e é concluído sozinho quando o processo fica respondido/encerrado.
// ════════════════════════════════════════════════════════
const PADM_ORGAOS = { procon: ['Procon', '#b91c1c'], reclame_aqui: ['Reclame Aqui', '#047857'], creci: ['CRECI', '#1d4ed8'], consumidor_gov: ['Consumidor.gov', '#7c3aed'], outro: ['Outro órgão', '#475569'] };
const PADM_STATUS = { aberto: ['badge-red', 'Aberto'], respondido: ['badge-blue', 'Respondido'], aguardando: ['badge-amber', 'Aguardando órgão'], audiencia: ['badge-amber', 'Audiência marcada'], encerrado: ['badge-green', 'Encerrado'] };
const PADM_RESULT = { '': '—', resolvido: 'Resolvido', nao_resolvido: 'Não resolvido', acordo: 'Acordo', arquivado: 'Arquivado', multa: 'Multa / penalidade', improcedente: 'Improcedente', outro: 'Outro' };
const PADM_PAPEL = { '': '—', inquilino: 'Inquilino', proprietario: 'Proprietário', comprador: 'Comprador', vendedor: 'Vendedor', candidato: 'Candidato a locação/compra', terceiro: 'Terceiro' };
const PADM_AREA = { '': '—', locacao: 'Locação', vendas: 'Vendas', administracao: 'Administração', outra: 'Outra' };
let _padm = [], _padmEdit = null, _padmUsuarios = [], _padmAnexos = [];
const padmEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const padmBr = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
const padmDias = s => s ? Math.ceil((new Date(s + 'T12:00:00') - new Date(new Date().toDateString() + ' 12:00')) / 864e5) : null;
const padmOpts = (obj, v) => Object.entries(obj).map(([k, l]) => `<option value="${k}" ${k === (v || '') ? 'selected' : ''}>${padmEsc(Array.isArray(l) ? l[0] || l[1] : l)}</option>`).join('');

async function carregarProcessosAdm() {
  const box = document.getElementById('padm-conteudo'); if (!box) return;
  if (!_padmUsuarios.length) _padmUsuarios = await db.get('usuarios', '?select=id,nome&ativo=eq.true&judicial=eq.true&order=nome.asc');
  _padm = await db.get('processos_adm', '?select=*,responsavel:usuarios(nome)&order=criado_em.desc&limit=1000');
  if (db.lastError && /processos_adm/.test(db.lastError)) { box.innerHTML = '<div class="card"><div class="card-body" style="color:#b91c1c">Falta rodar o SQL portal/sql/2026-12-02-processos-administrativos.sql.</div></div>'; return; }
  renderProcessosAdm();
}

function renderProcessosAdm() {
  const box = document.getElementById('padm-conteudo'); if (!box) return;
  const fo = document.getElementById('padm-f-orgao')?.value || '', fs = document.getElementById('padm-f-status')?.value ?? 'abertos', fb = (document.getElementById('padm-f-busca')?.value || '').toLowerCase();
  const abertos = _padm.filter(p => p.status !== 'encerrado');
  const venc = abertos.filter(p => p.status === 'aberto' && p.prazo_resposta && padmDias(p.prazo_resposta) < 0);
  const prox = abertos.filter(p => p.status === 'aberto' && p.prazo_resposta && padmDias(p.prazo_resposta) >= 0 && padmDias(p.prazo_resposta) <= 5);
  const ano = String(new Date().getFullYear()), encAno = _padm.filter(p => p.status === 'encerrado' && String(p.atualizado_em || '').startsWith(ano));
  const resolv = encAno.filter(p => ['resolvido', 'acordo', 'arquivado', 'improcedente'].includes(p.resultado)).length;
  const porOrgao = {}; abertos.forEach(p => { porOrgao[p.orgao] = (porOrgao[p.orgao] || 0) + 1; });
  let L = _padm.filter(p => (!fo || p.orgao === fo) && (fs === 'abertos' ? p.status !== 'encerrado' : !fs || p.status === fs)
    && (!fb || [p.numero, p.reclamante, p.assunto, p.contrato, p.imovel, p.corretor, p.orgao_nome].join(' ').toLowerCase().includes(fb)));
  L.sort((a, b) => (a.status === 'encerrado') - (b.status === 'encerrado') || String(a.prazo_resposta || '9999').localeCompare(String(b.prazo_resposta || '9999')));
  const kpi = (lb, v, cor, sub) => `<div class="card" style="padding:12px 14px"><div class="text-xs text-gray">${lb}</div><div class="font-semibold" style="font-size:22px;color:${cor}">${v}</div>${sub ? `<div class="text-xs text-gray">${sub}</div>` : ''}</div>`;
  box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px">
      ${kpi('Em aberto', abertos.length, '#0f172a', Object.entries(porOrgao).map(([k, n]) => `${(PADM_ORGAOS[k] || [k])[0]} ${n}`).join(' · ') || '—')}
      ${kpi('Prazo de resposta vencido', venc.length, venc.length ? 'var(--red)' : 'var(--green)')}
      ${kpi('Prazo nos próximos 5 dias', prox.length, prox.length ? 'var(--amber)' : 'var(--green)')}
      ${kpi('Encerrados em ' + ano, encAno.length, 'var(--blue-700,#1d4ed8)', encAno.length ? `${Math.round(resolv * 100 / encAno.length)}% resolvidos/arquivados` : '')}</div>
    <div class="card" style="padding:12px 14px;margin-bottom:14px"><div class="flex gap-2" style="flex-wrap:wrap">
      <select id="padm-f-orgao" onchange="renderProcessosAdm()" style="padding:8px 12px;border:1.5px solid var(--gray-200);border-radius:var(--radius-sm);font-size:13px"><option value="">Todos os órgãos</option>${Object.entries(PADM_ORGAOS).map(([k, v]) => `<option value="${k}" ${k === fo ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
      <select id="padm-f-status" onchange="renderProcessosAdm()" style="padding:8px 12px;border:1.5px solid var(--gray-200);border-radius:var(--radius-sm);font-size:13px">
        <option value="abertos" ${fs === 'abertos' ? 'selected' : ''}>Em andamento</option><option value="" ${fs === '' ? 'selected' : ''}>Todos</option>${Object.entries(PADM_STATUS).map(([k, v]) => `<option value="${k}" ${k === fs ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>
      <input id="padm-f-busca" placeholder="Buscar nº, reclamante, contrato, imóvel, corretor…" value="${padmEsc(fb)}" oninput="clearTimeout(window._padmT);window._padmT=setTimeout(renderProcessosAdm,250)" style="flex:1;min-width:220px;padding:8px 12px;border:1.5px solid var(--gray-200);border-radius:var(--radius-sm);font-size:13px"></div></div>
    <div class="card"><table style="width:100%;border-collapse:collapse"><thead><tr style="background:var(--gray-50)">
      ${['Órgão / nº', 'Reclamante', 'Assunto', 'Prazo de resposta', 'Situação', 'Responsável', ''].map(h => `<th style="padding:8px;text-align:left;font-size:11px;color:var(--gray-500)">${h}</th>`).join('')}</tr></thead><tbody>
    ${L.length ? L.map(p => { const o = PADM_ORGAOS[p.orgao] || ['—', '#475569'], st = PADM_STATUS[p.status] || ['badge-gray', p.status], d = padmDias(p.prazo_resposta);
      const prazo = !p.prazo_resposta ? '—' : `${padmBr(p.prazo_resposta)}${p.status === 'aberto' ? `<br><span class="badge ${d < 0 ? 'badge-red' : d <= 5 ? 'badge-amber' : 'badge-blue'}" style="font-size:10px">${d < 0 ? 'vencido' : d === 0 ? 'hoje' : d + ' dia(s)'}</span>` : ''}`;
      return `<tr style="border-bottom:1px solid var(--gray-100);cursor:pointer;${p.status === 'encerrado' ? 'opacity:.6' : ''}" onclick="abrirProcessoAdm(${p.id})">
        <td style="padding:10px 8px"><span style="font-weight:700;color:${o[1]}">${padmEsc(o[0])}</span>${p.orgao_nome ? `<div class="text-xs text-gray">${padmEsc(p.orgao_nome)}</div>` : ''}<div class="text-xs text-gray">${padmEsc(p.numero || 's/ nº')}</div></td>
        <td style="padding:10px 8px;font-size:13px">${padmEsc(p.reclamante || '—')}<div class="text-xs text-gray">${padmEsc(PADM_PAPEL[p.papel] || '')}${p.contrato ? ' · contrato ' + padmEsc(p.contrato) : ''}</div></td>
        <td style="padding:10px 8px;font-size:13px">${padmEsc((p.assunto || '').slice(0, 70))}<div class="text-xs text-gray">${padmEsc(PADM_AREA[p.area] || '')}</div></td>
        <td style="padding:10px 8px;font-size:13px">${prazo}</td>
        <td style="padding:10px 8px"><span class="badge ${st[0]}">${st[1]}</span>${p.resultado ? `<div class="text-xs text-gray">${padmEsc(PADM_RESULT[p.resultado] || p.resultado)}</div>` : ''}</td>
        <td style="padding:10px 8px;font-size:12px">${padmEsc((p.responsavel && p.responsavel.nome) || '—')}</td>
        <td style="padding:10px 8px;text-align:right">${p.link ? `<a href="${padmEsc(p.link)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Abrir no órgão">↗</a>` : ''}</td></tr>`; }).join('')
      : '<tr><td colspan="7" class="text-gray" style="text-align:center;padding:32px">Nenhum processo administrativo neste filtro.</td></tr>'}</tbody></table></div>`;
}

// ── janela de cadastro / edição (montada uma vez) ──
function _padmModal() {
  if (document.getElementById('modal-padm')) return;
  const campo = (lb, html, full) => `<div class="form-group"${full ? ' style="grid-column:1/-1"' : ''}><label>${lb}</label>${html}</div>`;
  const d = document.createElement('div');
  d.className = 'modal-overlay'; d.id = 'modal-padm';
  d.innerHTML = `<div class="modal" style="width:760px;max-height:92vh;overflow:auto"><div class="modal-header"><div class="modal-title" id="padm-titulo">+ Processo administrativo</div>
      <button class="modal-close" onclick="closeModal('modal-padm')">×</button></div>
    <div class="modal-body">
      <div style="border:1.5px dashed var(--gray-200);border-radius:10px;padding:12px 14px;margin-bottom:14px;background:var(--gray-50)">
        <div class="font-semibold" style="margin-bottom:6px">📎 Subir a reclamação e preencher automático</div>
        <div class="text-xs text-gray" style="margin-bottom:8px">PDF da notificação do Procon/CRECI, print ou foto da reclamação do Reclame Aqui. Se preferir, cole o texto (ou o link) abaixo. A IA lê e preenche o formulário; confira antes de salvar.</div>
        <div class="flex gap-2" style="flex-wrap:wrap;align-items:center"><input type="file" id="padm-arquivo" accept="application/pdf,image/*">
          <button class="btn btn-primary" id="padm-ler-btn" onclick="lerReclamacaoAdm()">✨ Ler com IA</button></div>
        <textarea id="padm-texto" rows="2" placeholder="(opcional) cole aqui o texto ou o link da reclamação" style="width:100%;margin-top:8px"></textarea>
        <div id="padm-ler-status" class="text-xs" style="margin-top:6px"></div>
        <div id="padm-anexos" class="text-xs" style="margin-top:6px"></div></div>
      <div class="grid-2">
      ${campo('Órgão *', `<select id="padm-orgao">${padmOpts(Object.fromEntries(Object.entries(PADM_ORGAOS).map(([k, v]) => [k, v[0]])))}</select>`)}
      ${campo('Qual (se outro) / detalhe', '<input id="padm-orgao-nome" placeholder="ex.: Procon-SP, Prefeitura, Defensoria">')}
      ${campo('Nº / protocolo', '<input id="padm-numero">')}
      ${campo('Link (Reclame Aqui, Consumidor.gov…)', '<input id="padm-link" placeholder="https://…">')}
      ${campo('Reclamante *', '<input id="padm-reclamante">')}
      ${campo('Quem é', `<select id="padm-papel">${padmOpts(PADM_PAPEL)}</select>`)}
      ${campo('Área', `<select id="padm-area">${padmOpts(PADM_AREA)}</select>`)}
      ${campo('Contrato (Imoview/Guess)', '<input id="padm-contrato">')}
      ${campo('Imóvel', '<input id="padm-imovel" placeholder="endereço ou referência">')}
      ${campo('Corretor / colaborador envolvido', '<input id="padm-corretor">')}
      ${campo('Assunto *', '<input id="padm-assunto" placeholder="ex.: devolução de caução, cobrança indevida, conduta do corretor">', true)}
      ${campo('Descrição', '<textarea id="padm-descricao" rows="3"></textarea>', true)}
      ${campo('Data da reclamação', '<input type="date" id="padm-abertura">')}
      ${campo('Recebemos em', '<input type="date" id="padm-ciencia">')}
      ${campo('Prazo de resposta', '<input type="date" id="padm-prazo">')}
      ${campo('Responsável', '<select id="padm-resp"></select>')}
      ${campo('Situação', `<select id="padm-status">${Object.entries(PADM_STATUS).map(([k, v]) => `<option value="${k}">${v[1]}</option>`).join('')}</select>`)}
      ${campo('Resultado', `<select id="padm-resultado">${padmOpts(PADM_RESULT)}</select>`)}
      ${campo('Valor pedido (R$)', '<input id="padm-vpedido" placeholder="0,00">')}
      ${campo('Valor do acordo (R$)', '<input id="padm-vacordo" placeholder="0,00">')}
      ${campo('Avaliação / decisão do órgão', '<input id="padm-avaliacao" placeholder="ex.: nota 8 no Reclame Aqui; arquivado pelo CRECI">', true)}
    </div>
    <div id="padm-andamentos-box" style="margin-top:14px"></div></div>
    <div class="modal-footer" style="display:flex;justify-content:space-between;gap:8px">
      <button class="btn btn-outline" id="padm-excluir" style="color:var(--red)" onclick="excluirProcessoAdm()">Excluir</button>
      <span><button class="btn btn-outline" onclick="closeModal('modal-padm')">Cancelar</button> <button class="btn btn-primary" onclick="salvarProcessoAdm()">Salvar</button></span></div></div>`;
  document.body.appendChild(d);
}
const _padmIds = { orgao: 'padm-orgao', orgao_nome: 'padm-orgao-nome', numero: 'padm-numero', link: 'padm-link', reclamante: 'padm-reclamante', papel: 'padm-papel', area: 'padm-area',
  contrato: 'padm-contrato', imovel: 'padm-imovel', corretor: 'padm-corretor', assunto: 'padm-assunto', descricao: 'padm-descricao', data_abertura: 'padm-abertura', data_ciencia: 'padm-ciencia',
  prazo_resposta: 'padm-prazo', responsavel_id: 'padm-resp', status: 'padm-status', resultado: 'padm-resultado', avaliacao: 'padm-avaliacao' };
function abrirNovoProcessoAdm() { _padmEdit = null; _padmPreencher({ orgao: 'procon', status: 'aberto', responsavel_id: currentUser && currentUser.id }); }
async function abrirProcessoAdm(id) {
  const [p] = await db.get('processos_adm', `?id=eq.${id}&select=*`); if (!p) { showToast('⚠️ Processo não encontrado.'); return; }
  _padmEdit = id; _padmPreencher(p);
  const and = await db.get('processos_adm_andamentos', `?processo_adm_id=eq.${id}&order=data.desc,id.desc`);
  document.getElementById('padm-andamentos-box').innerHTML = `<div class="font-semibold" style="margin-bottom:6px">Andamentos</div>
    <div class="flex gap-2" style="margin-bottom:8px"><input type="date" id="padm-and-data" value="${new Date().toISOString().slice(0, 10)}" style="max-width:150px">
      <input id="padm-and-txt" placeholder="ex.: resposta enviada pelo portal do Procon; audiência marcada para…" style="flex:1"><button class="btn btn-outline" onclick="addAndamentoAdm()">Adicionar</button></div>
    ${(and || []).length ? `<div>${and.map(a => `<div style="border-left:3px solid var(--gray-200);padding:4px 10px;margin-bottom:6px"><div class="text-xs text-gray">${padmBr(a.data)} · ${padmEsc(a.autor)}</div><div style="font-size:13px">${padmEsc(a.descricao)}</div></div>`).join('')}</div>` : '<div class="text-xs text-gray">Nenhum andamento ainda.</div>'}`;
}
function _padmPreencher(p) {
  _padmModal();
  document.getElementById('padm-titulo').textContent = _padmEdit ? '✏️ Processo administrativo' : '+ Processo administrativo';
  document.getElementById('padm-resp').innerHTML = '<option value="">—</option>' + _padmUsuarios.map(u => `<option value="${u.id}">${padmEsc(u.nome)}</option>`).join('');
  Object.entries(_padmIds).forEach(([k, id]) => { const el = document.getElementById(id); if (el) el.value = p[k] == null ? '' : p[k]; });
  const fmt = v => v == null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  document.getElementById('padm-vpedido').value = fmt(p.valor_pedido); document.getElementById('padm-vacordo').value = fmt(p.valor_acordo);
  document.getElementById('padm-excluir').style.visibility = _padmEdit ? 'visible' : 'hidden';
  _padmAnexos = Array.isArray(p.anexos) ? p.anexos.slice() : []; _padmListarAnexos();
  ['padm-arquivo', 'padm-texto'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('padm-ler-status').textContent = '';
  if (!_padmEdit) document.getElementById('padm-andamentos-box').innerHTML = '<div class="text-xs text-gray">Os andamentos ficam disponíveis depois de salvar.</div>';
  openModal('modal-padm');
}
const _padmNum = v => { const n = parseFloat(String(v || '').replace(/\./g, '').replace(',', '.')); return isNaN(n) ? null : n; };
async function salvarProcessoAdm() {
  const g = id => (document.getElementById(id)?.value || '').trim();
  const payload = {}; Object.entries(_padmIds).forEach(([k, id]) => { payload[k] = g(id); });
  ['data_abertura', 'data_ciencia', 'prazo_resposta', 'responsavel_id'].forEach(k => { if (!payload[k]) payload[k] = null; });
  payload.valor_pedido = _padmNum(g('padm-vpedido')); payload.valor_acordo = _padmNum(g('padm-vacordo')); payload.atualizado_em = new Date().toISOString();
  payload.anexos = _padmAnexos;
  if (!payload.reclamante || !payload.assunto) { showToast('⚠️ Preencha reclamante e assunto.'); return; }
  if (payload.orgao === 'outro' && !payload.orgao_nome) { showToast('⚠️ Diga qual é o órgão.'); return; }
  let id = _padmEdit;
  if (id) { const r = await db.update('processos_adm', id, payload); if (!r) { showToast('⚠️ Erro ao salvar: ' + (db.lastError || '')); return; } }
  else { payload.criado_por = currentUser && currentUser.id || null; const r = await db.insert('processos_adm', payload); if (!r || !r[0]) { showToast('⚠️ Erro ao salvar: ' + (db.lastError || '')); return; } id = r[0].id; }
  await _padmPrazo(id, payload);
  showToast('✅ Processo salvo.'); closeModal('modal-padm'); _padmEdit = null; carregarProcessosAdm();
}
// prazo de resposta ↔ Controle de Prazos (mesma chave = não duplica; respondido/encerrado = concluído)
async function _padmPrazo(id, p) {
  const chave = 'padm-' + id;
  const [ja] = await db.get('prazos', `?chave_automatica=eq.${chave}&select=id,concluido`);
  const concluido = ['respondido', 'encerrado'].includes(p.status);
  if (!p.prazo_resposta) { if (ja && !ja.concluido) await db.update('prazos', ja.id, { concluido: true, concluido_em: new Date().toISOString().slice(0, 10) }); return; }
  const org = (PADM_ORGAOS[p.orgao] || ['Órgão'])[0] + (p.orgao_nome ? ' (' + p.orgao_nome + ')' : '');
  const dados = { tipo: 'Resposta a processo administrativo', modulo: 'administrativo', referencia: `${org}${p.numero ? ' nº ' + p.numero : ''} — ${p.reclamante}`.slice(0, 200),
    vencimento: p.prazo_resposta, responsavel_id: p.responsavel_id || null, concluido, concluido_em: concluido ? new Date().toISOString().slice(0, 10) : null,
    observacoes: (p.assunto || '').slice(0, 300) };
  if (ja) await db.update('prazos', ja.id, dados);
  else if (!concluido) await db.insert('prazos', { ...dados, origem: 'processo_adm', chave_automatica: chave });
}
async function addAndamentoAdm() {
  const txt = (document.getElementById('padm-and-txt').value || '').trim(); if (!txt || !_padmEdit) return;
  const r = await db.insert('processos_adm_andamentos', { processo_adm_id: _padmEdit, data: document.getElementById('padm-and-data').value || new Date().toISOString().slice(0, 10), descricao: txt, autor: (currentUser && currentUser.short) || '' });
  if (!r) { showToast('⚠️ Erro: ' + (db.lastError || '')); return; }
  await db.update('processos_adm', _padmEdit, { atualizado_em: new Date().toISOString() });
  abrirProcessoAdm(_padmEdit);
}
async function excluirProcessoAdm() {
  if (!_padmEdit || !confirm('Excluir este processo administrativo e os andamentos? Não dá para desfazer.')) return;
  const id = _padmEdit;
  const [pz] = await db.get('prazos', `?chave_automatica=eq.padm-${id}&select=id`);
  if (pz) await db.delete('prazos', pz.id);
  if (await db.delete('processos_adm', id)) { showToast('🗑️ Excluído.'); closeModal('modal-padm'); _padmEdit = null; carregarProcessosAdm(); }
  else showToast('⚠️ Erro ao excluir.');
}

// ── arquivo da reclamação + leitura com IA (02/12/2026) ──
// sobe no bucket privado 'processos-adm' e chama a função de fundo padm-extrair-background, que devolve os campos em ia_jobs
function _padmListarAnexos() {
  const el = document.getElementById('padm-anexos'); if (!el) return;
  el.innerHTML = _padmAnexos.length ? 'Arquivos: ' + _padmAnexos.map((a, i) => `<a href="#" onclick="abrirAnexoAdm(${i});return false">📄 ${padmEsc(a.nome)}</a>`).join(' · ') : '';
}
async function abrirAnexoAdm(i) {
  const a = _padmAnexos[i]; if (!a) return;
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/processos-adm/${a.caminho}`, { method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: DB_HEADERS.Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 300 }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.signedURL) { showToast('⚠️ Não consegui abrir o arquivo.'); return; }
  window.open(`${SUPABASE_URL}/storage/v1${j.signedURL}`, '_blank');
}
async function lerReclamacaoAdm() {
  const st = document.getElementById('padm-ler-status'), btn = document.getElementById('padm-ler-btn');
  const f = document.getElementById('padm-arquivo').files[0], texto = (document.getElementById('padm-texto').value || '').trim();
  if (!f && !texto) { st.textContent = 'Escolha o arquivo ou cole o texto/link.'; return; }
  if (f && f.size > 20 * 1048576) { st.textContent = 'Arquivo maior que 20 MB.'; return; }
  btn.disabled = true; st.style.color = ''; let caminho = '', mime = '';
  try {
    if (f) {
      st.textContent = 'Enviando o arquivo…';
      mime = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'image/jpeg');
      const seguro = f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '-').slice(-80);
      caminho = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${seguro}`;
      const up = await fetch(`${SUPABASE_URL}/storage/v1/object/processos-adm/${caminho}`, { method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: DB_HEADERS.Authorization, 'Content-Type': mime, 'x-upsert': 'false' }, body: f });
      if (!up.ok) throw new Error('não consegui guardar o arquivo (' + up.status + '). Falta rodar o SQL 2026-12-02b?');
      _padmAnexos.push({ nome: f.name, caminho, tipo: mime, em: new Date().toISOString() }); _padmListarAnexos();
    }
    st.textContent = '✨ Lendo a reclamação com IA… (até 1 minuto)';
    const job = 'job-padm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    await fetch('/.netlify/functions/padm-extrair-background', { method: 'POST', headers: { Authorization: DB_HEADERS.Authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: job, caminho, mime, texto }) });
    let res = null;
    for (let i = 0; i < 120 && !res; i++) {
      await new Promise(r => setTimeout(r, 1500));
      let js = await db.get('ia_jobs', `?job_id=eq.${job}&select=status,resultado,erro&limit=1`);
      if ((!js || !js.length) && db.lastError) { const r = await fetch(`/.netlify/functions/ia-job-status?job_id=${encodeURIComponent(job)}`); if (r.ok) js = await r.json(); }
      if (js && js[0] && js[0].status !== 'gerando') res = js[0];
    }
    if (!res) throw new Error('a leitura demorou demais; tente de novo');
    if (res.status === 'erro') throw new Error(res.erro || 'erro na leitura');
    const d = JSON.parse(res.resultado || '{}');
    const set = (id, v) => { const el = document.getElementById(id); if (el && v != null && String(v).trim() !== '') el.value = v; };
    Object.entries(_padmIds).forEach(([k, id]) => { if (k !== 'responsavel_id' && k !== 'status' && k !== 'resultado') set(id, d[k]); });
    if (d.valor_pedido) set('padm-vpedido', Number(d.valor_pedido).toLocaleString('pt-BR', { minimumFractionDigits: 2 }));
    st.style.color = 'var(--green)';
    st.textContent = '✅ Formulário preenchido. Confira os campos antes de salvar.' + (d.observacao ? ' ⚠️ ' + d.observacao : '');
  } catch (e) { st.style.color = 'var(--red)'; st.textContent = '⚠️ ' + e.message; }
  finally { btn.disabled = false; }
}
