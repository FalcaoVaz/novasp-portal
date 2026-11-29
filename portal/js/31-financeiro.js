// ═══════════════════════════════════════════════════════════════
// FINANCEIRO (28/11/2026) — área do financeiro sobre o Imoview. Fase 1: só leitura + conferência.
// Acesso: admin, Nogueira e quem está abaixo dele na Gestão → rpc financeiro_pode() (o banco também barra pelo RLS).
// Dados (função falcaovaz financeiro-sync-background, 4x/dia + botão "Atualizar agora"):
//   fin_contratos (contratos ativos), fin_movimentos (cobranças e repasses, 12 meses para trás até 3 à frente),
//   fin_alertas (conferência), fin_tratativas (ignorar/corrigido pelo financeiro), fin_sync (situação da última atualização).
// Páginas: fin-painel · fin-conferencia · fin-ficha
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const AGORA_FN = 'https://falcaovaz.netlify.app/.netlify/functions/financeiro-agora';
  const GRUPOS = { boleto: ['Boletos', '#1d4ed8', '#dbeafe'], repasse: ['Repasse', '#047857', '#d1fae5'], cadastro: ['Cadastro', '#7c3aed', '#ede9fe'], garantia: ['Garantias', '#b45309', '#fef3c7'] };
  const NOMES = { aluguel_dif: 'Aluguel do boleto ≠ contrato', sem_aluguel: 'Boleto sem aluguel', linha_zero: 'Linha com R$ 0,00', duplicada: 'Cobrança repetida no boleto',
    dois_alugueis: 'Dois aluguéis no mesmo mês', bonif_fim: 'Última parcela da bonificação', sem_cobranca: 'Contrato sem cobrança gerada', aluguel_muda: 'Aluguel muda sem reajuste',
    repasse_imob: 'Repasse "Na imobiliária" (sem TED)', percentual: 'Participação ≠ 100%', taxa_zero: 'Taxa de administração 0%', reajuste_vencido: 'Reajuste com data vencida',
    reajuste_guess: 'Mês do reajuste ≠ Guess', irrf: 'PJ → pessoa física sem IRRF', sem_guess: 'Sem número do Guess', aux_dup: 'Nº do Guess em 2 contratos',
    fianca_venc: 'Seguro fiança vencido/vencendo', incendio_venc: 'Seguro incêndio vencido/vencendo' };
  const nomeTipo = (t, a) => NOMES[t] || (a && a.titulo) || t;
  const GRAV = { 3: ['Alta', '#b91c1c', '#fee2e2'], 2: ['Média', '#b45309', '#fef3c7'], 1: ['Info', '#475569', '#f1f5f9'] };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const R$ = v => v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const br = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
  const comp = s => s ? s.slice(5, 7) + '/' + s.slice(0, 4) : '';
  const hojeS = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const quem = () => (typeof CUR !== 'undefined' && CUR && CUR.nome) || '';
  const pill = (txt, cor, fundo) => `<span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;color:${cor};background:${fundo};white-space:nowrap">${esc(txt)}</span>`;

  // ── acesso ─────────────────────────────────────────────────────
  let _pode = null, _lote = null;
  async function verificarAcesso() {
    const rpc = f => fetch(SBU + '/rest/v1/rpc/' + f, { method: 'POST', headers: hdr(), body: '{}' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [a, l] = await Promise.all([rpc('financeiro_pode'), rpc('financeiro_lote_pode')]);
    _pode = a === true || !!(typeof CUR !== 'undefined' && CUR && CUR.admin); _lote = l === true;
    return _pode;
  }
  window.verificarAcessoFinanceiro = verificarAcesso;
  window.podeAcessarFinanceiro = () => !!(_pode || (typeof CUR !== 'undefined' && CUR && CUR.admin));
  window.podeCorrigirFinanceiroEmLote = () => !!_lote;

  // leitura paginada (o banco devolve no máximo 1.000 linhas por vez)
  async function todos(tab, q) {
    const out = [];
    for (let i = 0; i < 100000; i += 1000) {
      const r = await db._fetch(SBU + '/rest/v1/' + tab + q, { headers: { Range: `${i}-${i + 999}`, 'Range-Unit': 'items' } });
      const b = await r.json().catch(() => null);
      if (!r.ok) throw new Error((b && (b.message || b.hint)) || 'erro ao ler ' + tab);
      out.push(...b); if (b.length < 1000) break;
    }
    return out;
  }

  // ── estado ─────────────────────────────────────────────────────
  let _ctr = new Map(), _alertas = [], _trat = {}, _sync = {}, _carregado = 0;
  const _f = { grupo: '', grav: '', tipo: '', situ: 'abertos', busca: '' };
  async function carregar(forcar) {
    if (!forcar && Date.now() - _carregado < 60e3 && _ctr.size) return;
    const [ctr, al, tr, sy] = await Promise.all([
      todos('fin_contratos', '?select=codigo,codigo_auxiliar,endereco,locatario_nome,status,valor_aluguel,garantia&order=codigo'),
      todos('fin_alertas', '?select=*&order=gravidade.desc,contrato'),
      todos('fin_tratativas', '?select=*'),
      db.get('fin_sync', '?select=*&id=eq.1').catch(() => []),
    ]);
    _ctr = new Map(ctr.map(c => [c.codigo, c])); _alertas = al.sort((a, b) => b.gravidade - a.gravidade || String(a.competencia).localeCompare(String(b.competencia)) || a.contrato - b.contrato); _trat = {}; tr.forEach(t => { _trat[t.chave] = t; }); _sync = sy[0] || {};
    _carregado = Date.now();
    if (rodando()) setTimeout(acompanhar, 0);
  }
  // atualização em andamento (até 15 min desde o início)
  const rodando = () => _sync && _sync.situacao === 'atualizando' && _sync.inicio && Date.now() - new Date(_sync.inicio) < 15 * 60e3;
  let _timer = null;
  function pintarSync() {
    document.querySelectorAll('.fin-sync-txt').forEach(e => { e.innerHTML = syncTxt(); });
    document.querySelectorAll('.fin-agora-btn').forEach(b => { b.disabled = rodando(); b.textContent = rodando() ? '⏳ Atualizando…' : '⟳ Atualizar do Imoview'; });
  }
  // acompanha a atualização a cada 15 s e recarrega a tela quando termina
  function acompanhar() {
    if (_timer) return;
    pintarSync();
    _timer = setInterval(async () => {
      const sy = await db.get('fin_sync', '?select=*&id=eq.1').catch(() => null);
      if (!sy || !sy[0]) return;
      _sync = sy[0];
      if (rodando()) { pintarSync(); return; }
      clearInterval(_timer); _timer = null;
      if (/^erro/.test(_sync.situacao || '')) toast('A atualização do Imoview falhou: ' + _sync.situacao, 'err');
      else toast('Dados do Imoview atualizados.', 'ok');
      recarregar();
    }, 15e3);
  }
  const syncTxt = () => {
    const s = _sync || {};
    if (!s.fim && !s.inicio) return 'Ainda não sincronizado.';
    if (rodando()) return 'Atualizando agora (começou ' + new Date(s.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ')…';
    return `Dados do Imoview de ${new Date(s.fim).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` + (/^erro/.test(s.situacao || '') ? ` · <b style="color:#b91c1c">${esc(s.situacao)}</b>` : '');
  };
  async function atualizarAgora(btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Pedindo…'; }
    try {
      const r = await fetch(AGORA_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.erro || r.status);
      toast(j.ja ? 'Já está atualizando. A tela se atualiza sozinha quando terminar.' : 'Atualização pedida. Leva uns 5 minutos; a tela se atualiza sozinha quando terminar.', 'ok');
      _sync = { ..._sync, situacao: 'atualizando', inicio: _sync.situacao === 'atualizando' ? _sync.inicio : new Date().toISOString() };
      acompanhar(); return;
    } catch (e) { toast('Não consegui pedir a atualização: ' + e.message, 'err'); }
    if (btn) { btn.disabled = false; btn.textContent = '⟳ Atualizar do Imoview'; }
  }
  const cab = (titulo, sub) => `<div class="ph"><div><h1 class="pt">${titulo}</h1><div class="pst">${sub}</div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-o" onclick="Financeiro.recarregar()">↻</button><button class="btn btn-o fin-agora-btn" onclick="Financeiro.atualizarAgora(this)" ${rodando() ? 'disabled' : ''}>${rodando() ? '⏳ Atualizando…' : '⟳ Atualizar do Imoview'}</button></div></div>
    <div class="fin-sync-txt" style="font-size:12px;color:#64748b;margin:-6px 0 12px">${syncTxt()}</div>`;
  const situ = a => { const t = _trat[a.chave]; return t ? t.situacao : 'aberto'; };

  // ── PAINEL ─────────────────────────────────────────────────────
  async function painel() {
    const el = document.getElementById('fin-painel-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try {
      await carregar();
      const hoje = hojeS(), mes = hoje.slice(0, 7), d30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      const ini = mes + '-01', fim = new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).toISOString().slice(0, 10);
      const mov = await todos('fin_movimentos', `?select=vencimento,pagamento,saldo,tipo_cliente,quitacoes,repasses&vencimento=gte.${ini}&vencimento=lte.${d30 > fim ? d30 : fim}`);
      const loc = mov.filter(m => /^locat/i.test(m.tipo_cliente));
      const aVencer = loc.filter(m => !m.pagamento && m.vencimento >= hoje && m.vencimento <= d30);
      const recebMes = loc.flatMap(m => m.quitacoes || []).filter(q => q.data && q.data.slice(0, 7) === mes).reduce((s, q) => s + (q.valor || 0), 0);
      const repPend = loc.filter(m => m.vencimento <= fim).flatMap(m => m.repasses || []).filter(r => !r.pagamento && (r.saldo || 0) > 0 && r.vencimento && r.vencimento <= fim);
      const abertos = _alertas.filter(a => situ(a) !== 'ignorado');
      const kpi = (cor, lb, v, sub, on) => `<div class="sc" style="cursor:${on ? 'pointer' : 'default'}" ${on ? `onclick="${on}"` : ''}><div class="sa" style="background:${cor}"></div><div class="sl">${lb}</div><div class="sv">${v}</div>${sub ? `<div style="font-size:12px;color:#64748b">${sub}</div>` : ''}</div>`;
      const porGrupo = g => abertos.filter(a => a.grupo === g);
      el.innerHTML = cab('Financeiro', 'Imoview em uma tela: conferência antes da remessa, controles da carteira e ficha do contrato') +
        `<div class="sg">${kpi('#1d4ed8', 'A receber em 30 dias', R$(aVencer.reduce((s, m) => s + (m.saldo || 0), 0)), aVencer.length + ' cobranças')}
          ${kpi('#16a34a', 'Recebido no mês', R$(recebMes), 'baixas com data neste mês')}
          ${kpi('#047857', 'Repasses a pagar no mês', R$(repPend.reduce((s, r) => s + (r.saldo || 0), 0)), repPend.length + ' repasses em aberto')}
          ${kpi('#b91c1c', 'Pontos de atenção', abertos.length, abertos.filter(a => a.gravidade === 3).length + ' de gravidade alta', "goTo('fin-conferencia')")}</div>
        <div class="card" style="padding:14px 16px;margin-top:12px"><div style="font-weight:700;margin-bottom:8px">Conferência por assunto</div>
          ${Object.entries(GRUPOS).map(([g, [lb, cor, fundo]]) => { const L = porGrupo(g); const tipos = {}; L.forEach(a => { tipos[a.tipo] = (tipos[a.tipo] || 0) + 1; });
            const nomes = {}; L.forEach(a => { nomes[a.tipo] = nomeTipo(a.tipo, a); });
            return `<div style="padding:8px 0;border-top:1px solid #f1f5f9"><div style="display:flex;justify-content:space-between;align-items:center;cursor:pointer" onclick="Financeiro.filtrar({grupo:'${g}',tipo:''});goTo('fin-conferencia')">
              <span>${pill(lb, cor, fundo)} <b>${L.length}</b> ponto(s)</span><span style="font-size:12px;color:#64748b">ver →</span></div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${Object.keys(nomes).map(t => `<a href="#" style="font-size:12px" onclick="Financeiro.filtrar({grupo:'${g}',tipo:'${t}'});goTo('fin-conferencia');return false">${esc(nomes[t])} (${tipos[t]})</a>`).join(' · ')}</div></div>`; }).join('')}
        </div>
        <div style="font-size:12px;color:#64748b;margin-top:10px">${_ctr.size} contratos ativos no Imoview. Os números de recebimento e repasse refletem o que está baixado no Imoview (pagamentos feitos só no Guess não aparecem).</div>`;
    } catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; }
  }

  // ── CONFERÊNCIA ────────────────────────────────────────────────
  async function conferencia() {
    const el = document.getElementById('fin-conferencia-root'); if (!el) return;
    if (!el.dataset.ok) el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try { await carregar(); el.dataset.ok = '1'; renderConf(); }
    catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; }
  }
  function filtrados() {
    const q = _f.busca.trim().toLowerCase();
    return _alertas.filter(a => {
      const s = situ(a);
      if (_f.situ === 'abertos' && s === 'ignorado') return false;
      if (_f.situ === 'ignorados' && s !== 'ignorado') return false;
      if (_f.situ === 'corrigidos' && s !== 'corrigido') return false;
      if (_f.grupo && a.grupo !== _f.grupo) return false;
      if (_f.grav && String(a.gravidade) !== _f.grav) return false;
      if (_f.tipo && a.tipo !== _f.tipo) return false;
      if (q) { const c = _ctr.get(a.contrato) || {}; return [a.contrato, c.codigo_auxiliar, c.endereco, c.locatario_nome, a.titulo, a.detalhe].some(v => String(v || '').toLowerCase().includes(q)); }
      return true;
    });
  }
  function renderConf() {
    const el = document.getElementById('fin-conferencia-root'); if (!el) return;
    const L = filtrados();
    const base = _alertas.filter(a => (!_f.grupo || a.grupo === _f.grupo));
    const tipos = {}; base.forEach(a => { if (!tipos[a.tipo]) tipos[a.tipo] = { n: 0, t: nomeTipo(a.tipo, a) }; tipos[a.tipo].n++; });
    const chip = (k, v, lb) => `<button class="btn ${_f[k] === v ? 'btn-p' : 'btn-o'} bsm" onclick="Financeiro.filtrar({${k}:'${v}'${k === 'grupo' ? ",tipo:''" : ''}})">${lb}</button>`;
    const mostra = L.slice(0, 400);
    el.innerHTML = cab('Conferência', 'O que parece errado no Imoview antes de virar boleto ou repasse. Cada ponto traz como corrigir; marque como corrigido ou ignore com motivo.') +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">${chip('grupo', '', 'Todos')}${Object.entries(GRUPOS).map(([g, [lb]]) => chip('grupo', g, lb)).join('')}
        <span style="width:10px"></span>${chip('grav', '', 'Qualquer gravidade')}${chip('grav', '3', 'Alta')}${chip('grav', '2', 'Média')}${chip('grav', '1', 'Info')}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <select class="fc" style="max-width:340px;padding:6px 8px;font-size:13px" onchange="Financeiro.filtrar({tipo:this.value})"><option value="">Todos os tipos de ponto</option>${Object.entries(tipos).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<option value="${k}" ${_f.tipo === k ? 'selected' : ''}>${esc(v.t)} (${v.n})</option>`).join('')}</select>
        <select class="fc" style="max-width:170px;padding:6px 8px;font-size:13px" onchange="Financeiro.filtrar({situ:this.value})">${[['abertos', 'Em aberto'], ['corrigidos', 'Marcados como corrigidos'], ['ignorados', 'Ignorados'], ['todos', 'Todos']].map(([v, l]) => `<option value="${v}" ${_f.situ === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input class="fc" placeholder="🔍 Contrato, nº Guess, endereço ou locatário" value="${esc(_f.busca)}" style="max-width:300px;padding:6px 12px;font-size:13px" oninput="Financeiro.buscar(this.value)">
        <button class="btn btn-o bsm" onclick="Financeiro.csv()">Baixar planilha (${L.length})</button></div>
      <div class="tw tbl"><table><thead><tr><th>Contrato</th><th>Imóvel / locatário</th><th>Ponto de atenção</th><th>Mês</th><th style="width:150px"></th></tr></thead><tbody>
      ${mostra.length ? mostra.map(a => { const c = _ctr.get(a.contrato) || {}, g = GRUPOS[a.grupo] || ['', '#475569', '#f1f5f9'], gv = GRAV[a.gravidade] || GRAV[1], t = _trat[a.chave];
        return `<tr><td><a href="#" onclick="Financeiro.ficha(${a.contrato});return false"><b>${a.contrato}</b></a>${c.codigo_auxiliar ? `<br><small style="color:#64748b">Guess ${esc(c.codigo_auxiliar)}</small>` : ''}</td>
          <td style="font-size:13px">${esc(c.endereco || '—')}<br><small style="color:#64748b">${esc(c.locatario_nome || '')}</small></td>
          <td style="font-size:13px">${pill(gv[0], gv[1], gv[2])} ${pill(g[0], g[1], g[2])} <b>${esc(a.titulo)}</b>${a.detalhe ? `<br><span style="color:#334155">${esc(a.detalhe)}</span>` : ''}
            <details style="margin-top:3px"><summary style="font-size:12px;color:#2563eb;cursor:pointer">Como corrigir</summary><div style="font-size:12px;color:#334155;padding:4px 0">${esc(a.como_corrigir)}</div></details>
            ${t ? `<div style="font-size:12px;margin-top:3px;color:${t.situacao === 'ignorado' ? '#64748b' : '#b45309'}">${t.situacao === 'ignorado' ? 'Ignorado' : 'Marcado como corrigido — ainda aparece no Imoview'} por ${esc(t.por)} em ${new Date(t.em).toLocaleDateString('pt-BR')}${t.motivo ? ': ' + esc(t.motivo) : ''}</div>` : ''}</td>
          <td style="font-size:12px">${comp(a.competencia)}</td>
          <td style="text-align:right;white-space:nowrap">${t ? `<button class="btn btn-o bsm" onclick="Financeiro.desfazer('${esc(a.chave)}')">Desfazer</button>`
            : `<button class="btn btn-o bsm" title="Corrigi no Imoview" onclick="Financeiro.tratar('${esc(a.chave)}','corrigido')">✓ Corrigi</button> <button class="btn btn-o bsm" onclick="Financeiro.tratar('${esc(a.chave)}','ignorado')">Ignorar</button>`}</td></tr>`; }).join('')
        : '<tr><td colspan="5"><div class="empty"><div class="ei">✅</div><p>Nenhum ponto neste filtro.</p></div></td></tr>'}</tbody></table></div>
      ${L.length > mostra.length ? `<div style="font-size:12px;color:#64748b;margin-top:6px">Mostrando 400 de ${L.length}. Use os filtros ou baixe a planilha.</div>` : ''}
      <div style="font-size:12px;color:#64748b;margin-top:8px">"✓ Corrigi" some sozinho na próxima atualização se o Imoview confirmar a correção; se continuar aparecendo, fica marcado em laranja. "Ignorar" é para o que está certo assim (ex.: desconto combinado) — informe o motivo.</div>`;
  }
  function filtrar(o) { Object.assign(_f, o); renderConf(); }
  let _tb; function buscar(v) { _f.busca = v; clearTimeout(_tb); _tb = setTimeout(() => { renderConf(); const i = document.querySelector('#fin-conferencia-root input.fc'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); }
  async function tratar(chave, situacao) {
    let motivo = '';
    if (situacao === 'ignorado') { motivo = prompt('Por que este ponto está certo assim? (fica registrado)'); if (motivo === null) return; if (!motivo.trim()) { toast('Informe o motivo.', 'err'); return; } }
    try {
      const r = await db._fetch(SBU + '/rest/v1/fin_tratativas?on_conflict=chave', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ chave, situacao, motivo: motivo.trim(), por: quem(), em: new Date().toISOString() }) });
      const b = await r.json().catch(() => null); if (!r.ok) throw new Error((b && b.message) || r.status);
      _trat[chave] = b[0]; renderConf(); toast(situacao === 'ignorado' ? 'Ignorado.' : 'Marcado como corrigido.', 'ok');
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function desfazer(chave) {
    try { const r = await db._fetch(SBU + '/rest/v1/fin_tratativas?chave=eq.' + encodeURIComponent(chave), { method: 'DELETE' }); if (!r.ok) throw new Error(r.status); delete _trat[chave]; renderConf(); }
    catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  function csv() {
    const L = filtrados(), q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const linhas = [['Contrato', 'Guess', 'Imóvel', 'Locatário', 'Assunto', 'Gravidade', 'Ponto', 'Detalhe', 'Mês', 'Valor', 'Como corrigir', 'Situação', 'Por', 'Motivo']].concat(L.map(a => { const c = _ctr.get(a.contrato) || {}, t = _trat[a.chave] || {};
      return [a.contrato, c.codigo_auxiliar, c.endereco, c.locatario_nome, (GRUPOS[a.grupo] || [a.grupo])[0], (GRAV[a.gravidade] || [''])[0], a.titulo, a.detalhe, comp(a.competencia), a.valor == null ? '' : String(a.valor).replace('.', ','), a.como_corrigir, t.situacao || 'aberto', t.por || '', t.motivo || '']; }));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'conferencia-financeiro-' + hojeS() + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ── FICHA DO CONTRATO ──────────────────────────────────────────
  let _fichaCod = null;
  async function fichaPagina() {
    const el = document.getElementById('fin-ficha-root'); if (!el) return;
    if (!el.dataset.ok) {
      el.dataset.ok = '1';
      el.innerHTML = cab('Ficha do contrato', 'Tudo do contrato numa tela: valores, reajuste, proprietários, garantias, cobranças e repasses') +
        `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><input class="fc" id="fin-ficha-q" placeholder="Código do Imoview, nº do Guess, endereço ou locatário" style="max-width:420px" onkeydown="if(event.key==='Enter')Financeiro.procurar()"><button class="btn btn-g" onclick="Financeiro.procurar()">Procurar</button></div>
        <div id="fin-ficha-res"></div><div id="fin-ficha-corpo"></div>`;
    }
    try { await carregar(); } catch (e) { toast('Erro: ' + e.message, 'err'); }
    if (_fichaCod) mostrarFicha(_fichaCod);
  }
  function procurar() {
    const q = (document.getElementById('fin-ficha-q').value || '').trim().toLowerCase(), res = document.getElementById('fin-ficha-res'); if (!q) return;
    const L = [..._ctr.values()].filter(c => String(c.codigo) === q || String(c.codigo_auxiliar).toLowerCase() === q || [c.endereco, c.locatario_nome].some(v => String(v || '').toLowerCase().includes(q))).slice(0, 30);
    if (L.length === 1) { res.innerHTML = ''; mostrarFicha(L[0].codigo); return; }
    res.innerHTML = L.length ? `<div class="card" style="padding:8px 12px;margin-bottom:12px">${L.map(c => `<div style="padding:6px 0;border-top:1px solid #f1f5f9;cursor:pointer;font-size:13px" onclick="Financeiro.ficha(${c.codigo})"><b>${c.codigo}</b>${c.codigo_auxiliar ? ' · Guess ' + esc(c.codigo_auxiliar) : ''} · ${esc(c.endereco)} · ${esc(c.locatario_nome)}</div>`).join('')}</div>`
      : '<div style="color:#64748b;margin-bottom:12px">Nenhum contrato ativo encontrado.</div>';
  }
  function ficha(cod) { _fichaCod = cod; goTo('fin-ficha'); }
  async function mostrarFicha(cod) {
    const el = document.getElementById('fin-ficha-corpo'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try {
      const [[c], mov] = await Promise.all([db.get('fin_contratos', `?select=*&codigo=eq.${+cod}`), todos('fin_movimentos', `?select=*&contrato=eq.${+cod}&order=vencimento.desc`)]);
      if (!c) { el.innerHTML = '<div style="color:#64748b">Contrato não está entre os ativos do Imoview.</div>'; return; }
      const al = _alertas.filter(a => a.contrato === +cod), hoje = hojeS();
      const campo = (lb, v) => `<div><small style="color:#64748b">${lb}</small><br>${v || '—'}</div>`;
      const reajG = c.guess_prox_reajuste ? ` <small style="color:#64748b">(Guess: ${br(c.guess_prox_reajuste)})</small>` : '';
      const gl = c.garantia_locaticia || {}, si = c.seguro_incendio || {};
      const linhasDet = d => (d || []).map(x => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(x.nome)}${x.descricao && x.descricao !== x.nome ? ` <small style="color:#64748b">· ${esc(x.descricao)}</small>` : ''}</span><span style="white-space:nowrap">${R$(x.valor)}</span></div>`).join('');
      const locs = mov.filter(m => /^locat/i.test(m.tipo_cliente));
      el.innerHTML = `<div class="card" style="padding:14px 16px">
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><div style="font-size:17px;font-weight:700">${esc(c.endereco)}</div>
            <div style="font-size:13px;color:#64748b">Contrato Imoview <b>${c.codigo}</b>${c.codigo_auxiliar ? ' · Guess ' + esc(c.codigo_auxiliar) : ''} · locatário ${esc(c.locatario_nome)}${c.locatario_pj ? ' (PJ)' : ''} · ${esc(c.destinacao)}</div></div>
            <div>${pill(c.status || c.situacao, /atras/i.test(c.status) ? '#b91c1c' : '#047857', /atras/i.test(c.status) ? '#fee2e2' : '#d1fae5')}</div></div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px 16px;font-size:13px;margin-top:12px">
            ${campo('Aluguel no contrato', '<b>' + R$(c.valor_aluguel) + '</b>')}${campo('Vencimento', c.dia_vencimento ? 'dia ' + c.dia_vencimento : '')}
            ${campo('Taxa de administração', c.taxa_adm == null ? '' : c.taxa_adm.toLocaleString('pt-BR') + ' ' + esc(c.tipo_taxa_adm))}${campo('Taxa de intermediação', c.taxa_intermediacao == null ? '' : c.taxa_intermediacao.toLocaleString('pt-BR') + ' ' + esc(c.tipo_taxa_intermediacao))}
            ${campo('Próximo reajuste', br(c.data_proximo_reajuste) + reajG)}${campo('Índice', esc(c.indice_reajuste))}
            ${campo('Vigência', br(c.data_inicio) + ' a ' + br(c.data_fim))}${campo('Garantia', esc(c.garantia) + (gl.fim ? `<br><small>${esc(gl.seguradora || '')} até ${br(gl.fim)}</small>` : ''))}
            ${campo('Seguro incêndio', si.fim ? `${esc(si.seguradora || '')} até ${br(si.fim)}${si.valor ? ' · ' + R$(si.valor) : ''}` : '')}${campo('Aluguel garantido', esc(c.garantido))}</div>
          <div style="font-weight:700;margin:14px 0 4px">Proprietários</div>
          <table style="width:100%;font-size:13px"><tr style="color:#64748b"><td>Nome</td><td>Participação</td><td>Repasse</td></tr>${(c.locadores || []).map(l => `<tr style="border-top:1px solid #f1f5f9"><td>${esc(l.nome)}${l.pj ? ' <small>(PJ)</small>' : ''}</td><td>${(l.percentual || 0).toLocaleString('pt-BR')}%</td><td style="${/imobili/i.test(l.forma_repasse) && l.percentual > 0 ? 'color:#b91c1c' : ''}">${esc(l.forma_repasse)}</td></tr>`).join('')}</table>
          ${al.length ? `<div style="font-weight:700;margin:14px 0 4px">Pontos de atenção (${al.length})</div>${al.map(a => { const gv = GRAV[a.gravidade] || GRAV[1], t = _trat[a.chave];
            return `<div style="padding:6px 0;border-top:1px solid #f1f5f9;font-size:13px">${pill(gv[0], gv[1], gv[2])} <b>${esc(a.titulo)}</b>${a.competencia ? ' · ' + comp(a.competencia) : ''}${a.detalhe ? '<br>' + esc(a.detalhe) : ''}<br><small style="color:#334155">${esc(a.como_corrigir)}</small>${t ? `<br><small style="color:#64748b">${t.situacao === 'ignorado' ? 'Ignorado' : 'Marcado como corrigido'} por ${esc(t.por)}${t.motivo ? ': ' + esc(t.motivo) : ''}</small>` : ''}</div>`; }).join('')}` : ''}
        </div>
        <div class="card" style="padding:14px 16px;margin-top:12px"><div style="font-weight:700;margin-bottom:6px">Cobranças e repasses (${locs.length}) <small style="font-weight:400;color:#64748b">· 12 meses para trás até 3 à frente; clique para ver as linhas</small></div>
          <div class="tw tbl"><table><thead><tr><th>Vencimento</th><th>Histórico</th><th>Valor</th><th>Pago em</th><th>Repasse</th></tr></thead><tbody>
          ${locs.map((m, i) => { const tot = (m.detalhes || []).reduce((s, x) => s + (x.valor || 0), 0), pago = !!m.pagamento || (m.quitacoes || []).some(q => q.data);
            const rep = (m.repasses || []), repPago = rep.length && rep.every(r => r.pagamento);
            return `<tr style="cursor:pointer" onclick="const d=document.getElementById('fin-mv-${i}');d.style.display=d.style.display==='none'?'':'none'"><td>${br(m.vencimento)}</td><td style="font-size:13px">${esc(m.historico)}</td>
              <td style="white-space:nowrap">${R$(tot)}${!pago && m.saldo && Math.abs(m.saldo - tot) > 0.02 ? `<br><small style="color:#64748b">saldo ${R$(m.saldo)}</small>` : ''}</td>
              <td>${pago ? br(m.pagamento || ((m.quitacoes || []).find(q => q.data) || {}).data) : (m.vencimento < hoje ? '<span style="color:#b91c1c">em aberto</span>' : '<span style="color:#64748b">a vencer</span>')}</td>
              <td style="font-size:12px">${rep.length ? (repPago ? 'pago ' + br(rep[0].pagamento) : rep.some(r => r.pagamento) ? 'parcial' : 'a pagar') : '—'}</td></tr>
              <tr id="fin-mv-${i}" style="display:none;background:#f8fafc"><td colspan="5" style="font-size:12px;padding:8px 12px"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
                <div><b>Linhas do boleto</b>${linhasDet(m.detalhes)}${(m.quitacoes || []).length ? `<div style="margin-top:4px;color:#64748b">${m.quitacoes.map(q => `${esc(q.forma)} ${br(q.data)} ${R$(q.valor)}`).join(' · ')}</div>` : ''}</div>
                <div><b>Repasse</b>${rep.map(r => `<div style="margin-top:4px"><u>${esc(r.nome)}</u> · ${r.pagamento ? 'pago ' + br(r.pagamento) : 'venc. ' + br(r.vencimento)}${r.bloqueado ? ' · <b style="color:#b91c1c">bloqueado</b>' : ''}${linhasDet(r.detalhes)}</div>`).join('') || '—'}</div></div></td></tr>`; }).join('') || '<tr><td colspan="5" style="color:#94a3b8;padding:14px">Sem cobranças carregadas.</td></tr>'}
          </tbody></table></div></div>`;
    } catch (e) { el.innerHTML = `<div style="color:#b91c1c">Erro: ${esc(e.message)}</div>`; }
  }

  async function recarregar() {
    _carregado = 0; await carregar(true).catch(e => toast('Erro: ' + e.message, 'err'));
    const ativa = document.querySelector('.page.active'); const id = ativa && ativa.id;
    if (id === 'p-fin-painel') painel(); else if (id === 'p-fin-conferencia') renderConf(); else if (id === 'p-fin-ficha') fichaPagina();
  }
  window.Financeiro = { painel, conferencia, fichaPagina, procurar, ficha, filtrar, buscar, tratar, desfazer, csv, atualizarAgora, recarregar };
})();
