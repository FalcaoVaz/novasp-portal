// ════════════════════════════════════════════════════════
// INTIMAÇÕES — Domicílio Judicial Eletrônico do CNJ (08/12/2026)
// Lista as citações/intimações da NovaSP que o CNJ manda para o Domicílio (busca automática 5x por dia: função dje-sync).
// Listar NÃO dá ciência. "Abrir inteiro teor" REGISTRA A CIÊNCIA no CNJ e começa o prazo — por isso pede confirmação.
// Tabelas dje_config / dje_comunicacoes (portal/sql/2026-12-08-domicilio-eletronico.sql); funções dje.js, dje-sync.js.
// ════════════════════════════════════════════════════════
let _dje = [], _djeStatus = null;
const djeEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const djeData = (s, hora) => { if (!s) return '—'; const d = new Date(s); if (isNaN(d)) return djeEsc(s); return d.toLocaleString('pt-BR', hora ? { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' } : { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }); };
const djeDias = s => { if (!s) return null; const d = new Date(s); return isNaN(d) ? null : Math.ceil((d - Date.now()) / 864e5); };
const DJE_TIPO = { CITACAO: ['Citação', '#b91c1c'], INTIMACAO: ['Intimação', '#1d4ed8'], NOTIFICACAO: ['Notificação', '#7c3aed'], VISTA: ['Vista', '#475569'], IPTA: ['IPTA', '#475569'] };
const DJE_STATUS = { EM_CURSO: ['badge-red', 'Aguardando ciência'], INTEIRO_TEOR_OBTIDO: ['badge-blue', 'Aberta (ciência registrada)'], CIENTE: ['badge-green', 'Ciente'],
  CIENCIA_AUTOMATICA: ['badge-amber', 'Ciência automática'], CANCELADA: ['badge-gray', 'Cancelada pelo tribunal'] };
const djeCnj = n => { const d = String(n || '').replace(/\D/g, ''); return d.length === 20 ? `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d[13]}.${d.slice(14, 16)}.${d.slice(16)}` : (n || '—'); };

async function djeFn(body) {
  const r = await fetch('/.netlify/functions/dje', { method: 'POST', headers: { Authorization: DB_HEADERS.Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.erro || ('HTTP ' + r.status));
  return j;
}

async function carregarIntimacoes() {
  const box = document.getElementById('dje-conteudo'); if (!box) return;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/dje_status`, { method: 'POST', headers: DB_HEADERS, body: '{}' });
    _djeStatus = r.ok ? await r.json() : null;
  } catch (e) { _djeStatus = null; }
  _dje = await db.get('dje_comunicacoes', '?select=*&order=data_comunicacao.desc&limit=500') || [];
  if (db.lastError && /dje_comunicacoes/.test(db.lastError)) { box.innerHTML = '<div class="card"><div class="card-body" style="color:#b91c1c">Falta rodar o SQL portal/sql/2026-12-08-domicilio-eletronico.sql.</div></div>'; return; }
  renderIntimacoes(); djeAtualizarBadge();
}

const DJE_IN = 'padding:8px 12px;border:1.5px solid var(--gray-200);border-radius:var(--radius-sm);font-size:13px';
function djeFiltradas() {
  const fs = document.getElementById('dje-f-status')?.value ?? 'pendentes', fb = (document.getElementById('dje-f-busca')?.value || '').toLowerCase();
  return _dje.filter(c => (fs === 'pendentes' ? (!c.tratada && c.status !== 'CANCELADA') : fs === 'aguardando' ? c.status === 'EM_CURSO' : fs === 'tratadas' ? c.tratada : true)
    && (!fb || [c.numero_processo, djeCnj(c.numero_processo), c.tribunal, c.vara, c.classe, c.assunto, c.autores, c.reus, c.obs].join(' ').toLowerCase().includes(fb)));
}
function djeLinhas(L) {
  const td = 'padding:9px 8px';
  if (!L.length) return `<tr><td colspan="8" class="text-gray" style="padding:20px;text-align:center">${(_djeStatus || {}).configurado ? 'Nenhuma comunicação neste filtro.' : 'As comunicações aparecem aqui depois que a credencial for cadastrada.'}</td></tr>`;
  return L.map(c => {
    const t = DJE_TIPO[c.tipo] || [c.tipo || '—', '#475569'], s = DJE_STATUS[c.status] || ['badge-gray', c.status || '—'], d = djeDias(c.data_final_ciencia);
    const corPrazo = c.status === 'EM_CURSO' && d != null ? (d <= 1 ? '#b91c1c' : d <= 3 ? '#b45309' : '#0f172a') : '#64748b';
    const aud = c.audiencia && c.audiencia.data ? `<div class="text-xs" style="color:#7c3aed">📅 audiência ${djeEsc(c.audiencia.data)} ${djeEsc(c.audiencia.hora || '')} ${djeEsc((c.audiencia.formato || '').toLowerCase())}</div>` : '';
    const n = djeEsc(c.numero_comunicacao);
    return `<tr style="border-top:1px solid var(--gray-100);vertical-align:top;${c.tratada ? 'opacity:.6' : ''}">
      <td style="${td}">${djeData(c.data_comunicacao)}</td>
      <td style="${td}"><b style="color:${t[1]}">${t[0]}</b>${c.tipo_intimacao ? `<div class="text-xs text-gray">${djeEsc(c.tipo_intimacao.replace(/_/g, ' ').toLowerCase())}</div>` : ''}${c.urgente && /^(s|sim|true)$/i.test(c.urgente) ? '<div class="text-xs" style="color:#b91c1c;font-weight:700">URGENTE</div>' : ''}</td>
      <td style="${td};white-space:nowrap">${djeEsc(djeCnj(c.numero_processo))}<div class="text-xs text-gray">${djeEsc(c.classe || '')}</div>${c.segredo ? '<div class="text-xs" style="color:#b45309">segredo de justiça</div>' : ''}</td>
      <td style="${td};max-width:260px">${c.autores ? `<div class="text-xs"><b>Autor:</b> ${djeEsc(c.autores)}</div>` : ''}${c.reus ? `<div class="text-xs"><b>Réu:</b> ${djeEsc(c.reus)}</div>` : ''}${c.assunto ? `<div class="text-xs text-gray">${djeEsc(c.assunto)}</div>` : ''}${aud}</td>
      <td style="${td}">${djeEsc(c.tribunal || '')}<div class="text-xs text-gray">${djeEsc([c.vara, c.instancia && c.instancia.replace('_', ' ').toLowerCase()].filter(Boolean).join(' · '))}</div></td>
      <td style="${td};color:${corPrazo};font-weight:${c.status === 'EM_CURSO' ? 700 : 400}">${djeData(c.data_final_ciencia)}${c.status === 'EM_CURSO' && d != null ? `<div class="text-xs">${d < 0 ? 'vencida' : d === 0 ? 'hoje' : d + ' dia(s)'}</div>` : ''}</td>
      <td style="${td}"><span class="badge ${s[0]}">${s[1]}</span>${c.data_ciente ? `<div class="text-xs text-gray">${djeData(c.data_ciente, true)}${c.quem_ciente ? ' · ' + djeEsc(c.quem_ciente) : ''}</div>` : ''}${c.aberto_por ? `<div class="text-xs text-gray">aberta por ${djeEsc(c.aberto_por.split('@')[0])}</div>` : ''}</td>
      <td style="${td};white-space:nowrap">${c.status === 'CANCELADA' ? '' : `<button class="btn btn-sm ${c.inteiro_teor ? 'btn-outline' : 'btn-primary'}" onclick="abrirInteiroTeor('${n}', this)">${c.inteiro_teor ? 'Ver documentos' : 'Abrir inteiro teor'}</button> `}<button class="btn btn-sm btn-outline" onclick="tratarIntimacao('${n}')">${c.tratada ? 'Reabrir' : 'Tratada ✓'}</button>
        ${c.obs ? `<div class="text-xs text-gray" style="white-space:normal;max-width:220px;margin-top:4px">📝 ${djeEsc(c.obs)}</div>` : ''}</td></tr>`;
  }).join('');
}
function renderIntimacoes(soTabela) {
  const box = document.getElementById('dje-conteudo'); if (!box) return;
  const tb = document.getElementById('dje-tbody');
  if (soTabela && tb) { tb.innerHTML = djeLinhas(djeFiltradas()); return; }
  const st = _djeStatus || {};
  const aguardando = _dje.filter(c => c.status === 'EM_CURSO');
  const semTratar = _dje.filter(c => !c.tratada && c.status !== 'CANCELADA');
  const vencendo = aguardando.filter(c => { const d = djeDias(c.data_final_ciencia); return d != null && d <= 3; });
  const citacoes = aguardando.filter(c => c.tipo === 'CITACAO');
  const fs = document.getElementById('dje-f-status')?.value ?? 'pendentes', fb = document.getElementById('dje-f-busca')?.value || '';
  const kpi = (lb, v, cor, sub) => `<div class="card" style="padding:12px 14px"><div class="text-xs text-gray">${lb}</div><div class="font-semibold" style="font-size:22px;color:${cor}">${v}</div>${sub ? `<div class="text-xs text-gray">${sub}</div>` : ''}</div>`;
  const conf = !st.configurado
    ? `<div class="card" style="margin-bottom:14px;border-left:4px solid #b45309"><div class="card-body" style="font-size:13px">
        <b>Ainda não ligado ao Domicílio Judicial Eletrônico.</b> Falta cadastrar a credencial da API (gerada no site do Domicílio por quem tem o certificado da NovaSP).
        Ela é colada no portal: <b>Financeiro → Notas dos locadores → Certificado e configuração</b>, no quadro "Domicílio Judicial Eletrônico".</div></div>`
    : `<div class="text-xs text-gray" style="margin-bottom:10px">Ligado ao Domicílio do CNJ${st.tenant_nome ? ' (' + djeEsc(st.tenant_nome) + ')' : ''} · última busca ${djeData(st.ultimo_sync, true)} · busca automática 5x por dia
        ${st.ultimo_erro ? `<span style="color:#b91c1c"> · último erro: ${djeEsc(st.ultimo_erro)}</span>` : ''}</div>`;
  box.innerHTML = conf + `
    <div class="card" style="margin-bottom:14px;background:#fffbeb;border:1px solid #fde68a"><div class="card-body" style="font-size:12.5px;color:#92400e">
      ⚠️ <b>Abrir o inteiro teor registra a ciência no processo e começa a contar o prazo.</b> A lista abaixo mostra só os dados do aviso, que não contam como ciência.
      Se ninguém abrir, o CNJ registra a ciência automática ao fim do prazo de leitura (coluna "Ciência até").</div></div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px">
      ${kpi('Aguardando ciência', aguardando.length, aguardando.length ? '#b91c1c' : '#0f172a', citacoes.length ? `${citacoes.length} citação(ões)` : '')}
      ${kpi('Ciência vence em até 3 dias', vencendo.length, vencendo.length ? '#b91c1c' : '#0f172a')}
      ${kpi('Sem tratar', semTratar.length, '#0f172a', 'falta marcar como tratada')}
      ${kpi('Total recebido', _dje.length, '#0f172a', _dje.length ? 'desde ' + djeData(_dje[_dje.length - 1].data_comunicacao) : '')}
    </div>
    <div class="flex gap-2" style="margin-bottom:10px;flex-wrap:wrap;align-items:center">
      <select id="dje-f-status" style="${DJE_IN}" onchange="renderIntimacoes(true)">
        ${[['pendentes', 'Pendentes (sem tratar)'], ['aguardando', 'Aguardando ciência'], ['tratadas', 'Tratadas'], ['', 'Todas']].map(([v, l]) => `<option value="${v}" ${v === fs ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <input id="dje-f-busca" style="flex:1;min-width:220px;max-width:360px;${DJE_IN}" placeholder="Buscar processo, parte, vara…" value="${djeEsc(fb)}" oninput="clearTimeout(window._djeT);window._djeT=setTimeout(()=>renderIntimacoes(true),250)">
      ${st.configurado ? `<button class="btn btn-outline" style="margin-left:auto" onclick="buscarIntimacoesAgora(this)">Buscar agora</button>` : ''}
    </div>
    <div class="card"><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12.5px">
      <thead><tr style="background:var(--gray-50)">${['Recebida', 'Tipo', 'Processo', 'Partes', 'Origem', 'Ciência até', 'Situação', ''].map(h => `<th style="padding:8px;text-align:left;font-size:11px;color:var(--gray-500)">${h}</th>`).join('')}</tr></thead>
      <tbody id="dje-tbody">${djeLinhas(djeFiltradas())}</tbody>
    </table></div></div>`;
}

async function buscarIntimacoesAgora(btn) {
  btn.disabled = true; btn.textContent = 'Buscando no CNJ…';
  try { const j = await djeFn({ acao: 'sincronizar' }); showToast(`✅ Busca feita: ${j.comunicacoes} comunicação(ões) nos últimos 14 dias.`); await carregarIntimacoes(); }
  catch (e) { showToast('⚠️ Não buscou: ' + e.message); btn.disabled = false; btn.textContent = 'Buscar agora'; }
}

async function abrirInteiroTeor(numero, btn) {
  const c = _dje.find(x => x.numero_comunicacao === numero); if (!c) return;
  if (!c.inteiro_teor) {
    const t = (DJE_TIPO[c.tipo] || [c.tipo])[0];
    if (!confirm(`ATENÇÃO: abrir o inteiro teor REGISTRA A CIÊNCIA desta ${String(t).toLowerCase()} no CNJ, em nome da NovaSP, e o prazo do processo começa a contar.\n\nProcesso ${djeCnj(c.numero_processo)}\n\nAbrir agora?`)) return;
  }
  btn.disabled = true; const txt = btn.textContent; btn.textContent = 'Abrindo…';
  try {
    const j = await djeFn({ acao: 'inteiro-teor', numero });
    const links = [...(j.inteiro_teor.linksDocumentos || []), ...(j.inteiro_teor.linksDocumentosAdicionais || [])];
    if (!links.length) showToast('⚠️ O CNJ registrou a abertura, mas não mandou documentos. Veja no site do Domicílio.');
    else links.forEach((u, i) => { if (/^https:\/\//.test(u)) setTimeout(() => window.open(u, '_blank', 'noopener'), i * 300); });
    if (!j.jaAberta) showToast('✅ Ciência registrada. Lance o prazo no Controle de Prazos.');
    await carregarIntimacoes();
  } catch (e) { showToast('⚠️ Não abriu: ' + e.message); btn.disabled = false; btn.textContent = txt; }
}

async function tratarIntimacao(numero) {
  const c = _dje.find(x => x.numero_comunicacao === numero); if (!c) return;
  let obs = c.obs || '';
  if (!c.tratada) { const o = prompt('Observação (opcional) — ex.: prazo lançado, petição protocolada, responsável:', obs); if (o === null) return; obs = o.trim(); }
  const patch = c.tratada ? { tratada: false, tratada_por: null, tratada_em: null } : { tratada: true, tratada_por: (currentUser && currentUser.nome) || null, tratada_em: new Date().toISOString(), obs: obs || null };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/dje_comunicacoes?numero_comunicacao=eq.${encodeURIComponent(numero)}`, { method: 'PATCH', headers: { ...DB_HEADERS, Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
  if (!r.ok) { showToast('⚠️ Não salvou (' + r.status + ')'); return; }
  Object.assign(c, patch); renderIntimacoes(); djeAtualizarBadge();
}

// contador no menu: aguardando ciência e ainda não tratadas
async function djeAtualizarBadge() {
  const el = document.getElementById('badge-intimacoes-nav'); if (!el) return;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/dje_comunicacoes?select=numero_comunicacao&status=eq.EM_CURSO&tratada=eq.false`, { headers: { ...DB_HEADERS, Prefer: 'count=exact', Range: '0-0' } });
    const n = r.ok ? +((r.headers.get('content-range') || '').split('/')[1] || 0) : 0;
    el.textContent = n; el.style.display = n ? 'inline-block' : 'none';
  } catch (e) { el.style.display = 'none'; }
}
