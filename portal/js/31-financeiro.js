// ═══════════════════════════════════════════════════════════════
// FINANCEIRO (28/11/2026) — área do financeiro sobre o Imoview. Fase 1: só leitura + conferência.
// Acesso: admin, Nogueira e quem está abaixo dele na Gestão → rpc financeiro_pode() (o banco também barra pelo RLS).
// Dados (função falcaovaz financeiro-sync-background, 4x/dia + botão "Atualizar agora"):
//   fin_contratos (contratos ativos), fin_movimentos (cobranças e repasses, 12 meses para trás até 3 à frente),
//   fin_alertas (conferência), fin_tratativas (ignorar/corrigido pelo financeiro), fin_sync (situação da última atualização).
// Páginas: fin-painel · fin-conferencia · fin-ficha · fin-relatorios · fin-retorno (30/11) · fin-lotes
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const AGORA_FN = 'https://falcaovaz.netlify.app/.netlify/functions/financeiro-agora';
  const GRUPOS = { boleto: ['Boletos', '#1d4ed8', '#dbeafe'], repasse: ['Repasse', '#047857', '#d1fae5'], cadastro: ['Cadastro', '#7c3aed', '#ede9fe'], garantia: ['Garantias', '#b45309', '#fef3c7'], guess: ['Guess × Imoview', '#0f766e', '#ccfbf1'] };
  const NOMES = { aluguel_dif: 'Aluguel do boleto ≠ contrato', sem_aluguel: 'Boleto sem aluguel', linha_zero: 'Linha com R$ 0,00', duplicada: 'Cobrança repetida no boleto',
    dois_alugueis: 'Dois aluguéis no mesmo mês', bonif_fim: 'Última parcela da bonificação', sem_cobranca: 'Contrato sem cobrança gerada', aluguel_muda: 'Aluguel muda sem reajuste',
    repasse_imob: 'Repasse "Na imobiliária" (sem TED)', percentual: 'Participação ≠ 100%', taxa_zero: 'Taxa de administração 0%', reajuste_vencido: 'Reajuste com data vencida',
    reajuste_guess: 'Mês do reajuste ≠ Guess', irrf: 'PJ → pessoa física sem IRRF', sem_guess: 'Sem número do Guess', aux_dup: 'Nº do Guess em 2 contratos',
    fianca_venc: 'Seguro fiança vencido/vencendo', incendio_venc: 'Seguro incêndio vencido/vencendo',
    guess_pago_aberto: 'Pago no Guess, aberto no Imoview', guess_repasse_aberto: 'Repasse pago no Guess, aberto no Imoview', guess_so_imoview: 'Cobrado no Imoview, sem cobrança no Guess',
    guess_aluguel: 'Aluguel ≠ Guess', guess_reajuste_mes: 'Reajuste já no Imoview (Guess ainda não)', guess_bonif: 'Bonificação ≠ Guess', guess_dia: 'Dia de vencimento ≠ Guess',
    guess_taxa: 'Taxa de administração ≠ Guess', guess_props: 'Participação dos proprietários ≠ Guess', guess_situacao: 'Situação no Guess não é ativo', guess_sem_imoview: 'Ativo no Guess, sem contrato no Imoview' };
  const nomeTipo = (t, a) => NOMES[t] || (a && a.titulo) || t;
  const GRAV = { 3: ['Alta', '#b91c1c', '#fee2e2'], 2: ['Média', '#b45309', '#fef3c7'], 1: ['Info', '#475569', '#f1f5f9'], 0: ['Confere com o Guess', '#047857', '#ecfdf5'] };   // 0 = não é erro (30/11)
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
  let _ctr = new Map(), _alertas = [], _trat = {}, _sync = {}, _carregado = 0, _gCarga = null;
  const _f = { grupo: '', grav: '', tipo: '', situ: 'abertos', busca: '', ctrs: null, ctrsLb: '' };   // ctrs = chaves de pendência de um recorte vindo do Painel (ex.: boletos da próxima remessa)
  async function carregar(forcar) {
    if (!forcar && Date.now() - _carregado < 60e3 && _ctr.size) return;
    const [ctr, al, tr, sy] = await Promise.all([
      todos('fin_contratos', '?select=codigo,codigo_auxiliar,endereco,locatario_nome,status,valor_aluguel,garantia&order=codigo'),
      todos('fin_alertas', '?select=*&order=gravidade.desc,contrato'),
      todos('fin_tratativas', '?select=*'),
      db.get('fin_sync', '?select=*&id=eq.1').catch(() => []),
      db.get('guess_fin_carga', '?select=dados_ate,carregado_em&id=eq.1').catch(() => []),
    ]).then(r => { _gCarga = (r[4] || [])[0] || null; return r; });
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
      const ini2 = new Date(+mes.slice(0, 4), +mes.slice(5, 7) - 3, 1).toISOString().slice(0, 10);   // repasses atrasados de boletos anteriores
      const mov = await todos('fin_movimentos', `?select=contrato,vencimento,pagamento,saldo,tipo_cliente,quitacoes,repasses&vencimento=gte.${ini2}&vencimento=lte.${d30 > fim ? d30 : fim}`);
      const loc = mov.filter(m => /^locat/i.test(m.tipo_cliente));
      const dia = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      // repasse no Imoview: saldo NEGATIVO = valor que o proprietário recebe; "a pagar" = locatário já pagou e o repasse não saiu
      const pagou = m => m.pagamento || (m.quitacoes || []).some(q => q.data);
      const repPend = loc.filter(pagou).flatMap(m => m.repasses || []).filter(r => !r.pagamento && (r.saldo || 0) < 0);
      // (30/11) "parado" = locatário pagou há mais de 10 dias e o repasse segue aberto no Imoview (ou não foi pago, ou foi pago e não baixado)
      const pagoEmM = m => m.pagamento || (m.quitacoes || []).map(q => q.data).filter(Boolean).sort().pop() || '';
      const d10a = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
      const repParado = loc.filter(m => pagou(m) && String(pagoEmM(m)).slice(0, 10) < d10a).flatMap(m => m.repasses || []).filter(r => !r.pagamento && (r.saldo || 0) < 0);
      const confere = _alertas.filter(a => situ(a) !== 'ignorado' && a.gravidade === 0);   // não são erro: fora das contagens
      const abertos = _alertas.filter(a => situ(a) !== 'ignorado' && a.gravidade !== 0);
      // (30/11) Painel = só o que pede ação hoje. "A receber" e "Recebido" ficam nos Relatórios.
      // boletos da próxima remessa: cobrança do locatário em aberto vencendo nos próximos 10 dias, em contrato com pendência que mexe no boleto
      const d10 = dia(10), prox = loc.filter(m => !pagou(m) && m.vencimento >= hoje && m.vencimento <= d10);
      const proxMes = {}; prox.forEach(m => { (proxMes[m.contrato] = proxMes[m.contrato] || new Set()).add(m.vencimento.slice(0, 7)); });
      const BOL_GUESS = ['guess_aluguel', 'guess_bonif', 'guess_dia'];
      const remessa = abertos.filter(a => proxMes[a.contrato] && (a.grupo === 'boleto' ? proxMes[a.contrato].has(a.competencia) : BOL_GUESS.includes(a.tipo)));
      const remCtrs = [...new Set(remessa.map(a => a.contrato))];
      _remessa = { chaves: remessa.map(a => a.chave), n: remCtrs.length };
      // locatários em atraso: cobrança vencida há mais de 5 dias (até 3 meses atrás) sem pagamento no Imoview
      const d5 = dia(-5), atraso = loc.filter(m => !pagou(m) && m.vencimento < d5 && (m.saldo || 0) > 0);
      const atrCtrs = new Set(atraso.map(m => m.contrato));
      const pagoGuess = new Set(abertos.filter(a => a.tipo === 'guess_pago_aberto').map(a => a.contrato));
      const atrGuess = [...atrCtrs].filter(c => pagoGuess.has(c)).length;
      const altas = abertos.filter(a => a.gravidade === 3);
      const kpi = (cor, lb, v, sub, on) => `<div class="sc" style="cursor:${on ? 'pointer' : 'default'}" ${on ? `onclick="${on}"` : ''}><div class="sa" style="background:${cor}"></div><div class="sl">${lb}</div><div class="sv">${v}</div>${sub ? `<div style="font-size:12px;color:#64748b">${sub}</div>` : ''}</div>`;
      const porGrupo = g => abertos.filter(a => a.grupo === g);
      el.innerHTML = cab('Financeiro', 'Imoview em uma tela: conferência antes da remessa, controles da carteira e ficha do contrato') +
        `<div class="sg">${kpi('#b91c1c', 'Repasses em aberto', repPend.length, `${R$(repPend.reduce((s, r) => s - (r.saldo || 0), 0))} · locatário já pagou` + (repParado.length ? ` · <b style="color:#b91c1c">${repParado.length} há mais de 10 dias</b>` : '') + '<br>Pagar ou, se já saiu, dar baixa no Imoview', "Financeiro.relAbrir('repasses')")}
          ${kpi('#1d4ed8', 'Boletos para conferir antes da remessa', remCtrs.length, `contratos com pendência no boleto e vencimento até ${br(d10)}`, "Financeiro.filtrarRemessa()")}
          ${kpi('#7c3aed', 'Pendências altas', altas.length, `de ${abertos.length} pendências abertas · tratar primeiro`, "Financeiro.filtrar({grupo:'',tipo:'',grav:'3',ctrs:null,ctrsLb:''});goTo('fin-conferencia')")}
          ${kpi('#b45309', 'Cobranças vencidas em aberto', atrCtrs.size, `contratos · ${R$(atraso.reduce((s, m) => s + (m.saldo || 0), 0))} vencido há mais de 5 dias (últimos 3 meses)` + (atrGuess ? ` · ${atrGuess} com mês pago só no Guess` : '') + '<br>Se já foi pago, dar baixa no Imoview; se não, cobrar')}</div>
        <div class="card" style="padding:14px 16px;margin-top:12px"><div style="font-weight:700;margin-bottom:8px">Conferência por assunto</div>
          ${Object.entries(GRUPOS).map(([g, [lb, cor, fundo]]) => { const L = porGrupo(g); const tipos = {}; L.forEach(a => { tipos[a.tipo] = (tipos[a.tipo] || 0) + 1; });
            const nomes = {}; L.forEach(a => { nomes[a.tipo] = nomeTipo(a.tipo, a); });
            return `<div style="padding:8px 0;border-top:1px solid #f1f5f9"><div style="display:flex;justify-content:space-between;align-items:center;cursor:pointer" onclick="Financeiro.filtrar({grupo:'${g}',tipo:'',grav:'',ctrs:null,ctrsLb:''});goTo('fin-conferencia')">
              <span>${pill(lb, cor, fundo)} <b>${L.length}</b> pendência(s)${(() => { const n = confere.filter(a => a.grupo === g).length; return n ? ` <a href="#" style="font-size:12px;color:#047857;font-weight:400" onclick="event.stopPropagation();Financeiro.filtrar({grupo:'${g}',tipo:'',grav:'0',ctrs:null,ctrsLb:''});goTo('fin-conferencia');return false">+ ${n} que conferem com o Guess (não são erro)</a>` : ''; })()}</span><span style="font-size:12px;color:#64748b">ver →</span></div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${Object.keys(nomes).map(t => `<a href="#" style="font-size:12px" onclick="Financeiro.filtrar({grupo:'${g}',tipo:'${t}',grav:'',ctrs:null,ctrsLb:''});goTo('fin-conferencia');return false">${esc(nomes[t])} (${tipos[t]})</a>`).join(' · ')}</div></div>`; }).join('')}
        </div>
        <div style="font-size:12px;color:#64748b;margin-top:10px">${_ctr.size} contratos ativos no Imoview. Repasses e atrasos refletem o que está baixado no Imoview (pagamentos feitos só no Guess não aparecem). A receber e recebido do mês: menu Relatórios.${_gCarga ? ` Comparação com o Guess: posição de ${br(_gCarga.dados_ate)} (último backup carregado).` : ''}</div>`;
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
      if (_f.grav ? String(a.gravidade) !== _f.grav : a.gravidade === 0) return false;   // sem filtro de gravidade, as que conferem com o Guess ficam fora
      if (_f.tipo && a.tipo !== _f.tipo) return false;
      if (_f.ctrs && !_f.ctrs.includes(a.chave)) return false;
      if (q) { const c = _ctr.get(a.contrato) || {}; return [a.contrato || '', c.codigo_auxiliar, a.guess, c.endereco, c.locatario_nome, a.titulo, a.detalhe].some(v => String(v || '').toLowerCase().includes(q)); }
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
    el.innerHTML = cab('Conferência', 'O que parece errado no Imoview antes de virar boleto ou repasse. Cada pendência traz como corrigir; marque como corrigido ou ignore com motivo.' + (_gCarga ? ` Guess × Imoview: Guess na posição de ${br(_gCarga.dados_ate)}.` : '')) +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">${chip('grupo', '', 'Todos')}${Object.entries(GRUPOS).map(([g, [lb]]) => chip('grupo', g, lb)).join('')}
        <span style="width:10px"></span>${chip('grav', '', 'Qualquer gravidade')}${chip('grav', '3', 'Alta')}${chip('grav', '2', 'Média')}${chip('grav', '1', 'Info')}${chip('grav', '0', 'Confere com o Guess')}
        ${_f.ctrs ? `<button class="btn btn-p bsm" title="Tirar o recorte" onclick="Financeiro.filtrar({ctrs:null,ctrsLb:''})">${esc(_f.ctrsLb)} ✕</button>` : ''}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <select class="fc" style="max-width:340px;padding:6px 8px;font-size:13px" onchange="Financeiro.filtrar({tipo:this.value})"><option value="">Todos os tipos de pendência</option>${Object.entries(tipos).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<option value="${k}" ${_f.tipo === k ? 'selected' : ''}>${esc(v.t)} (${v.n})</option>`).join('')}</select>
        <select class="fc" style="max-width:170px;padding:6px 8px;font-size:13px" onchange="Financeiro.filtrar({situ:this.value})">${[['abertos', 'Em aberto'], ['corrigidos', 'Marcados como corrigidos'], ['ignorados', 'Ignorados'], ['todos', 'Todos']].map(([v, l]) => `<option value="${v}" ${_f.situ === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input class="fc" placeholder="🔍 Contrato, nº Guess, endereço ou locatário" value="${esc(_f.busca)}" style="max-width:300px;padding:6px 12px;font-size:13px" oninput="Financeiro.buscar(this.value)">
        <button class="btn btn-o bsm" onclick="Financeiro.csv()">Baixar planilha (${L.length})</button></div>
      <div class="tw tbl"><table><thead><tr><th>Contrato</th><th>Imóvel / locatário</th><th>Pendência</th><th>Mês</th><th style="width:150px"></th></tr></thead><tbody>
      ${mostra.length ? mostra.map(a => { const c = _ctr.get(a.contrato) || {}, g = GRUPOS[a.grupo] || ['', '#475569', '#f1f5f9'], gv = GRAV[a.gravidade] || GRAV[1], t = _trat[a.chave];
        return `<tr><td>${a.contrato ? `<a href="#" onclick="Financeiro.ficha(${a.contrato});return false"><b>${a.contrato}</b></a>` : '<span style="color:#94a3b8">sem contrato</span>'}${c.codigo_auxiliar || a.guess ? `<br><small style="color:#64748b">Guess ${esc(c.codigo_auxiliar || a.guess)}</small>` : ''}</td>
          <td style="font-size:13px">${esc(c.endereco || (a.contrato ? '—' : 'não está ativo no Imoview'))}<br><small style="color:#64748b">${esc(c.locatario_nome || '')}</small></td>
          <td style="font-size:13px">${pill(gv[0], gv[1], gv[2])} ${pill(g[0], g[1], g[2])} <b>${esc(a.titulo)}</b>${a.detalhe ? `<br><span style="color:#334155">${esc(a.detalhe)}</span>` : ''}
            <details style="margin-top:3px"><summary style="font-size:12px;color:#2563eb;cursor:pointer">Como corrigir</summary><div style="font-size:12px;color:#334155;padding:4px 0">${esc(a.como_corrigir)}</div></details>
            ${t ? `<div style="font-size:12px;margin-top:3px;color:${t.situacao === 'ignorado' ? '#64748b' : '#b45309'}">${t.situacao === 'ignorado' ? 'Ignorado' : 'Marcado como corrigido — ainda aparece no Imoview'} por ${esc(t.por)} em ${new Date(t.em).toLocaleDateString('pt-BR')}${t.motivo ? ': ' + esc(t.motivo) : ''}</div>` : ''}</td>
          <td style="font-size:12px">${comp(a.competencia)}</td>
          <td style="text-align:right;white-space:nowrap">${t ? `<button class="btn btn-o bsm" onclick="Financeiro.desfazer('${esc(a.chave)}')">Desfazer</button>`
            : `<button class="btn btn-o bsm" title="Corrigi no Imoview" onclick="Financeiro.tratar('${esc(a.chave)}','corrigido')">✓ Corrigi</button> <button class="btn btn-o bsm" onclick="Financeiro.tratar('${esc(a.chave)}','ignorado')">Ignorar</button>`}</td></tr>`; }).join('')
        : '<tr><td colspan="5"><div class="empty"><div class="ei">✅</div><p>Nenhuma pendência neste filtro.</p></div></td></tr>'}</tbody></table></div>
      ${L.length > mostra.length ? `<div style="font-size:12px;color:#64748b;margin-top:6px">Mostrando 400 de ${L.length}. Use os filtros ou baixe a planilha.</div>` : ''}
      <div style="font-size:12px;color:#64748b;margin-top:8px">"✓ Corrigi" some sozinho na próxima atualização se o Imoview confirmar a correção; se continuar aparecendo, fica marcado em laranja. "Ignorar" é para o que está certo assim (ex.: desconto combinado) — informe o motivo.</div>`;
  }
  function filtrar(o) { Object.assign(_f, o); renderConf(); }
  let _remessa = { chaves: [], n: 0 };
  function filtrarRemessa() { Object.assign(_f, { grupo: '', tipo: '', grav: '', situ: 'abertos', ctrs: _remessa.chaves.slice(), ctrsLb: `Próxima remessa (${_remessa.n} contratos)` }); goTo('fin-conferencia'); renderConf(); }
  let _tb; function buscar(v) { _f.busca = v; clearTimeout(_tb); _tb = setTimeout(() => { renderConf(); const i = document.querySelector('#fin-conferencia-root input.fc'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); }
  async function tratar(chave, situacao) {
    let motivo = '';
    if (situacao === 'ignorado') { motivo = prompt('Por que esta pendência está certa assim? (fica registrado)'); if (motivo === null) return; if (!motivo.trim()) { toast('Informe o motivo.', 'err'); return; } }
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
    const linhas = [['Contrato', 'Guess', 'Imóvel', 'Locatário', 'Assunto', 'Gravidade', 'Pendência', 'Detalhe', 'Mês', 'Valor', 'Como corrigir', 'Situação', 'Por', 'Motivo']].concat(L.map(a => { const c = _ctr.get(a.contrato) || {}, t = _trat[a.chave] || {};
      return [a.contrato || '', c.codigo_auxiliar || a.guess || '', c.endereco, c.locatario_nome, (GRUPOS[a.grupo] || [a.grupo])[0], (GRAV[a.gravidade] || [''])[0], a.titulo, a.detalhe, comp(a.competencia), a.valor == null ? '' : String(a.valor).replace('.', ','), a.como_corrigir, t.situacao || 'aberto', t.por || '', t.motivo || '']; }));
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
      const gNum = +String(c.codigo_auxiliar || '').replace(/\D/g, '') || 0;
      const [gk, gbs] = gNum ? await Promise.all([db.get('guess_fin_contratos', `?select=*&contrato=eq.${gNum}`).catch(() => []), todos('guess_fin_boletos', `?select=*&contrato=eq.${gNum}&order=vencimento`).catch(() => [])]) : [[], []];
      const guessHtml = blocoGuess(c, gk[0], gbs, locs, gNum);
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
          ${al.length ? `<div style="font-weight:700;margin:14px 0 4px">Pendências (${al.length})</div>${al.map(a => { const gv = GRAV[a.gravidade] || GRAV[1], t = _trat[a.chave];
            return `<div style="padding:6px 0;border-top:1px solid #f1f5f9;font-size:13px">${pill(gv[0], gv[1], gv[2])} <b>${esc(a.titulo)}</b>${a.competencia ? ' · ' + comp(a.competencia) : ''}${a.detalhe ? '<br>' + esc(a.detalhe) : ''}<br><small style="color:#334155">${esc(a.como_corrigir)}</small>${t ? `<br><small style="color:#64748b">${t.situacao === 'ignorado' ? 'Ignorado' : 'Marcado como corrigido'} por ${esc(t.por)}${t.motivo ? ': ' + esc(t.motivo) : ''}</small>` : ''}</div>`; }).join('')}` : ''}
        </div>
        ${guessHtml}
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

  // ── GUESS × IMOVIEW na ficha (fase 4, 30/11/2026) ─────────────
  // Base do Guess = último backup carregado (guess_fin_*). Mostra lado a lado o cadastro e os meses; diferenças em destaque.
  function blocoGuess(c, k, gbs, locs, gNum) {
    if (!gNum) return '';
    const ate = _gCarga ? _gCarga.dados_ate : '';
    if (!k && !gbs.length) return `<div class="card" style="padding:14px 16px;margin-top:12px"><div style="font-weight:700">Guess × Imoview</div><div style="font-size:13px;color:#64748b;margin-top:4px">O contrato Guess ${gNum} não está na base do Guess carregada${ate ? ' (posição de ' + br(ate) + ')' : ''}.</div></div>`;
    k = k || {};
    const pagoI = m => !!m.pagamento || (m.quitacoes || []).some(q => q.data), pagoIEm = m => m.pagamento || ((m.quitacoes || []).find(q => q.data) || {}).data;
    const alugI = m => (m.detalhes || []).filter(x => x.plano === 117).reduce((s, x) => s + (x.valor || 0), 0);
    const bonI = m => Math.abs((m.detalhes || []).filter(x => x.plano === 155 && /bonif/i.test(x.descricao || x.nome || '')).reduce((s, x) => s + (x.valor || 0), 0));
    const hoje = hojeS(), prox = locs.filter(m => m.vencimento >= hoje && !pagoI(m) && alugI(m) > 0).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
    const pct = v => v == null ? '—' : (+v).toLocaleString('pt-BR') + '%';
    const props = L => L.length ? L.map(p => `${esc(p.nome || '—')} ${pct(p.pct)}`).join('<br>') : '—';
    const pI = (c.locadores || []).filter(l => (l.percentual || 0) > 0).map(l => +l.percentual).sort((a, b) => a - b), pG = (k.proprietarios || []).filter(p => (p.pct || 0) > 0).map(p => +p.pct).sort((a, b) => a - b);
    const difP = pI.length && pG.length && (pI.length !== pG.length || pI.some((x, i) => Math.abs(x - pG[i]) > 0.05));
    const ehPct = t => /%/.test(t || '%');
    const linhas = [
      ['Aluguel', R$(c.valor_aluguel) + (prox ? `<br><small style="color:#64748b">boleto ${br(prox.vencimento)}: ${R$(alugI(prox))}</small>` : ''), k.aluguel == null ? '—' : R$(k.aluguel) + (k.proximo_vencimento ? `<br><small style="color:#64748b">boleto ${br(k.proximo_vencimento)}</small>` : ''), k.aluguel != null && c.valor_aluguel != null && Math.abs(c.valor_aluguel - k.aluguel) > 0.05],
      ['Bonificação (próximo boleto)', prox ? R$(bonI(prox)) : '—', k.bonificacao == null ? '—' : R$(k.bonificacao), prox && k.bonificacao != null && Math.abs(bonI(prox) - k.bonificacao) > 0.05],
      ['Dia do vencimento', c.dia_vencimento ? 'dia ' + c.dia_vencimento : '—', k.dia_vencimento ? 'dia ' + k.dia_vencimento : '—', c.dia_vencimento && k.dia_vencimento && +c.dia_vencimento !== +k.dia_vencimento],
      ['Taxa de administração', c.taxa_adm == null ? '—' : c.taxa_adm.toLocaleString('pt-BR') + ' ' + esc(c.tipo_taxa_adm), pct(k.taxa_adm), ehPct(c.tipo_taxa_adm) && c.taxa_adm != null && k.taxa_adm != null && Math.abs(c.taxa_adm - k.taxa_adm) > 0.01],
      ['Taxa de intermediação', c.taxa_intermediacao == null ? '—' : c.taxa_intermediacao.toLocaleString('pt-BR') + ' ' + esc(c.tipo_taxa_intermediacao), pct(k.taxa_intermediacao), false],
      ['Fim da vigência', br(c.data_fim), br(k.vigencia_ate), false],
      ['Reajuste', br(c.data_proximo_reajuste) + '<br><small style="color:#64748b">próximo reajuste</small>', br(k.prox_reajuste) + '<br><small style="color:#64748b">data-base (o Guess reajusta no boleto seguinte)</small>', false],
      ['Índice', esc(c.indice_reajuste || '—'), k.indice ? (/^\d+$/.test(k.indice) ? 'código ' + esc(k.indice) + ' do Guess' : esc(k.indice)) : '—', false],
      ['Situação', esc(c.status || c.situacao || '—'), esc(k.situacao || '—') + (k.situacao === 'A' ? ' (ativo)' : ''), k.situacao && k.situacao !== 'A'],
      ['Proprietários', props((c.locadores || []).filter(l => (l.percentual || 0) > 0).map(l => ({ nome: l.nome, pct: l.percentual }))), props(k.proprietarios || []), difP],
    ];
    const difs = linhas.filter(l => l[3]).length;
    // meses: 12 para trás até 3 à frente
    const ini = mesAdd(hoje.slice(0, 7), -12), fim = mesAdd(hoje.slice(0, 7), 3);
    const porG = {}, porI = {};
    gbs.forEach(b => { if (b.competencia >= ini && b.competencia <= fim) (porG[b.competencia] = porG[b.competencia] || []).push(b); });
    locs.forEach(m => { const k2 = String(m.vencimento || '').slice(0, 7); if (k2 >= ini && k2 <= fim) (porI[k2] = porI[k2] || []).push(m); });
    const meses = [...new Set([...Object.keys(porG), ...Object.keys(porI)])].sort().reverse();
    const sitG = b => b.status === 'P' ? `<span style="color:#047857">pago ${br(b.pagamento)}</span>` : b.status === 'E' ? 'emitido' : b.vencimento <= ate ? '<span style="color:#b91c1c">em aberto</span>' : '<span style="color:#64748b">previsto</span>';
    const totG = b => b.status === 'P' && b.total_pago ? +b.total_pago : (+b.aluguel || 0) - (+b.bonificacao || 0) + (+b.acrescimo || 0) - (+b.desconto || 0) - (+b.irrf || 0);
    const repG = b => { const r = b.repasses || []; return r.length ? (r.every(x => x.pago_em) ? 'pago ' + br(r[0].pago_em) : r.some(x => x.pago_em) ? 'parcial' : 'a pagar') : '—'; };
    const repI = m => { const r = (m.repasses || []).filter(x => (x.saldo || 0) < 0 || x.pagamento); return r.length ? (r.every(x => x.pagamento) ? 'pago ' + br(r[0].pagamento) : r.some(x => x.pagamento) ? 'parcial' : 'a pagar') : '—'; };
    const evs = b => (b.eventos || []).map(e => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(e.nome || e.evento)}${e.status === 'D' ? ` <small style="color:#64748b">(${e.tipo === 'L' ? 'débito do proprietário' : e.tipo === 'I' ? 'desconto, fica com a imobiliária' : 'desconto'})</small>` : ''}${e.obs ? ` <small style="color:#64748b">· ${esc(e.obs)}</small>` : ''}</span><span style="white-space:nowrap">${R$(e.status === 'D' ? -Math.abs(e.valor) : e.valor)}</span></div>`).join('');
    const rows = meses.map((mm, i) => {
      const bs = porG[mm] || [], ms = porI[mm] || [];
      const gPago = bs.some(b => b.status === 'P'), iPago = ms.length && ms.every(pagoI), iAberto = ms.length && ms.every(m => !pagoI(m));
      const alerta = gPago && iAberto && mm <= ate.slice(0, 7) ? '#fee2e2' : bs.some(b => (b.repasses || []).some(r => r.pago_em)) && ms.some(pagoI) && ms.some(m => repI(m) === 'a pagar') ? '#fef3c7' : '';
      const gTxt = bs.length ? bs.map(b => `${br(b.vencimento)} · <b>${R$(totG(b))}</b><br><small>aluguel ${R$(b.aluguel)}${+b.bonificacao ? ' · bonif. −' + R$(b.bonificacao) : ''}${+b.acrescimo ? ' · encargos ' + R$(b.acrescimo) : ''}</small><br>${sitG(b)} · <small>repasse ${repG(b)}</small>`).join('<hr style="margin:3px 0;border:0;border-top:1px dashed #e2e8f0">') : '<span style="color:#94a3b8">sem cobrança no Guess</span>';
      const iTxt = ms.length ? ms.map(m => `${br(m.vencimento)} · <b>${R$((m.detalhes || []).reduce((s, x) => s + (x.valor || 0), 0))}</b><br><small>aluguel ${R$(alugI(m))}${bonI(m) ? ' · bonif. −' + R$(bonI(m)) : ''}</small><br>${pagoI(m) ? `<span style="color:#047857">pago ${br(pagoIEm(m))}</span>` : m.vencimento < hoje ? '<span style="color:#b91c1c">em aberto</span>' : '<span style="color:#64748b">a vencer</span>'} · <small>repasse ${repI(m)}</small>`).join('<hr style="margin:3px 0;border:0;border-top:1px dashed #e2e8f0">') : '<span style="color:#94a3b8">sem cobrança no Imoview</span>';
      return `<tr style="cursor:pointer;${alerta ? 'background:' + alerta : ''}" onclick="const d=document.getElementById('fin-gx-${i}');d.style.display=d.style.display==='none'?'':'none'"><td style="white-space:nowrap"><b>${comp(mm)}</b>${mm > ate.slice(0, 7) ? '<br><small style="color:#94a3b8">após o backup</small>' : ''}</td><td style="font-size:12px">${gTxt}</td><td style="font-size:12px">${iTxt}</td></tr>
        <tr id="fin-gx-${i}" style="display:none;background:#f8fafc"><td></td><td colspan="2" style="font-size:12px;padding:8px 12px"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
          <div><b>Eventos no boleto do Guess</b>${bs.map(evs).join('') || '<div style="color:#94a3b8">nenhum</div>'}${bs.some(b => +b.iptu) ? `<div>IPTU ${R$(bs.reduce((s, b) => s + (+b.iptu || 0), 0))}</div>` : ''}</div>
          <div><b>Repasse no Guess</b>${bs.flatMap(b => b.repasses || []).map(r => `<div>${esc(r.nome || r.proprietario)} ${pct(r.pct)} · ${R$(r.valor)} · ${r.pago_em ? 'pago ' + br(r.pago_em) : 'a pagar'}</div>`).join('') || '<div style="color:#94a3b8">—</div>'}</div></div></td></tr>`;
    }).join('');
    return `<div class="card" style="padding:14px 16px;margin-top:12px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div style="font-weight:700">Guess × Imoview <small style="font-weight:400;color:#64748b">· contrato Guess ${gNum}${ate ? ' · Guess na posição de ' + br(ate) : ''}</small></div>
        <div>${difs ? pill(difs + (difs > 1 ? ' diferenças' : ' diferença'), '#b45309', '#fef3c7') : pill('cadastro igual', '#047857', '#d1fae5')}</div></div>
      <table style="width:100%;font-size:13px;margin-top:8px"><tr style="color:#64748b"><td style="width:28%"></td><td>Imoview</td><td>Guess</td></tr>
        ${linhas.map(l => `<tr style="border-top:1px solid #f1f5f9;${l[3] ? 'background:#fef3c7' : ''}"><td style="color:#64748b;padding:4px 0">${l[0]}${l[3] ? ' <b style="color:#b45309">≠</b>' : ''}</td><td>${l[1]}</td><td>${l[2]}</td></tr>`).join('')}</table>
      <div style="font-weight:700;margin:14px 0 4px">Mês a mês <small style="font-weight:400;color:#64748b">· vermelho = pago no Guess e aberto no Imoview · amarelo = repasse pago no Guess e aberto no Imoview · clique para ver eventos e repasse do Guess</small></div>
      <div class="tw tbl"><table><thead><tr><th style="width:90px">Mês</th><th>Guess</th><th>Imoview</th></tr></thead><tbody>${rows || '<tr><td colspan="3" style="color:#94a3b8;padding:12px">Sem meses no período.</td></tr>'}</tbody></table></div></div>`;
  }

  // ── RELATÓRIOS (fase 2, 29/11/2026) ────────────────────────────
  // Tudo lido das tabelas fin_* (cópia do Imoview). Sinal do repasse no Imoview: saldo NEGATIVO = valor que o proprietário recebe.
  const RELS = [['receber', 'A receber'], ['recebido', 'Recebido'], ['repasses', 'Repasses'], ['confrep', 'Conferência do repasse'], ['receita', 'Receita (taxas)'], ['reajustes', 'Reajustes'], ['vigencia', 'Fim de contrato'], ['seguros', 'Seguros e garantias']];
  // locadores da família que não pagam taxa de administração (mesma lista do financeiro-sync-background.js, Rodrigo 30/11/2026)
  const FAMILIA_SEM_TAXA = new Set([455652, 461386, 451422, 450664, 469501]);
  const PL_TAXAS = { 4: 'Taxa de administração', 5: 'Taxa de intermediação', 6: 'Adm. sobre multa', 7: 'Adm. sobre juros' };
  const _r = { tipo: 'receber', mes: hojeS().slice(0, 7), saida: null };
  let _ctrFull = null;
  const mesFim = m => { const [a, b] = m.split('-').map(Number); return new Date(Date.UTC(a, b, 0)).toISOString().slice(0, 10); };
  const mesAdd = (m, n) => { const [a, b] = m.split('-').map(Number); return new Date(Date.UTC(a, b - 1 + n, 1)).toISOString().slice(0, 7); };
  const nomeMes = m => new Date(m + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const soma = (L, f) => L.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const totalMov = m => soma(m.detalhes || [], x => x.valor);
  const pagoEm = m => m.pagamento || ((m.quitacoes || []).find(q => q.data) || {}).data || null;
  async function contratosFull() { if (!_ctrFull) _ctrFull = new Map((await todos('fin_contratos', '?select=*&order=codigo')).map(c => [c.codigo, c])); return _ctrFull; }
  const LOC = '&tipo_cliente=like.Locat*';

  const RELATORIO = {
    async receber(m) {
      const ini = m + '-01', fim = mesFim(m), hoje = hojeS();
      const L = await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,detalhes,quitacoes,historico&vencimento=gte.${ini}&vencimento=lte.${fim}${LOC}&order=vencimento,contrato`);
      const linhas = L.map(x => { const p = pagoEm(x); return { venc: x.vencimento, ct: x.contrato, valor: totalMov(x), sit: p ? 'Pago ' + br(p) : x.vencimento < hoje ? 'Em atraso' : 'A vencer', hist: x.historico, _p: !!p }; });
      const pagos = linhas.filter(l => l._p), atras = linhas.filter(l => !l._p && l.venc < hoje), aVencer = linhas.filter(l => !l._p && l.venc >= hoje);
      return { resumo: [['Previsto no mês', R$(soma(linhas, l => l.valor)), linhas.length + ' boletos'], ['Já recebido', R$(soma(pagos, l => l.valor)), pagos.length + ' pagos'],
          ['Em atraso', R$(soma(atras, l => l.valor)), atras.length + ' boletos'], ['A vencer', R$(soma(aVencer, l => l.valor)), aVencer.length + ' boletos']],
        cols: [['Vencimento', 'D'], ['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Histórico', 'T'], ['Valor', 'R'], ['Situação', 'T']],
        rows: linhas.map(l => [l.venc, l.ct, l.ct, l.ct, l.hist, l.valor, l.sit]) };
    },
    async recebido(m) {
      const ini = m + '-01', fim = mesFim(m);
      const L = await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,detalhes,quitacoes&pagamento=gte.${ini}&pagamento=lte.${fim}${LOC}&order=pagamento,contrato`);
      const linhas = [];
      L.forEach(x => { const qs = (x.quitacoes || []).filter(q => q.data && q.data.slice(0, 7) === m);
        if (qs.length) qs.forEach(q => linhas.push({ data: q.data, ct: x.contrato, forma: q.forma, valor: q.valor, venc: x.vencimento }));
        else linhas.push({ data: x.pagamento, ct: x.contrato, forma: '—', valor: totalMov(x), venc: x.vencimento }); });
      const formas = {}; linhas.forEach(l => { formas[l.forma] = (formas[l.forma] || 0) + (l.valor || 0); });
      return { resumo: [['Recebido no mês', R$(soma(linhas, l => l.valor)), linhas.length + ' baixas']].concat(Object.entries(formas).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, v]) => [f, R$(v), ''])),
        cols: [['Pago em', 'D'], ['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Forma', 'T'], ['Valor', 'R'], ['Vencimento', 'D']],
        rows: linhas.map(l => [l.data, l.ct, l.ct, l.ct, l.forma, l.valor, l.venc]),
        nota: 'Baixas registradas no Imoview. Pagamentos baixados só no Guess não aparecem.' };
    },
    async repasses(m) {
      const fim = mesFim(m);
      const L = await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,quitacoes,repasses&vencimento=gte.${mesAdd(m, -2)}-01&vencimento=lte.${fim}${LOC}`);
      const linhas = [];
      L.forEach(x => (x.repasses || []).forEach(r => {
        const doMes = r.pagamento ? r.pagamento.slice(0, 7) === m : (r.vencimento || '').slice(0, 7) === m || (m === hojeS().slice(0, 7) && pagoEm(x) && (r.vencimento || '') < m + '-01');
        if (!doMes || Math.abs(r.saldo || 0) < 0.01) return;
        // o Imoview bloqueia o repasse até o locatário pagar; "bloqueado" aqui = locatário pagou e o repasse continua travado
        const k = r.pagamento ? 'pago' : !pagoEm(x) ? 'aguard' : r.bloqueado ? 'bloq' : 'apagar';
        const sit = { pago: 'Pago ' + br(r.pagamento), aguard: 'Aguardando o locatário', bloq: 'Bloqueado (locatário já pagou)', apagar: 'A pagar (locatário já pagou)' }[k];
        linhas.push({ venc: r.vencimento, prop: r.nome, ct: x.contrato, valor: -(r.saldo || 0), sit, _k: k });
      }));
      linhas.sort((a, b) => String(a.venc).localeCompare(String(b.venc)) || a.ct - b.ct);
      const g = k => linhas.filter(l => l._k === k);
      return { resumo: [['Pagos', R$(soma(g('pago'), l => l.valor)), g('pago').length + ' repasses'], ['A pagar (locatário já pagou)', R$(soma(g('apagar'), l => l.valor)), g('apagar').length + ' repasses'],
          ['Aguardando o locatário', R$(soma(g('aguard'), l => l.valor)), g('aguard').length + ' repasses'], ['Bloqueados com o locatário pago', R$(soma(g('bloq'), l => l.valor)), g('bloq').length + ' repasses']],
        cols: [['Vencimento do repasse', 'D'], ['Proprietário', 'T'], ['Contrato', 'C'], ['Imóvel', 'E'], ['Valor ao proprietário', 'R'], ['Situação', 'T']],
        rows: linhas.map(l => [l.venc, l.prop, l.ct, l.ct, l.valor, l.sit]),
        nota: 'Repasses pagos no mês e os que vencem no mês (inclui os atrasados cujo locatário já pagou). Valor negativo = o proprietário deve à imobiliária no mês.' };
    },
    // 09/12/2026 — o "relatório de pagamento eletrônico" do Guess: antes da remessa, um proprietário por linha com aluguel, taxa de
    // administração, créditos, débitos e repasse, e o que conferir (sem taxa, taxa fora do contrato, parte ≠ participação, sem TED…).
    async confrep(m) {
      const fim = mesFim(m), C = await contratosFull();
      const L = await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,detalhes,quitacoes,repasses&vencimento=gte.${mesAdd(m, -2)}-01&vencimento=lte.${fim}${LOC}`);
      const linhas = [], LOC_ALUG = 136, BOL_ALUG = 117;
      L.forEach(x => {
        const reps = (x.repasses || []).filter(r => {
          if (Math.abs(r.saldo || 0) < 0.01 && !(r.detalhes || []).length) return false;
          return r.pagamento ? r.pagamento.slice(0, 7) === m : (r.vencimento || '').slice(0, 7) === m || (m === hojeS().slice(0, 7) && pagoEm(x) && (r.vencimento || '') < m + '-01');
        });
        if (!reps.length) return;
        const c = C.get(x.contrato), ativo = !!c, locs = (c || {}).locadores || [], alug = soma((x.detalhes || []).filter(d => d.plano === BOL_ALUG), d => d.valor);
        const pctC = ativo && c.tipo_taxa_adm === '%' ? +c.taxa_adm || 0 : null;
        reps.forEach(r => {
          const det = r.detalhes || [], l = locs.find(o => +o.codigo === +r.cliente), nm = ds => [...new Set(ds.map(d => d.nome))].join(', ');
          const aluguel = -soma(det.filter(d => d.plano === LOC_ALUG), d => d.valor), desc = soma(det.filter(d => d.plano === 153), d => d.valor);
          const taxa = soma(det.filter(d => d.plano === 4), d => d.valor), outrasTx = det.filter(d => PL_TAXAS[d.plano] && d.plano !== 4);
          const outros = det.filter(d => d.plano !== LOC_ALUG && d.plano !== 4 && d.plano !== 153);
          const cred = -soma(outros.filter(d => d.valor < 0), d => d.valor), deb = soma(outros.filter(d => d.valor > 0), d => d.valor), valor = -(r.saldo || 0);
          const base = aluguel - desc;   // a taxa incide sobre o aluguel já com o desconto (bonificação)
          const k = r.pagamento ? 'pago' : !pagoEm(x) ? 'aguard' : r.bloqueado ? 'bloq' : 'apagar';
          const ver = [], info = [];   // ver = alerta (linha amarela); info = só anotação
          if (!ativo) info.push('contrato fora da carteira ativa (sem conferência de proprietários e %)');
          else if (!l) (aluguel > 0.01 ? ver : info).push(aluguel > 0.01 ? 'recebe aluguel mas não é proprietário no contrato' : 'não é proprietário (' + (nm(det) || 'sem lançamentos') + ')');
          const difTx = b => Math.abs(taxa - b * pctC / 100) > 0.02 + b * 0.002;   // o Imoview às vezes cobra sobre o aluguel cheio, às vezes sobre o aluguel com desconto
          if (base > 0.01 && taxa < 0.01 && !FAMILIA_SEM_TAXA.has(+r.cliente)) ver.push('sem taxa de administração');
          else if (base > 0.01 && pctC && difTx(base) && difTx(aluguel)) ver.push(`taxa de adm. ${(taxa / base * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% (contrato ${pctC.toLocaleString('pt-BR')}%)`);
          if (l && alug > 0.01 && Math.abs(aluguel - alug * (l.percentual || 0) / 100) > 0.05 + alug * 0.002) ver.push(`parte do aluguel ${R$(aluguel)} ≠ participação ${(l.percentual || 0).toLocaleString('pt-BR')}%`);
          const interm = det.some(d => d.plano === 5);
          if (valor < -0.01) ver.push('repasse negativo (proprietário deve)'); else if (valor < 0.01 && aluguel > 0.01) (interm || desc >= aluguel - 0.01 ? info : ver).push(interm ? 'repasse zerado pela intermediação (1º aluguel)' : desc >= aluguel - 0.01 ? 'repasse zerado pelo desconto (carência)' : 'repasse zerado');
          if (k === 'bloq') ver.push('bloqueado com o locatário pago');
          if (outrasTx.length) info.push(nm(outrasTx) + ' ' + R$(soma(outrasTx, d => d.valor)) + ' (nos débitos)');
          if (desc > 0.01) info.push('desconto ' + R$(desc));
          const imob = l && /imobili/i.test(l.forma_repasse);
          linhas.push({ prop: r.nome, ct: x.contrato, pagoLoc: pagoEm(x), venc: r.vencimento, alug, part: l ? (l.percentual || 0).toLocaleString('pt-BR') + '%' : ativo ? 'não é proprietário' : '—', taxa, cred, deb, valor,
            sit: { pago: 'Pago ' + br(r.pagamento), aguard: 'Aguardando o locatário', bloq: 'Bloqueado', apagar: imob ? 'A pagar — fica na imobiliária (sem TED)' : 'A pagar' }[k], ver: ver.concat(info).join(' · '), _a: ver.length > 0, _k: k });
        });
        // proprietário com participação no contrato que não aparece em nenhum repasse do boleto
        if (ativo && pagoEm(x)) locs.filter(l => (l.percentual || 0) > 0 && !(x.repasses || []).some(r => +r.cliente === +l.codigo)).forEach(l =>
          linhas.push({ prop: l.nome, ct: x.contrato, pagoLoc: pagoEm(x), venc: null, alug, part: (l.percentual || 0).toLocaleString('pt-BR') + '%', taxa: 0, cred: 0, deb: 0, valor: 0, sit: '—', ver: 'proprietário do contrato sem repasse neste boleto', _a: true, _k: 'falta' }));
      });
      const ordem = { apagar: 0, bloq: 1, falta: 2, aguard: 3, pago: 4 };
      linhas.sort((a, b) => (b._a - a._a) || ordem[a._k] - ordem[b._k] || String(a.prop).localeCompare(String(b.prop), 'pt-BR'));
      const g = k => linhas.filter(l => l._k === k), alerta = linhas.filter(l => l._a), semTaxa = linhas.filter(l => /sem taxa/.test(l.ver));
      return { resumo: [['Para a remessa (a pagar)', R$(soma(g('apagar'), l => l.valor)), g('apagar').length + ' repasses · locatário já pagou'], ['Para conferir', alerta.length, 'linhas com alerta (em amarelo, no topo)'],
          ['Sem taxa de administração', semTaxa.length, 'fora os proprietários da família'], ['Já pagos no mês', R$(soma(g('pago'), l => l.valor)), g('pago').length + ' repasses']],
        cols: [['Proprietário', 'T'], ['Contrato', 'C'], ['Locatário pagou', 'D'], ['Repasse em', 'D'], ['Aluguel do boleto', 'R'], ['Participação', 'T'], ['Taxa de adm.', 'R'], ['Créditos', 'R'], ['Débitos', 'R'], ['Repasse', 'R'], ['Situação', 'T'], ['Conferir', 'T']],
        rows: linhas.map(l => [l.prop, l.ct, l.pagoLoc, l.venc, l.alug, l.part, l.taxa, l.cred, l.deb, l.valor, l.sit, l.ver]),
        cores: linhas.map(l => l._a ? '#fef9c3' : ''),
        nota: 'Como o relatório de pagamento eletrônico do Guess: um proprietário por linha. Taxa de adm. conferida contra o % do contrato, sobre o aluguel já com o desconto; parte do aluguel contra a participação. Créditos = outros valores que o proprietário recebe (condomínio, IPTU, multa); débitos = descontados dele (intermediação, taxa sobre multa, etc.). Os dados bancários do favorecido ficam no Imoview (não vêm para o portal).' };
    },
    async receita(m) {
      const ini = m + '-01', fim = mesFim(m);
      const [pagos, prev] = await Promise.all([
        todos('fin_movimentos', `?select=contrato,repasses&pagamento=gte.${ini}&pagamento=lte.${fim}${LOC}`),
        todos('fin_movimentos', `?select=contrato,repasses&vencimento=gte.${ini}&vencimento=lte.${fim}${LOC}`)]);
      const taxas = L => { const por = new Map(), tot = { 4: 0, 5: 0, 6: 0, 7: 0 };
        L.forEach(x => (x.repasses || []).forEach(r => (r.detalhes || []).forEach(d => { if (!PL_TAXAS[d.plano]) return;
          const o = por.get(x.contrato) || { 4: 0, 5: 0, 6: 0, 7: 0 }; o[d.plano] += d.valor || 0; tot[d.plano] += d.valor || 0; por.set(x.contrato, o); })));
        return { por, tot, total: tot[4] + tot[5] + tot[6] + tot[7] }; };
      const R = taxas(pagos), P = taxas(prev);
      return { resumo: [['Receita realizada', R$(R.total), 'boletos pagos no mês'], ['Administração', R$(R.tot[4]), ''], ['Intermediação', R$(R.tot[5]), ''], ['Prevista pelos vencimentos', R$(P.total), 'boletos com vencimento no mês']],
        cols: [['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Administração', 'R'], ['Intermediação', 'R'], ['Sobre multa/juros', 'R'], ['Total', 'R']],
        rows: [...R.por.entries()].sort((a, b) => a[0] - b[0]).map(([ct, o]) => [ct, ct, ct, o[4], o[5], o[6] + o[7], o[4] + o[5] + o[6] + o[7]]),
        nota: 'Taxas retidas nos repasses dos boletos pagos no mês (regime de caixa). Taxas de vendas e outras receitas não entram.' };
    },
    async reajustes(m) {
      const C = await contratosFull(), ini = m + '-01', fim = mesFim(m);
      const L = [...C.values()].filter(c => c.data_proximo_reajuste >= ini && c.data_proximo_reajuste <= fim).sort((a, b) => a.data_proximo_reajuste.localeCompare(b.data_proximo_reajuste));
      const ind = {}; L.forEach(c => { const k = c.indice_reajuste || 'sem índice'; ind[k] = (ind[k] || 0) + 1; });
      return { resumo: [['Reajustes no mês', L.length, 'contratos']].concat(Object.entries(ind).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => [k, n, 'contratos'])),
        cols: [['Data do reajuste', 'D'], ['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Índice', 'T'], ['Aluguel atual', 'R'], ['Data no Guess', 'D']],
        rows: L.map(c => [c.data_proximo_reajuste, c.codigo, c.codigo, c.codigo, c.indice_reajuste, c.valor_aluguel, c.guess_prox_reajuste]) };
    },
    async vigencia(m) {
      const C = await contratosFull(), ini = m + '-01', fim = mesFim(m);
      const L = [...C.values()].filter(c => c.data_fim >= ini && c.data_fim <= fim).sort((a, b) => a.data_fim.localeCompare(b.data_fim));
      return { resumo: [['Contratos terminando', L.length, nomeMes(m)], ['Aluguel somado', R$(soma(L, c => c.valor_aluguel)), 'por mês']],
        cols: [['Fim da vigência', 'D'], ['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Início', 'D'], ['Aluguel', 'R'], ['Garantia', 'T']],
        rows: L.map(c => [c.data_fim, c.codigo, c.codigo, c.codigo, c.data_inicio, c.valor_aluguel, c.garantia]),
        nota: 'Pela data de fim cadastrada no Imoview. Contrato vencido que segue por prazo indeterminado continua ativo.' };
    },
    async seguros(m) {
      const C = await contratosFull(), ini = m + '-01', fim = mesFim(m), L = [];
      C.forEach(c => { const si = c.seguro_incendio || {}, gl = c.garantia_locaticia || {};
        if (si.fim && si.fim >= ini && si.fim <= fim) L.push([si.fim, 'Seguro incêndio', c.codigo, c.codigo, c.codigo, si.seguradora || '', si.valor]);
        if (gl.fim && gl.fim >= ini && gl.fim <= fim) L.push([gl.fim, gl.forma || c.garantia || 'Garantia', c.codigo, c.codigo, c.codigo, gl.seguradora || '', gl.valor]); });
      L.sort((a, b) => a[0].localeCompare(b[0]));
      return { resumo: [['Vencendo no mês', L.length, ''], ['Seguro incêndio', L.filter(l => l[1] === 'Seguro incêndio').length, ''], ['Garantias (fiança, título…)', L.filter(l => l[1] !== 'Seguro incêndio').length, '']],
        cols: [['Vencimento', 'D'], ['Tipo', 'T'], ['Contrato', 'C'], ['Locatário', 'L'], ['Imóvel', 'E'], ['Seguradora', 'T'], ['Valor', 'R']], rows: L };
    },
  };
  // célula conforme o tipo da coluna: D data, R valor, C contrato (link p/ ficha), L locatário e E endereço (do contrato), T texto
  const celHtml = (t, v) => { if (t === 'D') return br(v); if (t === 'R') return `<span style="white-space:nowrap${v < 0 ? ';color:#b91c1c' : ''}">${R$(v)}</span>`;
    if (t === 'C') { const c = _ctr.get(v) || {}; return `<a href="#" onclick="Financeiro.ficha(${+v});return false"><b>${v}</b></a>${c.codigo_auxiliar ? `<br><small style="color:#64748b">Guess ${esc(c.codigo_auxiliar)}</small>` : ''}`; }
    if (t === 'L') return esc((_ctr.get(v) || {}).locatario_nome || ''); if (t === 'E') return `<span style="font-size:12px">${esc((_ctr.get(v) || {}).endereco || '')}</span>`; return esc(v); };
  const celCsv = (t, v) => { if (t === 'D') return v ? br(v) : ''; if (t === 'R') return v == null ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    if (t === 'L') return (_ctr.get(v) || {}).locatario_nome || ''; if (t === 'E') return (_ctr.get(v) || {}).endereco || ''; return v == null ? '' : v; };

  async function relatorios() {
    const el = document.getElementById('fin-relatorios-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try { await carregar(); } catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; return; }
    el.innerHTML = cab('Relatórios', 'Recebimentos, repasses (com a conferência antes da remessa), receita, reajustes e vencimentos do mês — direto do Imoview, com planilha') +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px" id="fin-rel-tipos"></div>
       <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
         <button class="btn btn-o bsm" onclick="Financeiro.relMes(-1)">◀</button><input type="month" class="fc" id="fin-rel-mes" style="max-width:170px;padding:6px 8px" value="${_r.mes}" onchange="Financeiro.relMes(0,this.value)">
         <button class="btn btn-o bsm" onclick="Financeiro.relMes(1)">▶</button><button class="btn btn-o bsm" onclick="Financeiro.relCsv()" id="fin-rel-csv">Baixar planilha</button></div>
       <div id="fin-rel-corpo"></div>`;
    relGerar();
  }
  async function relGerar() {
    const t = document.getElementById('fin-rel-tipos'), corpo = document.getElementById('fin-rel-corpo'); if (!corpo) return;
    t.innerHTML = RELS.map(([k, lb]) => `<button class="btn ${_r.tipo === k ? 'btn-p' : 'btn-o'} bsm" onclick="Financeiro.relTipo('${k}')">${lb}</button>`).join('');
    const mi = document.getElementById('fin-rel-mes'); if (mi) mi.value = _r.mes;
    corpo.innerHTML = '<div style="padding:20px;color:#94a3b8">Montando o relatório…</div>'; _r.saida = null;
    const pedido = _r.tipo + _r.mes;
    try {
      const s = await RELATORIO[_r.tipo](_r.mes);
      if (pedido !== _r.tipo + _r.mes) return;   // trocou de relatório no meio
      _r.saida = s;
      const mostra = s.rows.slice(0, 500);
      corpo.innerHTML = `<div class="sg">${s.resumo.map(([lb, v, sub], i) => `<div class="sc"><div class="sa" style="background:${['#1d4ed8', '#16a34a', '#b45309', '#64748b'][i] || '#64748b'}"></div><div class="sl">${esc(lb)}</div><div class="sv">${esc(v)}</div>${sub ? `<div style="font-size:12px;color:#64748b">${esc(sub)}</div>` : ''}</div>`).join('')}</div>
        <div class="tw tbl" style="margin-top:12px"><table><thead><tr>${s.cols.map(([n, ty]) => `<th${ty === 'R' ? ' style="text-align:right"' : ''}>${esc(n)}</th>`).join('')}</tr></thead><tbody>
        ${mostra.length ? mostra.map((r, ri) => `<tr${s.cores && s.cores[ri] ? ` style="background:${s.cores[ri]}"` : ''}>` + r.map((v, i) => `<td style="font-size:13px${s.cols[i][1] === 'R' ? ';text-align:right' : ''}">${celHtml(s.cols[i][1], v)}</td>`).join('') + '</tr>').join('')
          : `<tr><td colspan="${s.cols.length}"><div class="empty"><div class="ei">📭</div><p>Nada em ${esc(nomeMes(_r.mes))}.</p></div></td></tr>`}</tbody></table></div>
        ${s.rows.length > mostra.length ? `<div style="font-size:12px;color:#64748b;margin-top:6px">Mostrando 500 de ${s.rows.length}. A planilha traz todas.</div>` : ''}
        ${s.nota ? `<div style="font-size:12px;color:#64748b;margin-top:8px">${esc(s.nota)}</div>` : ''}`;
      const b = document.getElementById('fin-rel-csv'); if (b) b.textContent = `Baixar planilha (${s.rows.length})`;
    } catch (e) { corpo.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; }
  }
  function relTipo(k) { _r.tipo = k; relGerar(); }
  function relAbrir(k) { _r.tipo = k; _r.mes = hojeS().slice(0, 7); goTo('fin-relatorios'); }
  function relMes(n, v) { _r.mes = v && /^\d{4}-\d{2}$/.test(v) ? v : mesAdd(_r.mes, n); relGerar(); }
  function relCsv() {
    const s = _r.saida; if (!s) return;
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const cab2 = s.cols.flatMap(([n, t]) => t === 'C' ? [n, 'Guess'] : [n]);
    const linhas = [cab2].concat(s.rows.map(r => r.flatMap((v, i) => s.cols[i][1] === 'C' ? [v, (_ctr.get(v) || {}).codigo_auxiliar || ''] : [celCsv(s.cols[i][1], v)])));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `financeiro-${_r.tipo}-${_r.mes}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ── CORREÇÃO EM LOTE (fase 3, 29/11/2026) ──────────────────────
  // Só admin e Nogueira (financeiro_lote_pode). Monta o lote (antes → depois), aprova (gera um código que vale 12 h) e
  // executa no Imoview pelo favorito "Executar lote NSP" (fin-executor.js), na aba do Imoview de quem aprovou.
  const TIPOS_LOTE = {
    reajuste_data: { nome: 'Data do próximo reajuste', pronto: true, desc: 'Ações → Alterar datas → só a data do próximo reajuste. O executor confere a data atual antes de gravar.' },
    bonificacao: { nome: 'Bonificação (desconto)', pronto: false }, taxa_adm: { nome: 'Taxa de administração', pronto: false },
    repasse_ted: { nome: 'Forma de repasse → TED', pronto: false }, linha_dup: { nome: 'Linha repetida no boleto', pronto: false },
    // 30/11: montado na tela "Retorno do banco" (não pelo botão Novo lote)
    cancelar_contrato: { nome: 'Cancelar contrato (sem administração)', pronto: true, viaLista: true, desc: 'Ações → Cancelar do Imoview, com motivo. Para contrato que foi só locação (a imobiliária não administra). O executor confere que o contrato está ativo, cancela, relê e conta as cobranças em aberto antes e depois.' },
    baixa_repasse: { nome: 'Baixa de repasses', pronto: true, viaRetorno: true, desc: 'Quita o repasse do proprietário no Imoview (data do pagamento do Guess), só depois do boleto do locatário baixado e com o valor igual ao do Guess.' },
    baixa_boleto: { nome: 'Baixa de boletos (retorno do banco)', pronto: true, viaRetorno: true, desc: 'Quita a cobrança do locatário no Imoview com o valor e a data do crédito do retorno do banco. Encargos do Imoview zerados (pago em dia) ou = juros cobrados pelo banco. O repasse não é mexido.' },
  };
  // antes → depois de cada item, em texto (tela do lote e planilha)
  const gOrig = i => { const d = i.depois || {}, g = d.guess || (String(d.chave || '').match(/^G(\d+)/) || [])[1]; return g ? ` · Guess ${g}${d.documento ? ' · título ' + d.documento : ''}` : ''; };
  const AD = {
    reajuste_data: i => [br(i.antes.data_proximo_reajuste), br(i.depois.data_proximo_reajuste)],
    cancelar_contrato: i => ['Ativo', 'Cancelado — ' + (i.motivo || '')],
    baixa_repasse: i => [`Repasse venc. ${br(i.antes.vencimento)} · ${R$(i.antes.valor)} em aberto · prop. cód. ${i.antes.cliente || '—'} · mov. ${i.antes.movimento || '—'}`, `Pago ao proprietário ${R$(i.depois.valor_pago)} em ${br(i.depois.data)}${gOrig(i)}`],
    baixa_boleto: i => [`Venc. ${br(i.antes.vencimento)} · ${R$(i.antes.base)} em aberto · mov. ${i.antes.movimento || '—'}`, `Pago ${R$(i.depois.valor_pago)} em ${br(i.depois.data)}${+i.depois.juros > 0 ? ` (juros ${R$(i.depois.juros)})` : ''}${gOrig(i)}`],
  };
  const adTxt = (tipo, i) => (AD[tipo] || AD.reajuste_data)(i);
  const SITL = { rascunho: ['Rascunho', '#475569', '#f1f5f9'], aprovado: ['Aprovado', '#1d4ed8', '#dbeafe'], executando: ['Executando', '#b45309', '#fef3c7'], concluido: ['Concluído', '#047857', '#d1fae5'], cancelado: ['Cancelado', '#64748b', '#f1f5f9'] };
  const SITI = { pendente: ['Pendente', '#475569', '#f1f5f9'], ok: ['Gravado', '#047857', '#d1fae5'], erro: ['Erro', '#b91c1c', '#fee2e2'], pulado: ['Pulado', '#b45309', '#fef3c7'] };
  const EXEC_URL = 'https://novasp.netlify.app/fin-executor.js';
  const BOOKMARK = `javascript:(()=>{const s=document.createElement('script');s.src='${EXEC_URL}?'+Date.now();document.body.appendChild(s)})()`;
  let _lotes = [], _loteAb = null, _novo = null;
  const isoAddMes = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); const u = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(a, m - 1 + n, Math.min(d, u))).toISOString().slice(0, 10); };
  // reajuste: data sugerida. Vencida → mesmo dia/mês no próximo ano a partir de hoje; Guess ≥ 2 meses de diferença → aniversário do Guess + 1 mês
  // (regra PÓS validada na migração: o Imoview reajusta o boleto do mês seguinte ao aniversário), mantendo o dia do Imoview.
  function sugestaoReajuste(c, tipo) {
    const hoje = hojeS(), at = c.data_proximo_reajuste;
    if (tipo === 'reajuste_vencido' && at) { let d = at; while (d < hoje) d = isoAddMes(d, 12); return d; }
    if (tipo === 'reajuste_guess' && c.guess_prox_reajuste && at) {
      const alvo = isoAddMes(c.guess_prox_reajuste, 1), dia = +at.slice(8, 10), [a, m] = alvo.split('-').map(Number);
      const u = new Date(Date.UTC(a, m, 0)).getUTCDate(); return `${a}-${String(m).padStart(2, '0')}-${String(Math.min(dia, u)).padStart(2, '0')}`;
    }
    return '';
  }
  async function lotes() {
    const el = document.getElementById('fin-lotes-root'); if (!el) return;
    if (!podeCorrigirFinanceiroEmLote()) { el.innerHTML = '<div class="card"><div class="cb">Correção em lote: só Rodrigo e Nogueira.</div></div>'; return; }
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try { await carregar(); _lotes = await todos('fin_lotes', '?select=id,tipo,titulo,situacao,criado_por,criado_em,aprovado_por,aprovado_em,executado_por,inicio,fim,resumo&order=id.desc'); }
    catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; return; }
    _loteAb = null; _novo = null; renderLotes();
    if (_abrirLote) { const x = _abrirLote; _abrirLote = null; loteAbrir(x); }   // vindo do Retorno do banco
  }
  let _abrirLote = null;
  function renderLotes() {
    const el = document.getElementById('fin-lotes-root'); if (!el) return;
    el.innerHTML = cab('Correção em lote', 'Monte o lote, confira o antes → depois, aprove e execute no Imoview. Só Rodrigo e Nogueira.') +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${Object.entries(TIPOS_LOTE).map(([k, t]) => t.viaLista ? `<button class="btn btn-p bsm" onclick="Financeiro.loteCancelarNovo()">＋ Novo lote: ${esc(t.nome)}</button>` : t.viaRetorno ? `<button class="btn btn-o bsm" onclick="goTo('fin-retorno')">${esc(t.nome)} → Retorno do banco</button>` : t.pronto
          ? `<button class="btn btn-p bsm" onclick="Financeiro.loteNovo('${k}')">＋ Novo lote: ${esc(t.nome)}</button>`
          : `<button class="btn btn-o bsm" disabled title="Ainda não programado — entra depois de testado">${esc(t.nome)} (em breve)</button>`).join('')}
        <button class="btn btn-p bsm" onclick="Financeiro.loteBolGuess(this)" title="Boletos que o Guess já recebeu (backup) e continuam em aberto no Imoview — fazer ANTES dos repasses">＋ Boletos já pagos no Guess</button>
        <button class="btn btn-p bsm" onclick="Financeiro.loteRepGuess(this)" title="Repasses que o Guess já pagou (backup) e continuam em aberto no Imoview — risco de pagar 2 vezes por TED">＋ Repasses já pagos no Guess</button>
        <button class="btn btn-o bsm" onclick="Financeiro.loteComo()">Como executar no Imoview</button></div>
      <div class="tw tbl"><table><thead><tr><th>Lote</th><th>Tipo</th><th>Situação</th><th>Criado</th><th>Aprovado</th><th>Resultado</th></tr></thead><tbody>
      ${_lotes.length ? _lotes.map(l => { const s = SITL[l.situacao] || SITL.rascunho, r = l.resumo || {};
        return `<tr style="cursor:pointer" onclick="Financeiro.loteAbrir(${l.id})"><td><b>${l.id}</b><br><small style="color:#64748b">${esc(l.titulo)}</small></td><td style="font-size:13px">${esc((TIPOS_LOTE[l.tipo] || {}).nome || l.tipo)}</td>
          <td>${pill(s[0], s[1], s[2])}</td><td style="font-size:12px">${esc(l.criado_por)}<br>${new Date(l.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
          <td style="font-size:12px">${l.aprovado_em ? esc(l.aprovado_por) + '<br>' + new Date(l.aprovado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</td>
          <td style="font-size:12px">${Object.keys(r).length ? Object.entries(r).map(([k, n]) => `${(SITI[k] || [k])[0]}: ${n}`).join(' · ') : '—'}</td></tr>`; }).join('')
        : '<tr><td colspan="6"><div class="empty"><div class="ei">🧾</div><p>Nenhum lote ainda.</p></div></td></tr>'}</tbody></table></div>`;
  }
  function loteComo(codigo) {
    const el = document.getElementById('fin-lotes-root'); if (!el) return;
    const box = document.createElement('div');
    box.innerHTML = `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px" onclick="if(event.target===this)this.remove()">
      <div class="card" style="max-width:620px;width:100%;padding:18px 20px;max-height:90vh;overflow:auto">
        <div style="font-size:17px;font-weight:700;margin-bottom:8px">Como executar o lote no Imoview</div>
        ${codigo ? `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:10px 12px;margin-bottom:12px">Código do lote (vale 12 horas, aparece <b>só agora</b>):
          <div style="display:flex;gap:6px;margin-top:6px"><input class="fc" readonly value="${esc(codigo)}" style="font-family:monospace" onclick="this.select()"><button class="btn btn-o bsm" onclick="navigator.clipboard.writeText('${esc(codigo)}');toast('Código copiado.','ok')">Copiar</button></div></div>` : ''}
        <ol style="padding-left:18px;line-height:1.6;font-size:14px">
          <li><b>Uma vez só:</b> arraste este botão para a barra de favoritos do navegador → <a href="${esc(BOOKMARK)}" onclick="toast('Arraste para a barra de favoritos (não clique aqui).','err');return false" style="display:inline-block;padding:4px 10px;border-radius:6px;background:#047857;color:#fff;text-decoration:none;font-weight:600">Executar lote NSP</a>
            <br><small style="color:#64748b">Sem a barra? Cmd+Shift+B mostra. Também dá para criar um favorito novo e colar no endereço o texto do botão “Copiar favorito”.</small> <button class="btn btn-o bsm" onclick="navigator.clipboard.writeText(${esc(JSON.stringify(BOOKMARK))});toast('Copiado.','ok')">Copiar favorito</button></li>
          <li>Abra o <b>Imoview</b> (app.imoview.com.br) e entre com o <b>seu</b> usuário.</li>
          <li>Com o Imoview aberto, clique no favorito <b>Executar lote NSP</b>: abre um painel verde no canto da tela.</li>
          <li>Cole o código do lote, clique em <b>Abrir</b> e depois em <b>Gravar só o 1º (teste)</b>. Confira esse contrato no Imoview.</li>
          <li>Estando certo, clique em <b>Gravar todos</b>. Deixe a aba aberta até terminar (pode usar outras abas). O resultado aparece aqui no lote.</li></ol>
        <div style="font-size:12px;color:#64748b">O executor só grava o que está no lote aprovado e confere cada contrato antes: se o Imoview estiver diferente do que o portal viu, ele pula e avisa. Se a sessão do Imoview cair, entre de novo, clique no favorito e cole o mesmo código — ele continua de onde parou.</div>
        <div style="text-align:right;margin-top:12px"><button class="btn btn-p" onclick="this.closest('[style*=fixed]').remove()">Fechar</button></div></div></div>`;
    document.body.appendChild(box.firstElementChild);
  }
  // ── repasses já pagos pelo Guess (backup) e em aberto no Imoview (30/11) ──
  // Pendência "guess_repasse_aberto": o proprietário já recebeu pelo Guess, mas o repasse segue aberto no Imoview → risco de TED em dobro.
  // Entra no lote só o repasse (por proprietário e mês) cujo valor no Imoview = soma paga pelo Guess àquele proprietário naquele mês,
  // com o locatário já quitado no Imoview. Executa com o mesmo tipo baixa_repasse (data = pagamento no Guess).
  // ── boletos já pagos pelo Guess (backup) e em aberto no Imoview (01/12/2026) ──
  // Pendência "guess_pago_aberto". Entra no lote o mês com UMA cobrança aberta no Imoview e UM boleto pago no Guess, quando o valor do
  // mês no Imoview (sem multa/juros) = pago no Guess, ou quando a diferença é EXATAMENTE o acréscimo (multa/juros) do boleto no Guess
  // — essa diferença entra como juros. Diferença por item que falta no Imoview (condomínio, água…) fica para a baixa à mão. Executa com baixa_boleto:
  // quita a cobrança do locatário com o valor e a data de pagamento do Guess (forma Boleto, conta 2). Fazer ANTES do lote de repasses.
  // Guess ligado a 2+ contratos do Imoview (código auxiliar repetido: contrato duplicado ou renovado) → fica fora do lote, à mão (01/12/2026)
  async function guessDuplicados(gs) {
    const n = new Map();
    for (let i = 0; i < gs.length; i += 150) (await todos('imoview_contratos', `?select=codigo,codigo_auxiliar&codigo_auxiliar=in.(${gs.slice(i, i + 150).join(',')})`))
      .forEach(c => n.set(String(c.codigo_auxiliar), (n.get(String(c.codigo_auxiliar)) || 0) + 1));
    return new Set([...n].filter(([, q]) => q > 1).map(([g]) => g));
  }
  async function loteBolGuess(btn) {
    if (!podeCorrigirFinanceiroEmLote()) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Montando…'; }
    try {
      await carregar(true);
      const corte = (_gCarga || {}).dados_ate; if (!corte) throw new Error('base do Guess não carregada');
      const al = _alertas.filter(a => a.tipo === 'guess_pago_aberto' && situ(a) !== 'ignorado' && a.guess);
      if (!al.length) { toast('Nenhuma pendência de boleto pago no Guess e aberto no Imoview.', 'ok'); return; }
      const gDe = new Map(al.map(a => [a.contrato, a.guess])), gs = [...new Set(al.map(a => a.guess))], cts = [...gDe.keys()], GB = new Map(), M = [];
      for (let i = 0; i < gs.length; i += 150) (await todos('guess_fin_boletos', `?select=contrato,competencia,documento,vencimento,pagamento,total_pago,acrescimo,status&status=eq.P&pagamento=lte.${corte}&contrato=in.(${gs.slice(i, i + 150).join(',')})`))
        .forEach(b => { const k = b.contrato + '|' + b.competencia; if (!GB.has(k)) GB.set(k, []); GB.get(k).push(b); });
      for (let i = 0; i < cts.length; i += 150) M.push(...await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,quitacoes,detalhes&contrato=in.(${cts.slice(i, i + 150).join(',')})${LOC}&vencimento=lte.${corte}`));
      const abertas = new Map(); M.filter(m => !pagoEm(m)).forEach(m => { const k = m.contrato + '|' + m.vencimento.slice(0, 7); if (!abertas.has(k)) abertas.set(k, []); abertas.get(k).push(m); });
      const itens = [], fora = { duas: 0, valor: 0, dup: 0 }, soma_ = { igual: 0, juros: 0 }, DUP = await guessDuplicados(gs);
      for (const [k, ms] of abertas) {
        const [ct, comp] = k.split('|'), g = gDe.get(+ct), bs = GB.get(g + '|' + comp) || [];
        if (!bs.length) continue;
        if (DUP.has(String(g))) { fora.dup++; continue; }
        if (ms.length !== 1 || bs.length !== 1) { fora.duas++; continue; }
        const m = ms[0], b = bs[0], base = baseMov(m), pago = +Number(b.total_pago || 0).toFixed(2);
        if (!(base > 0) || !(pago > 0)) { fora.valor++; continue; }
        let juros = 0;
        if (Math.abs(base - pago) <= 0.02) soma_.igual++;
        else if (pago > base && Number(b.acrescimo) > 0 && Math.abs((pago - base) - Number(b.acrescimo)) <= 0.05) { juros = +(pago - base).toFixed(2); soma_.juros++; }
        else { fora.valor++; continue; }
        itens.push({ contrato: m.contrato, antes: { movimento: m.codigo, vencimento: m.vencimento, base },
          depois: { chave: `G${g}|${comp}`, guess: g, documento: b.documento || '', venc_guess: b.vencimento || '', valor_pago: pago, data: b.pagamento, juros }, motivo: `Pago no Guess em ${br(b.pagamento)} (backup até ${br(corte)})` });
      }
      if (!itens.length) { toast(`Nenhum boleto bate com o Imoview (${fora.valor} com valor diferente, ${fora.duas} com 2+ cobranças/boletos no mês).`, 'err'); return; }
      if (!confirm(`${itens.length} boletos já pagos no Guess batem com o Imoview (${R$(soma(itens, i => i.depois.valor_pago))}): ${soma_.igual} com valor igual e ${soma_.juros} pagos com multa/juros.\nFicam fora, para baixar à mão: ${fora.valor} com valor do mês diferente, ${fora.duas} com 2+ cobranças ou boletos no mesmo mês e ${fora.dup} de contrato do Guess ligado a 2+ contratos no Imoview.\n\nMontar o lote como rascunho?`)) return;
      const resp = await db._fetch(SBU + '/rest/v1/fin_lotes?select=id', { method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ tipo: 'baixa_boleto', titulo: `Boletos já pagos no Guess (backup até ${br(corte)}) — ${itens.length} boletos`, criado_por: quem() }) });
      const b = await resp.json().catch(() => null); if (!resp.ok) throw new Error((b && b.message) || resp.status);
      const id = b[0].id;
      for (let i = 0; i < itens.length; i += 300) {
        const r2 = await db._fetch(SBU + '/rest/v1/fin_lote_itens', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(itens.slice(i, i + 300).map(x => ({ lote_id: id, ...x }))) });
        if (!r2.ok) { await db._fetch(SBU + '/rest/v1/fin_lotes?id=eq.' + id, { method: 'DELETE' }); throw new Error('itens não gravados (' + r2.status + ')'); }
      }
      toast(`Lote ${id} montado como rascunho. Confira e aprove.`, 'ok'); await lotes(); loteAbrir(id);
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
    finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = '＋ Boletos já pagos no Guess'; } }
  }

  async function loteRepGuess(btn) {
    if (!podeCorrigirFinanceiroEmLote()) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Montando…'; }
    try {
      await carregar(true);
      const corte = (_gCarga || {}).dados_ate; if (!corte) throw new Error('base do Guess não carregada');
      const al = _alertas.filter(a => a.tipo === 'guess_repasse_aberto' && situ(a) !== 'ignorado' && a.guess);
      if (!al.length) { toast('Nenhuma pendência de repasse pago no Guess e aberto no Imoview.', 'ok'); return; }
      const gDe = new Map(al.map(a => [a.contrato, a.guess])), gs = [...new Set(al.map(a => a.guess))], cts = [...gDe.keys()], GB = new Map(), M = [];
      for (let i = 0; i < gs.length; i += 150) (await todos('guess_fin_boletos', `?select=contrato,competencia,repasses&contrato=in.(${gs.slice(i, i + 150).join(',')})`))
        .forEach(b => { const k = b.contrato + '|' + b.competencia; if (!GB.has(k)) GB.set(k, []); GB.get(k).push(...(b.repasses || [])); });
      for (let i = 0; i < cts.length; i += 150) M.push(...await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,quitacoes,repasses&contrato=in.(${cts.slice(i, i + 150).join(',')})${LOC}&vencimento=lte.${corte}`));
      const itens = [], fora = { dono: 0, valor: 0, dup: 0 }, vistos = new Set(), DUP = await guessDuplicados(gs);
      for (const m of M) {
        if (!pagoEm(m)) continue;
        const g = gDe.get(m.contrato), comp = m.vencimento.slice(0, 7), gr = (GB.get(g + '|' + comp) || []).filter(r => r.pago_em && r.pago_em <= corte);
        if (!gr.length) continue;
        if (DUP.has(String(g))) { fora.dup++; continue; }
        for (const r of (m.repasses || []).filter(r => (r.saldo || 0) < 0 && !r.pagamento)) {
          const best = gr.map(x => ({ x, s: nomeSim(x.nome, r.nome) })).sort((a, b) => b.s - a.s)[0];
          if (!best || best.s < 0.5) { fora.dono++; continue; }
          const doDono = gr.filter(x => x.proprietario === best.x.proprietario), gv = +soma(doDono, x => x.valor).toFixed(2), iv = +(-Number(r.saldo)).toFixed(2);
          if (Math.abs(gv - iv) > 0.02) { fora.valor++; continue; }
          const chave = `G${g}|${comp}|${r.cliente}`; if (vistos.has(chave)) continue; vistos.add(chave);
          const data = doDono.map(x => x.pago_em).sort().pop();
          itens.push({ contrato: m.contrato, antes: { movimento: m.codigo, cliente: r.cliente, vencimento: m.vencimento, valor: iv, prop_guess: best.x.proprietario },
            depois: { chave, guess: g, valor_pago: gv, data }, motivo: `Repasse já pago pelo Guess em ${br(data)} (backup até ${br(corte)})` });
        }
      }
      if (!itens.length) { toast(`Nenhum repasse bate com o Guess (${fora.dono} sem proprietário que case, ${fora.valor} com valor diferente).`, 'err'); return; }
      if (!confirm(`${itens.length} repasses já pagos pelo Guess batem com o Imoview (${R$(soma(itens, i => i.depois.valor_pago))}).\nFicam fora, para baixar à mão: ${fora.dono} sem proprietário que case pelo nome, ${fora.valor} com valor diferente e ${fora.dup} de contrato do Guess ligado a 2+ contratos no Imoview.\n\nMontar o lote como rascunho?`)) return;
      const resp = await db._fetch(SBU + '/rest/v1/fin_lotes?select=id', { method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ tipo: 'baixa_repasse', titulo: `Repasses já pagos no Guess (backup até ${br(corte)}) — ${itens.length} repasses`, criado_por: quem() }) });
      const b = await resp.json().catch(() => null); if (!resp.ok) throw new Error((b && b.message) || resp.status);
      const id = b[0].id, r2 = await db._fetch(SBU + '/rest/v1/fin_lote_itens', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(itens.map(i => ({ lote_id: id, ...i }))) });
      if (!r2.ok) { await db._fetch(SBU + '/rest/v1/fin_lotes?id=eq.' + id, { method: 'DELETE' }); throw new Error('itens não gravados (' + r2.status + ')'); }
      toast(`Lote ${id} montado como rascunho. Confira e aprove.`, 'ok'); await lotes(); loteAbrir(id);
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
    finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = '＋ Repasses já pagos no Guess'; } }
  }

  // ── lote de CANCELAR CONTRATO (02/12/2026): contratos só de locação que o Imoview segue cobrando ──
  function loteCancelarNovo() {
    const el = document.getElementById('fin-lotes-root'); if (!el) return;
    el.innerHTML = cab('Novo lote: Cancelar contrato (sem administração)', esc(TIPOS_LOTE.cancelar_contrato.desc)) +
      `<div class="card" style="padding:12px 14px;display:grid;gap:8px">
        <label style="font-size:13px">Motivo (vai no campo “motivo” do Imoview) <input class="fc" id="fin-canc-motivo" value="Contrato sem administração (só locação) — cobrança encerrada pela imobiliária"></label>
        <label style="font-size:13px">Contratos (código do Imoview ou “G ” + nº do Guess), um por linha ou separados por vírgula
          <textarea class="fc" id="fin-canc-lista" rows="6" style="font-family:monospace;font-size:12px"></textarea></label>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn btn-o" onclick="Financeiro.lotes()">Voltar</button><button class="btn btn-p" onclick="Financeiro.loteCancelarSalvar()">Conferir e salvar rascunho</button></div>
        <div style="font-size:12px;color:#64748b">Cancelar não tem volta pelo portal. Depois de aprovar, rode “Gravar só o 1º (teste)” e confira no Imoview o que aconteceu com as cobranças daquele contrato antes de gravar os outros.</div></div>`;
  }
  async function loteCancelarSalvar() {
    const C = await contratosFull(), porGuess = new Map(); C.forEach(c => { const g = String(c.codigo_auxiliar || '').replace(/\D/g, ''); if (g) porGuess.set(g, porGuess.has(g) ? null : c); });
    const toks = (document.getElementById('fin-canc-lista').value || '').split(/[\n,;]+/).map(s => s.trim()).filter(Boolean), ok = [], ruins = [];
    toks.forEach(x => { const m = x.match(/^(g\s*)?(\d+)$/i); if (!m) { ruins.push(x); return; } const c = m[1] ? porGuess.get(m[2]) : C.get(+m[2]);
      if (!c) { ruins.push(x + (m[1] && porGuess.get(m[2]) === null ? ' (Guess em 2 contratos)' : ' (não está ativo no Imoview)')); return; } if (!ok.some(o => o.codigo === c.codigo)) ok.push(c); });
    if (!ok.length) { toast('Nenhum contrato ativo na lista' + (ruins.length ? ': ' + ruins.slice(0, 4).join(' | ') : ''), 'err'); return; }
    const motivo = document.getElementById('fin-canc-motivo').value.trim() || 'Contrato sem administração';
    if (!confirm(`Montar o lote para CANCELAR ${ok.length} contrato(s) no Imoview?` + (ruins.length ? `\n${ruins.length} linha(s) ficaram de fora: ${ruins.slice(0, 5).join(' | ')}` : '') + '\nFica como rascunho para você conferir e aprovar.')) return;
    try {
      const r = await db._fetch(SBU + '/rest/v1/fin_lotes?select=id', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ tipo: 'cancelar_contrato', titulo: `Cancelar ${ok.length} contrato(s) sem administração — ${new Date().toLocaleDateString('pt-BR')}`, criado_por: quem() }) });
      const b = await r.json().catch(() => null); if (!r.ok) throw new Error((b && b.message) || r.status);
      const id = b[0].id;
      const r2 = await db._fetch(SBU + '/rest/v1/fin_lote_itens', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(ok.map(c => ({ lote_id: id, contrato: c.codigo, antes: { situacao: 'Ativo' }, depois: { acao: 'cancelar', chave: 'cancelar' }, motivo }))) });
      if (!r2.ok) { await db._fetch(SBU + '/rest/v1/fin_lotes?id=eq.' + id, { method: 'DELETE' }); throw new Error('itens não gravados (' + r2.status + ')'); }
      toast(`Lote ${id} salvo como rascunho.`, 'ok'); await lotes(); loteAbrir(id);
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }

  // ── novo lote ──
  async function loteNovo(tipo) {
    _novo = { tipo, titulo: '', motivo: 'Correção da data do próximo reajuste — lote do portal NSP', itens: [] };
    const C = await contratosFull();
    if (tipo === 'reajuste_data') {
      const vistos = new Set();
      _alertas.filter(a => (a.tipo === 'reajuste_vencido' || a.tipo === 'reajuste_guess') && situ(a) === 'aberto').forEach(a => {
        const c = C.get(a.contrato); if (!c || vistos.has(c.codigo)) return; vistos.add(c.codigo);
        _novo.itens.push({ contrato: c.codigo, atual: c.data_proximo_reajuste || '', nova: sugestaoReajuste(c, a.tipo), origem: nomeTipo(a.tipo, a), marcado: true });
      });
      _novo.titulo = 'Data do próximo reajuste — ' + new Date().toLocaleDateString('pt-BR');
    }
    renderNovo();
  }
  function renderNovo() {
    const el = document.getElementById('fin-lotes-root'); if (!el || !_novo) return;
    const t = TIPOS_LOTE[_novo.tipo], sel = _novo.itens.filter(i => i.marcado && i.nova && i.nova !== i.atual);
    el.innerHTML = cab('Novo lote: ' + esc(t.nome), esc(t.desc)) +
      `<div class="card" style="padding:12px 14px;margin-bottom:12px;display:grid;gap:8px">
        <label style="font-size:13px">Título <input class="fc" value="${esc(_novo.titulo)}" oninput="Financeiro.loteCampo('titulo',this.value)"></label>
        <label style="font-size:13px">Motivo (vai no campo “motivo” do Imoview) <input class="fc" value="${esc(_novo.motivo)}" oninput="Financeiro.loteCampo('motivo',this.value)"></label>
        <details><summary style="cursor:pointer;font-size:13px;color:#2563eb">Colar uma lista de contratos (código do Imoview ou nº do Guess ; nova data)</summary>
          <textarea class="fc" id="fin-lote-colar" rows="5" placeholder="2820;25/11/2027&#10;G 9661;25/11/2027" style="margin-top:6px;font-family:monospace;font-size:12px"></textarea>
          <button class="btn btn-o bsm" style="margin-top:6px" onclick="Financeiro.loteColar()">Adicionar à lista</button>
          <div style="font-size:12px;color:#64748b;margin-top:4px">Uma linha por contrato. Para usar o nº do Guess, comece com “G ”. Data como dd/mm/aaaa.</div></details></div>
      <div class="tw tbl"><table><thead><tr><th style="width:30px"><input type="checkbox" ${_novo.itens.length && _novo.itens.every(i => i.marcado) ? 'checked' : ''} onchange="Financeiro.loteMarcar(-1,this.checked)"></th><th>Contrato</th><th>Imóvel / locatário</th><th>Origem</th><th>Data atual no Imoview</th><th>Nova data</th></tr></thead><tbody>
      ${_novo.itens.length ? _novo.itens.map((i, k) => { const c = _ctr.get(i.contrato) || {}; const igual = i.nova && i.nova === i.atual;
        return `<tr${i.marcado ? '' : ' style="opacity:.5"'}><td><input type="checkbox" ${i.marcado ? 'checked' : ''} onchange="Financeiro.loteMarcar(${k},this.checked)"></td>
          <td><b>${i.contrato}</b>${c.codigo_auxiliar ? `<br><small style="color:#64748b">Guess ${esc(c.codigo_auxiliar)}</small>` : ''}</td>
          <td style="font-size:12px">${esc(c.endereco || '')}<br><small style="color:#64748b">${esc(c.locatario_nome || '')}</small></td><td style="font-size:12px">${esc(i.origem)}</td>
          <td>${br(i.atual)}</td><td><input type="date" class="fc" style="padding:4px 6px;font-size:13px;max-width:160px" value="${esc(i.nova)}" onchange="Financeiro.loteData(${k},this.value)">${igual ? '<br><small style="color:#b45309">igual à atual</small>' : ''}</td></tr>`; }).join('')
        : '<tr><td colspan="6"><div class="empty"><div class="ei">📭</div><p>Nenhum contrato com ponto de reajuste em aberto. Cole uma lista acima.</p></div></td></tr>'}</tbody></table></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn btn-o" onclick="Financeiro.lotes()">Cancelar</button>
        <button class="btn btn-p" ${sel.length ? '' : 'disabled'} onclick="Financeiro.loteSalvar()">Salvar rascunho (${sel.length} contrato${sel.length === 1 ? '' : 's'})</button></div>
      <div style="font-size:12px;color:#64748b;margin-top:6px">A sugestão segue a regra da migração: vencida → mesmo dia no próximo aniversário; diferente do Guess → aniversário do Guess + 1 mês (o Imoview reajusta o boleto seguinte), mantendo o dia do Imoview. Confira antes de salvar.</div>`;
  }
  function loteCampo(k, v) { if (_novo) _novo[k] = v; }
  function loteMarcar(k, v) { if (!_novo) return; if (k < 0) _novo.itens.forEach(i => { i.marcado = v; }); else _novo.itens[k].marcado = v; renderNovo(); }
  function loteData(k, v) { if (_novo) { _novo.itens[k].nova = v; renderNovo(); } }
  async function loteColar() {
    const C = await contratosFull(), porGuess = new Map(), dupG = new Set();
    C.forEach(c => { const g = String(c.codigo_auxiliar).replace(/\D/g, ''); if (!g) return; if (porGuess.has(g)) dupG.add(g); porGuess.set(g, c); });
    const linhas = (document.getElementById('fin-lote-colar').value || '').split(/\n+/).map(s => s.trim()).filter(Boolean); let ok = 0; const ruins = [];
    linhas.forEach(l => {
      const m = l.match(/^(g\s*)?(\d+)\s*[;,\t ]\s*(\d{2})\/(\d{2})\/(\d{4})$/i); if (!m) { ruins.push(l); return; }
      if (m[1] && dupG.has(m[2])) { ruins.push(l + ' (nº do Guess em mais de um contrato — use o código do Imoview)'); return; }
      const c = m[1] ? porGuess.get(m[2]) : C.get(+m[2]); if (!c) { ruins.push(l + ' (contrato ativo não encontrado)'); return; }
      const nova = `${m[5]}-${m[4]}-${m[3]}`, j = _novo.itens.find(i => i.contrato === c.codigo);
      if (j) { j.nova = nova; j.marcado = true; } else _novo.itens.push({ contrato: c.codigo, atual: c.data_proximo_reajuste || '', nova, origem: 'lista colada', marcado: true }); ok++;
    });
    renderNovo(); toast(`${ok} contrato(s) na lista` + (ruins.length ? ` · ${ruins.length} linha(s) não entenderam: ${ruins.slice(0, 3).join(' | ')}` : ''), ruins.length ? 'err' : 'ok');
  }
  async function loteSalvar() {
    const sel = _novo.itens.filter(i => i.marcado && i.nova && i.nova !== i.atual);
    if (!sel.length) return;
    try {
      const r = await db._fetch(SBU + '/rest/v1/fin_lotes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ tipo: _novo.tipo, titulo: _novo.titulo || '', criado_por: quem() }) });
      const b = await r.json().catch(() => null); if (!r.ok) throw new Error((b && b.message) || r.status);
      const id = b[0].id;
      const itens = sel.map(i => ({ lote_id: id, contrato: i.contrato, antes: { data_proximo_reajuste: i.atual || null }, depois: { data_proximo_reajuste: i.nova }, motivo: _novo.motivo || '' }));
      const r2 = await db._fetch(SBU + '/rest/v1/fin_lote_itens', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(itens) });
      if (!r2.ok) { const e = await r2.json().catch(() => null); throw new Error((e && e.message) || r2.status); }
      toast(`Lote ${id} salvo como rascunho. Confira e aprove.`, 'ok'); _novo = null; await lotes(); loteAbrir(id);
    } catch (e) { toast('Erro ao salvar: ' + e.message, 'err'); }
  }
  // ── lote aberto ──
  async function loteAbrir(id) {
    const el = document.getElementById('fin-lotes-root'); if (!el) return;
    try {
      const [[l], itens] = await Promise.all([db.get('fin_lotes', `?select=*&id=eq.${+id}`), todos('fin_lote_itens', `?select=*&lote_id=eq.${+id}&order=id`)]);
      if (!l) { toast('Lote não encontrado.', 'err'); return; }
      const C = await contratosFull();
      _loteAb = { l, itens }; const s = SITL[l.situacao] || SITL.rascunho, n = {}; itens.forEach(i => { n[i.situacao] = (n[i.situacao] || 0) + 1; });
      const confirma = i => { if (l.tipo !== 'reajuste_data' || i.situacao !== 'ok') return ''; const c = C.get(i.contrato); if (!c) return '';
        return c.data_proximo_reajuste === i.depois.data_proximo_reajuste ? '<br><small style="color:#047857">✓ confirmado na atualização do Imoview</small>' : '<br><small style="color:#64748b">aguardando a próxima atualização</small>'; };
      el.innerHTML = cab(`Lote ${l.id} · ${esc((TIPOS_LOTE[l.tipo] || {}).nome || l.tipo)}`, esc(l.titulo)) +
        `<div class="card" style="padding:12px 14px;margin-bottom:12px;font-size:13px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>${pill(s[0], s[1], s[2])} · criado por ${esc(l.criado_por)} em ${new Date(l.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
            ${l.aprovado_em ? ` · aprovado por <b>${esc(l.aprovado_por)}</b> em ${new Date(l.aprovado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
            ${l.executado_por ? ` · executado na aba de ${esc(l.executado_por)}` : ''}${l.token_expira && new Date(l.token_expira) > new Date() ? ` · código vale até ${new Date(l.token_expira).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
            <br>${Object.entries(n).map(([k, v]) => `${(SITI[k] || [k])[0]}: <b>${v}</b>`).join(' · ')}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-start"><button class="btn btn-o bsm" onclick="Financeiro.lotes()">← Lotes</button>
            ${l.situacao === 'rascunho' ? `<button class="btn btn-o bsm" onclick="Financeiro.loteExcluir(${l.id})">Excluir rascunho</button><button class="btn btn-p bsm" onclick="Financeiro.loteAprovar(${l.id})">Aprovar e gerar código</button>` : ''}
            ${['aprovado', 'executando'].includes(l.situacao) && n.pendente ? `<button class="btn btn-o bsm" onclick="Financeiro.loteAprovar(${l.id})">Gerar novo código</button><button class="btn btn-o bsm" onclick="Financeiro.loteCancelar(${l.id})">Cancelar lote</button>` : ''}
            <button class="btn btn-o bsm" onclick="Financeiro.loteCsv()">Planilha</button></div></div>
        <div class="tw tbl"><table><thead><tr><th>Contrato</th><th>Imóvel / locatário</th><th>Antes</th><th>Depois</th><th>Situação</th></tr></thead><tbody>
        ${itens.map(i => { const c = _ctr.get(i.contrato) || {}, si = SITI[i.situacao] || SITI.pendente;
          return `<tr><td><a href="#" onclick="Financeiro.ficha(${i.contrato});return false"><b>${i.contrato}</b></a>${c.codigo_auxiliar ? `<br><small style="color:#64748b">Guess ${esc(c.codigo_auxiliar)}</small>` : ''}</td>
            <td style="font-size:12px">${esc(c.endereco || '')}<br><small style="color:#64748b">${esc(c.locatario_nome || '')}</small></td>
            <td style="font-size:12px">${esc(adTxt(l.tipo, i)[0])}</td><td style="font-size:12px"><b>${esc(adTxt(l.tipo, i)[1])}</b></td>
            <td style="font-size:12px">${pill(si[0], si[1], si[2])}${i.mensagem ? '<br>' + esc(i.mensagem) : ''}${confirma(i)}</td></tr>`; }).join('')}</tbody></table></div>
        ${l.situacao === 'rascunho' ? '<div style="font-size:12px;color:#64748b;margin-top:8px">Depois de aprovado, o lote não muda mais. Para alterar, exclua o rascunho e monte outro.</div>' : ''}`;
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function loteAprovar(id) {
    const novo = _loteAb && _loteAb.l.situacao !== 'rascunho';
    if (!confirm(novo ? 'Gerar um código novo? O anterior deixa de valer.' : `Aprovar o lote ${id}? Depois de aprovado ele não muda mais e pode ser executado no Imoview.`)) return;
    try {
      const r = await db._fetch(SBU + '/rest/v1/rpc/financeiro_lote_aprovar', { method: 'POST', body: JSON.stringify({ p_lote: +id }) });
      const b = await r.json().catch(() => null); if (!r.ok) throw new Error((b && b.message) || r.status);
      await loteAbrir(id); loteComo(String(b));
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function loteCancelar(id) {
    if (!confirm('Cancelar o lote? O código deixa de valer. O que já foi gravado no Imoview continua gravado.')) return;
    try { const r = await db._fetch(SBU + '/rest/v1/rpc/financeiro_lote_cancelar', { method: 'POST', body: JSON.stringify({ p_lote: +id }) }); if (!r.ok) throw new Error(r.status); loteAbrir(id); }
    catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function loteExcluir(id) {
    if (!confirm('Excluir este rascunho?')) return;
    try { const r = await db._fetch(SBU + '/rest/v1/fin_lotes?id=eq.' + (+id), { method: 'DELETE' }); if (!r.ok) throw new Error(r.status); lotes(); }
    catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  function loteCsv() {
    if (!_loteAb) return; const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const linhas = [['Lote', 'Contrato', 'Guess', 'Imóvel', 'Locatário', 'Antes', 'Depois', 'Situação', 'Mensagem', 'Executado em']].concat(_loteAb.itens.map(i => { const c = _ctr.get(i.contrato) || {};
      return [_loteAb.l.id, i.contrato, c.codigo_auxiliar, c.endereco, c.locatario_nome, ...adTxt(_loteAb.l.tipo, i), (SITI[i.situacao] || [i.situacao])[0], i.mensagem, i.executado_em ? new Date(i.executado_em).toLocaleString('pt-BR') : '']; }));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `lote-${_loteAb.l.id}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ── RETORNO DO BANCO (30/11/2026) ──────────────────────────────
  // O financeiro sobe todo dia os PDFs do Guess: "Processamento do arquivo de retorno bancário" (boletos) e "Retorno de pagamento
  // eletrônico" (repasses). Leitura NO NAVEGADOR (pdf.js), pela posição dos textos; só grava se a soma das linhas bater com o total
  // impresso no relatório. Boletos liquidados → conferência com o Imoview (doc do Guess → contrato → cobrança do mesmo vencimento)
  // → lote "baixa_boleto" (Correção em lote, executor na aba do Imoview). Repasses: registro e consulta (falta o detalhe por contrato).
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  const script = (src, glob) => window[glob] ? Promise.resolve() : new Promise((ok, err) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => err(new Error('não consegui carregar o leitor de PDF')); document.head.appendChild(s); });
  const RetPDF = (function () {
    const num = s => { const v = parseFloat(String(s || '').replace(/\./g, '').replace(',', '.')); return isNaN(v) ? null : v; };
    const iso = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m && m[3] !== '1899' ? `${m[3]}-${m[2]}-${m[1]}` : null; };
    // agrupa os textos de cada linha do relatório (inclui a 2ª linha quebrada logo abaixo, ex.: "23/11/202" + "6")
    function linhas(its, ehLinha, topo, fundo) {
      const rs = its.filter(ehLinha).map(x => ({ y: x.y, c: [] })).sort((a, b) => b.y - a.y);
      its.forEach(x => { if (x.y >= topo || x.y <= fundo) return; let best = null;
        for (const r of rs) { const d = r.y - x.y; if (d >= -2.5 && d < 13 && (!best || d < best.y - x.y)) best = r; }
        if (best) best.c.push(x); });
      return rs;
    }
    const ord = (r, a, b) => r.c.filter(x => x.x >= a && x.x < b).sort((p, q) => q.y - p.y || p.x - q.x).map(x => x.s.trim());
    const col = (r, a, b) => ord(r, a, b).join(' ').replace(/\s+/g, ' ').trim(), colJ = (r, a, b) => ord(r, a, b).join('');
    function cobranca(its) {
      const pags = [...new Set(its.map(x => x.p))], out = { tipo: 'cobranca', linhas: [], total: null };
      const p1 = its.filter(x => x.p === pags[0]);
      const lado = lb => { const l = p1.find(x => x.s.startsWith(lb)); const v = l && p1.filter(x => Math.abs(x.y - l.y) < 2 && x.x > l.x + 40).sort((a, b) => a.x - b.x)[0]; return v ? v.s.trim() : ''; };
      out.numero = lado('Número Arquivo Retorno'); out.data = iso(lado('Data Processamento'));
      for (const p of pags) {
        const P = its.filter(x => x.p === p), h = P.find(x => x.s.trim() === 'Locatário'); if (!h) continue;
        const tot = P.find(x => x.x < 45 && x.y < h.y && /^\d+$/.test(x.s.trim())), inc = P.find(x => /^INCONSIST/.test(x.s));
        if (tot) { const tl = P.filter(x => Math.abs(x.y - tot.y) < 2); out.total = { linhas: +tot.s.trim(), valor: num((tl.find(x => x.x > 440 && x.x < 528) || {}).s), pago: num((tl.find(x => x.x >= 570 && x.x < 650) || {}).s) }; }
        // 03/12/2026: boletos emitidos pelo Imoview vêm com o nº curto do Imoview (ex.: 856) no lugar do doc do Guess (00643928-4).
        // O total do relatório também é um número solto, mas fica mais à esquerda (x < 45) — por isso o x >= 45 nos números curtos.
        linhas(P, x => x.x < 100 && x.y < h.y - 2 && (/^(\d{8}-\d|S\/IDENTIF\.?)$/.test(x.s.trim()) || (x.x >= 45 && /^\d{1,7}$/.test(x.s.trim()))), h.y - 2, Math.max(tot ? tot.y + 2 : -1, inc ? inc.y : -1)).forEach(r => {
          const d = col(r, 0, 100); if (!d) return;
          out.linhas.push({ doc: /^\d/.test(d) ? d : '', imv: /^\d{1,7}$/.test(d) || undefined, nn: col(r, 100, 170), locatario: col(r, 170, 370), vencimento: iso(col(r, 370, 420)), credito: iso(col(r, 420, 465)),
            valor: num(col(r, 465, 528)), pagto: iso(colJ(r, 528, 570)), pago: num(col(r, 570, 650)), oc: col(r, 650, 668), ocorrencia: col(r, 668, 780) });
        });
      }
      return out;
    }
    function repasse(its) {
      const pags = [...new Set(its.map(x => x.p))], out = { tipo: 'repasse', linhas: [], total: null };
      for (const p of pags) {
        const P = its.filter(x => x.p === p), h = P.find(x => x.s.trim() === 'Documento') || P.find(x => /Retorno de pagamento eletr/i.test(x.s)); if (!h) continue;
        const tp = P.find(x => /^Total pago/.test(x.s.trim()));
        if (tp) out.total = { pago: num((P.filter(x => Math.abs(x.y - tp.y) < 2 && x.x > tp.x + 20)[0] || {}).s) };
        linhas(P, x => x.x < 60 && x.y < h.y - 2 && /^\d{8}-\d/.test(x.s.trim()), h.y - 2, tp ? tp.y + 2 : -1).forEach(r => {
          let nome = col(r, 98, 226), banco = col(r, 226, 247); const m = !banco && nome.match(/^(.*) (\d{3})$/); if (m) { nome = m[1]; banco = m[2]; }
          // agência e conta NÃO são guardadas
          out.linhas.push({ doc: (col(r, 0, 98).match(/\d{8}-\d/) || [''])[0], proprietario: nome, banco, vencimento: iso(col(r, 380, 435)), pagamento: iso(col(r, 435, 490)),
            modalidade: col(r, 490, 590), mensagem: col(r, 590, 720), status: col(r, 720, 765), valor: num(col(r, 765, 900)) });
        });
      }
      out.data = (out.linhas[0] || {}).pagamento || null;
      if (out.total) out.total.linhas = out.linhas.length;
      out.numero = out.data && out.total ? `PG-${out.data}-${out.total.pago}` : '';
      return out;
    }
    async function ler(buf) {
      await script(PDFJS + 'pdf.min.js', 'pdfjsLib'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise, its = [];
      for (let i = 1; i <= pdf.numPages; i++) (await (await pdf.getPage(i)).getTextContent()).items.forEach(x => { if (x.str && x.str.trim()) its.push({ p: i, x: x.transform[4], y: x.transform[5], s: x.str }); });
      if (its.some(x => /PROCESSAMENTO DO ARQUIVO DE RETORNO/i.test(x.s))) return cobranca(its);
      if (its.some(x => /Retorno de pagamento eletr/i.test(x.s))) return repasse(its);
      return { tipo: '', linhas: [] };
    }
    // a leitura só vale se bater com os totais impressos
    function conferir(r) {
      const s = k => +soma(r.linhas, l => l[k]).toFixed(2), t = r.total || {};
      if (r.tipo === 'cobranca') {
        if (!r.numero) return 'não achei o número do arquivo de retorno';
        if (!r.total) return 'não achei a linha de totais do relatório';
        if (t.linhas !== r.linhas.length) return `li ${r.linhas.length} linhas, o relatório diz ${t.linhas}`;
        if (Math.abs(s('valor') - t.valor) > 0.01 || Math.abs(s('pago') - t.pago) > 0.01) return `as somas não batem com o total (valor ${R$(s('valor'))} × ${R$(t.valor)}; pago ${R$(s('pago'))} × ${R$(t.pago)})`;
      } else if (r.tipo === 'repasse') {
        if (!r.total || !r.linhas.length) return 'não achei as linhas ou o "Total pago"';
        if (t.formato === 'pp' && t.linhas !== r.linhas.length) return `li ${r.linhas.length} linhas, a planilha diz ${t.linhas}`;
        if (t.formato !== 'pp' && Math.abs(s('valor') - t.pago) > 0.01) return `a soma das linhas (${R$(s('valor'))}) não bate com o total pago (${R$(t.pago)})`;
      } else return 'não reconheci o relatório (esperava o retorno de cobrança, o retorno de pagamento eletrônico ou a planilha "Pagamentos PP" do Guess)';
      return '';
    }
    return { ler, conferir };
  })();

  // Planilha "Pagamentos PP" do Guess (30/11): repasse pago POR CONTRATO e proprietário (doc do boleto, vencimento, valor repassado,
  // data do pagamento ao proprietário). É ela que permite baixar o repasse no Imoview. A tarifa de TED (R$ 3,23 por TED) o Guess
  // desconta do proprietário à parte — não está nas linhas e não é lançada no Imoview.
  const RetPP = {
    async ler(buf) {
      if (!window.XLSX) await script('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'XLSX');
      const wb = window.XLSX.read(buf, { type: 'array' }), A = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      const hi = A.findIndex(r => r.some(c => String(c).trim() === 'Vlr. Repasse') && r.some(c => String(c).trim() === 'Documento'));
      if (hi < 0) return { tipo: '', linhas: [] };
      const H = A[hi].map(c => String(c).trim()), ix = n => H.indexOf(n);
      const falta = ['Status', 'Propriet.', 'Nome', 'Documento', 'Contrato', 'Vencto', 'Pagto Propriet.', 'Vlr. Repasse'].filter(n => ix(n) < 0);
      if (falta.length) return { tipo: '', linhas: [], erro: 'faltam colunas: ' + falta.join(', ') };
      const dt = v => { if (typeof v === 'number' && v > 20000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
        const m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
      const n = v => typeof v === 'number' ? v : (parseFloat(String(v || '').replace(/\./g, '').replace(',', '.')) || 0);
      const g = (r, k) => ix(k) < 0 ? '' : r[ix(k)];
      const linhas = [], out = { tipo: 'repasse', linhas, total: null }; let bruto = 0;   // a planilha tem valores com mais de 2 casas: confere o total pela soma bruta
      for (const r of A.slice(hi + 1)) {
        const doc = String(g(r, 'Documento')).trim();
        if (!doc) { const q = n(g(r, 'Nome')), v = n(g(r, 'Vlr. Repasse')); if (q && v && !out.total) out.total = { linhas: q, pago: +v.toFixed(2), formato: 'pp' }; continue; }
        bruto += n(g(r, 'Vlr. Repasse'));
        linhas.push({ doc, status: String(g(r, 'Status')).trim(), prop: String(g(r, 'Propriet.')).replace(/\.0$/, ''), proprietario: String(g(r, 'Nome')).trim(), ctr: parseInt(n(g(r, 'Contrato')), 10) || 0,
          vencimento: dt(g(r, 'Vencto')), pagto: dt(g(r, 'Pagto')), pct: n(g(r, '% Sócio')), aluguel: n(g(r, 'Vlr. Aluguel')), adm: n(g(r, 'Vlr. Adm.')), acrescimo: n(g(r, 'Acréscimo')),
          desconto: n(g(r, 'Desconto')), valor: +n(g(r, 'Vlr. Repasse')).toFixed(2), pagamento: dt(g(r, 'Pagto Propriet.')) });
      }
      const ds = {}; linhas.forEach(l => { if (l.pagamento) ds[l.pagamento] = (ds[l.pagamento] || 0) + 1; });
      out.data = Object.keys(ds).sort((a, b) => ds[b] - ds[a])[0] || null;
      out.numero = out.data && out.total ? `PP-${out.data}-${out.total.pago}` : '';
      if (out.total && Math.abs(bruto - out.total.pago) > 0.01) out.erro = `a soma das linhas (${R$(bruto)}) não bate com o total da planilha (${R$(out.total.pago)})`;
      return out;
    },
  };
  const TIPOS_RET = { cobranca: 'Retorno de cobrança (boletos)', repasse: 'Pagamentos de repasse' };
  const ehPP = r => ((r && r.total) || {}).formato === 'pp';
  const nomeRet = r => ehPP(r) ? 'Repasse por contrato (Pagamentos PP)' : TIPOS_RET[r.tipo] || r.tipo;
  const SITP = {
    pronto: ['Pronto para baixar', '#047857', '#d1fae5'], aguarda: ['Aguarda a baixa do boleto', '#1d4ed8', '#dbeafe'], lote: ['No lote de baixa', '#1d4ed8', '#dbeafe'],
    baixado: ['Repasse já pago no Imoview', '#475569', '#f1f5f9'], valor: ['Valor diferente', '#b45309', '#fef3c7'], sem_loc: ['Proprietário não achado', '#b45309', '#fef3c7'],
    duas: ['0 ou 2+ cobranças no vencimento', '#b91c1c', '#fee2e2'], sem_ctr: ['Contrato não achado', '#b91c1c', '#fee2e2'], nao_pago: ['Não pago no Guess', '#475569', '#f1f5f9'],
  };
  const SITR = {
    pronto: ['Pronto para baixar', '#047857', '#d1fae5'], lote: ['No lote de baixa', '#1d4ed8', '#dbeafe'], baixado: ['Já baixado no Imoview', '#475569', '#f1f5f9'],
    valor: ['Valor diferente', '#b45309', '#fef3c7'], duas: ['2+ cobranças no vencimento', '#b45309', '#fef3c7'],
    sem_cob: ['Sem cobrança no Imoview', '#b91c1c', '#fee2e2'], sem_ctr: ['Contrato não achado', '#b91c1c', '#fee2e2'],
  };
  const OC_TXT = { '2': 'Entrada confirmada (registro do boleto — nada a fazer)', '4': 'Alteração de dados (nada a fazer)', '6': 'Liquidação (pagamento)', '9': 'Baixa simples (boleto baixado no banco, sem pagamento)' };
  let _rets = [], _retAb = null, _retF = 'pronto';

  async function retorno() {
    const el = document.getElementById('fin-retorno-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try { await carregar(); _rets = await todos('fin_retornos', '?select=id,tipo,numero,data,arquivo,enviado_por,enviado_em,total&order=enviado_em.desc'); }
    catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; return; }
    _retAb = null; renderRetornos();
  }
  function renderRetornos(msg) {
    const el = document.getElementById('fin-retorno-root'); if (!el) return;
    el.innerHTML = cab('Retorno do banco', 'Suba aqui, todo dia, os relatórios do Guess. O portal confere com o Imoview e monta a baixa em lote.') +
      `<div class="card" style="padding:18px;border:2px dashed #cbd5e1;text-align:center;margin-bottom:12px" ondragover="event.preventDefault();this.style.borderColor='#047857'" ondragleave="this.style.borderColor='#cbd5e1'" ondrop="event.preventDefault();this.style.borderColor='#cbd5e1';Financeiro.retSubir(event.dataTransfer.files)">
        <div style="font-size:15px;font-weight:600;margin-bottom:4px">Arraste os relatórios aqui</div>
        <div style="font-size:13px;color:#64748b;margin-bottom:10px"><b>Boletos:</b> PDF “Retorno de cobrança”. <b>Repasses:</b> planilha “Pagamentos PP” (repasse por contrato) — o PDF “Pagamentos efetuados” fica só como registro. Pode subir todos juntos.<br>O arquivo é lido aqui no navegador; o portal guarda só as linhas (dos repasses, sem agência e conta).</div>
        <label class="btn btn-p bsm" style="cursor:pointer">Escolher arquivos<input type="file" accept="application/pdf,.pdf,.xls,.xlsx" multiple style="display:none" onchange="Financeiro.retSubir(this.files);this.value=''"></label>
        <div id="fin-ret-msg" style="font-size:13px;margin-top:10px;text-align:left">${msg || ''}</div></div>
      <div class="tw tbl"><table><thead><tr><th>Data</th><th>Relatório</th><th>Nº</th><th>Linhas</th><th>Total pago</th><th>Enviado</th></tr></thead><tbody>
      ${_rets.length ? _rets.map(r => `<tr style="cursor:pointer" onclick="Financeiro.retAbrir(${r.id})"><td>${br(r.data)}</td><td>${esc(nomeRet(r))}<br><small style="color:#64748b">${esc(r.arquivo)}</small></td>
          <td>${r.tipo === 'cobranca' ? esc(r.numero) : '—'}</td><td>${(r.total || {}).linhas || '—'}</td><td>${R$((r.total || {}).pago)}</td>
          <td style="font-size:12px">${esc(r.enviado_por)}<br><small style="color:#64748b">${new Date(r.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small></td></tr>`).join('')
        : '<tr><td colspan="6"><div class="empty"><div class="ei">🏦</div><p>Nenhum retorno ainda.</p></div></td></tr>'}</tbody></table></div>`;
  }
  // 03/12/2026: quando a leitura não confere, explicar em português o motivo, que é proteção (não bug) e o que fazer
  function retTravou(nome, erro, tecnico) {
    const e = String(erro || ''); let motivo, acao;
    if (tecnico) { motivo = 'deu um erro ao ler o arquivo (' + e + ')'; acao = 'Tente subir de novo. Se repetir, mande este arquivo para o Rodrigo.'; }
    else if (/^li \d+ linhas/.test(e)) { const m = e.match(/li (\d+) linhas, (?:o relatório|a planilha) diz (\d+)/) || [];
      motivo = `o relatório tem ${m[2] || '?'} linhas e o portal só conseguiu ler ${m[1] || '?'}`; acao = 'O arquivo está certo — o leitor do portal precisa de ajuste para este formato. Mande este arquivo para o Rodrigo.'; }
    else if (/somas? não batem|soma das linhas/.test(e)) { motivo = e; acao = 'O leitor do portal precisa de ajuste para este arquivo. Mande este arquivo para o Rodrigo.'; }
    else if (/não achei o número|não achei a linha de totais|não achei as linhas/.test(e)) { motivo = e; acao = 'Confira se o relatório foi exportado inteiro (todas as páginas, com a linha de totais no fim). Se estiver inteiro, mande para o Rodrigo.'; }
    else if (/não reconheci/.test(e)) { motivo = 'este arquivo não é um dos relatórios que o portal lê'; acao = 'Suba o PDF "Retorno de cobrança" (boletos) ou a planilha "Pagamentos PP" (repasses) do Guess.'; }
    else if (/faltam colunas/.test(e)) { motivo = 'a planilha veio sem algumas colunas (' + e.replace(/^faltam colunas: /, '') + ')'; acao = 'Exporte de novo a planilha "Pagamentos PP" do Guess com todas as colunas.'; }
    else { motivo = e; acao = 'Se não souber o que fazer, mande este arquivo para o Rodrigo.'; }
    return `<div style="border:1px solid #fecaca;background:#fef2f2;border-radius:8px;padding:10px 12px;margin:6px 0;color:#7f1d1d">
      ❌ <b>${esc(nome)}</b> — <b>não foi gravado</b> (proteção do portal, não é falha)<br>
      <span style="color:#334155"><b>Motivo:</b> ${esc(motivo)}.<br>
      <b>Por que travou:</b> o portal só grava quando a leitura bate 100% com os totais do relatório — assim nunca dá baixa errada no Imoview. Nada foi lançado.<br>
      <b>O que fazer:</b> ${esc(acao)} Os outros arquivos podem continuar sendo subidos normalmente.</span></div>`;
  }
  async function retSubir(files) {
    files = [...(files || [])].filter(f => /\.(pdf|xlsx?)$/i.test(f.name) || f.type === 'application/pdf'); if (!files.length) return;
    const msg = [], put = () => { const m = document.getElementById('fin-ret-msg'); if (m) m.innerHTML = msg.join('<br>'); };
    let ultimo = null;
    for (const f of files) {
      msg.push(`⏳ ${esc(f.name)}: lendo…`); put(); const k = msg.length - 1;
      try {
        const buf = await f.arrayBuffer(), r = /\.xlsx?$/i.test(f.name) ? await RetPP.ler(buf) : await RetPDF.ler(buf), erro = r.erro || RetPDF.conferir(r);
        if (erro) { msg[k] = retTravou(f.name, erro); put(); continue; }
        const ja = _rets.find(x => x.tipo === r.tipo && x.numero === r.numero);
        if (ja) { msg[k] = `ℹ️ <b>${esc(f.name)}</b>: este relatório já tinha subido (${esc(ja.enviado_por)}, ${new Date(ja.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}). <a href="#" onclick="Financeiro.retAbrir(${ja.id});return false">Abrir</a>`; put(); ultimo = ja.id; continue; }
        const resp = await db._fetch(SBU + '/rest/v1/fin_retornos?select=id', { method: 'POST', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ tipo: r.tipo, numero: r.numero, data: r.data, arquivo: f.name.slice(0, 200), enviado_por: quem(), total: r.total, linhas: r.linhas }) });
        const b = await resp.json().catch(() => null);
        if (!resp.ok) throw new Error((b && (b.message || b.hint)) || resp.status);
        ultimo = b[0].id; _rets.unshift({ id: ultimo, tipo: r.tipo, numero: r.numero, data: r.data, arquivo: f.name, enviado_por: quem(), enviado_em: new Date().toISOString(), total: r.total });
        msg[k] = `✅ <b>${esc(f.name)}</b>: ${esc(nomeRet(r))} de ${br(r.data)} — ${r.linhas.length} linhas, ${R$(r.total.pago)} pagos (conferido com o total do relatório). <a href="#" onclick="Financeiro.retAbrir(${ultimo});return false">Abrir</a>`;
        put();
      } catch (e) { msg[k] = retTravou(f.name, e.message, true); put(); }
    }
    renderRetornos(msg.join('<br>'));
    if (files.length === 1 && ultimo) retAbrir(ultimo);
  }

  // ── conferência de um retorno de cobrança com o Imoview ──
  const baseMov = m => +soma((m.detalhes || []).filter(d => ![127, 128, 129].includes(+d.plano) && !/^(multa|juros|corre|honor)/i.test(d.nome || '')), d => d.valor).toFixed(2);
  const nomeTk = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(' ').filter(x => x.length > 2 && !['LTDA', 'EPP', 'EIRELI', 'DOS', 'DAS'].includes(x));
  const emLotes = async (ids, cols) => { const out = []; for (let i = 0; i < ids.length; i += 150) out.push(...await todos('fin_lote_itens', `?select=${cols}&lote_id=in.(${ids.slice(i, i + 150).join(',')})`)); return out; };
  async function classificar(ret) {
    const liq = ret.linhas.filter(l => l.oc === '6' && l.doc && !l.imv);   // "S/IDENTIF." (pagamento sem documento) fica para o Guess; boleto do Imoview é baixado pelo próprio Imoview
    // nº do documento do Guess → contrato do Guess
    const docs = [...new Set(liq.map(l => l.doc).filter(Boolean))], gb = new Map();
    for (let i = 0; i < docs.length; i += 100) (await todos('guess_fin_boletos', `?select=documento,contrato&documento=in.(${docs.slice(i, i + 100).map(d => `"${d}"`).join(',')})`)).forEach(b => gb.set(b.documento, b.contrato));
    // contrato do Guess → contrato do Imoview (código auxiliar); sem documento no Guess → pelo nome do locatário (só se for 1 contrato)
    const porAux = new Map(), porNome = new Map();
    _ctr.forEach(c => { const a = parseInt(c.codigo_auxiliar, 10); if (a) { if (!porAux.has(a)) porAux.set(a, []); porAux.get(a).push(c.codigo); }
      const k = nomeTk(c.locatario_nome).join(' '); if (k) { if (!porNome.has(k)) porNome.set(k, []); porNome.get(k).push(c.codigo); } });
    const ctrDe = l => { const g = l.doc ? gb.get(l.doc) : null; const cs = g ? (porAux.get(g) || []) : [];
      if (cs.length) return { cs, g, via: 'doc' };
      const n = porNome.get(nomeTk(l.locatario).join(' ')) || []; return { cs: n.length === 1 ? n : [], g, via: n.length === 1 ? 'nome' : '' }; };
    const lig = liq.map(l => ({ l, ...ctrDe(l) }));
    // cobranças do locatário desses contratos no período do retorno
    const cts = [...new Set(lig.flatMap(x => x.cs))], vs = liq.map(l => l.vencimento).filter(Boolean).sort(), M = new Map();
    for (let i = 0; i < cts.length; i += 150) (await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,saldo,detalhes,quitacoes&contrato=in.(${cts.slice(i, i + 150).join(',')})${LOC}&vencimento=gte.${vs[0]}&vencimento=lte.${vs[vs.length - 1]}`))
      .forEach(m => { if (!M.has(m.contrato)) M.set(m.contrato, []); M.get(m.contrato).push(m); });
    // o que já está em lote de baixa deste retorno
    const lts = await todos('fin_lotes', `?select=id,situacao&retorno_id=eq.${ret.id}&situacao=neq.cancelado`), noLote = new Map();
    if (lts.length) (await emLotes(lts.map(x => x.id), 'lote_id,situacao,mensagem,depois')).forEach(i => { if (i.situacao !== 'pulado' && i.situacao !== 'erro') noLote.set(i.depois.chave, i); });
    return lig.map(({ l, cs, g, via }) => {
      const o = { l, g, via, cs, chave: l.doc || l.nn };
      if (!cs.length) return { ...o, sit: 'sem_ctr', obs: g ? `Guess ${g} sem contrato ativo no Imoview` : 'documento fora do backup do Guess e locatário não achado' };
      const movs = cs.flatMap(c => M.get(c) || []).filter(m => m.vencimento === l.vencimento), ab = movs.filter(m => !pagoEm(m));
      o.ct = (movs[0] || {}).contrato || cs[0];
      const li = noLote.get(o.chave);
      if (!movs.length) return { ...o, sit: 'sem_cob', obs: `nenhuma cobrança com vencimento ${br(l.vencimento)}` };
      if (!ab.length) return { ...o, sit: 'baixado', obs: 'pago em ' + br(pagoEm(movs[0])) + (li ? ` · lote ${li.lote_id}` : '') };
      if (li) return { ...o, sit: 'lote', obs: `lote ${li.lote_id}: ${(SITI[li.situacao] || [li.situacao])[0]}${li.mensagem ? ' — ' + li.mensagem : ''}` };
      if (ab.length > 1) return { ...o, sit: 'duas', obs: `${ab.length} cobranças em aberto com vencimento ${br(l.vencimento)}` };
      const m = ab[0], base = baseMov(m); o.m = m; o.base = base; o.ct = m.contrato;
      if (Math.abs(base - l.valor) > 0.02) return { ...o, sit: 'valor', obs: `Imoview ${R$(base)} (sem multa/juros) × boleto ${R$(l.valor)}` };
      if (l.pago < l.valor - 0.02) return { ...o, sit: 'valor', obs: `pago ${R$(l.pago)} menor que o boleto ${R$(l.valor)}` };
      return { ...o, sit: 'pronto', obs: l.pago > l.valor + 0.02 ? `pago com juros de ${R$(l.pago - l.valor)}` : '' };
    });
  }
  // ── conferência da planilha "Pagamentos PP" (repasse por contrato) com o Imoview ──
  // Guess (contrato, vencimento, proprietário) → cobrança do locatário no Imoview do mesmo vencimento → repasse do locador que casa pelo nome.
  // Valor do Imoview comparado SEM os encargos do atraso (multa, juros e a taxa de adm. sobre eles: planos 146, 147, 6, 7…), porque enquanto o
  // boleto está aberto no Imoview o repasse inclui a multa; depois da baixa do boleto (encargos zerados) ele volta ao valor do Guess.
  const ENC_REP = [146, 147, 6, 7, 127, 128, 129];
  const nomeSim = (a, b) => { const A = new Set(nomeTk(a)), B = new Set(nomeTk(b)); let i = 0; A.forEach(x => { if (B.has(x)) i++; }); return i / Math.max(1, Math.min(A.size, B.size)); };
  async function classificarPP(ret) {
    const porAux = new Map(); _ctr.forEach(c => { const a = parseInt(c.codigo_auxiliar, 10); if (a) { if (!porAux.has(a)) porAux.set(a, []); porAux.get(a).push(c.codigo); } });
    const L = ret.linhas, cts = [...new Set(L.flatMap(l => porAux.get(l.ctr) || []))], vs = L.map(l => l.vencimento).filter(Boolean).sort(), M = new Map();
    for (let i = 0; i < cts.length; i += 150) (await todos('fin_movimentos', `?select=codigo,contrato,vencimento,pagamento,quitacoes,repasses&contrato=in.(${cts.slice(i, i + 150).join(',')})${LOC}&vencimento=gte.${vs[0]}&vencimento=lte.${vs[vs.length - 1]}`))
      .forEach(m => { if (!M.has(m.contrato)) M.set(m.contrato, []); M.get(m.contrato).push(m); });
    const lts = await todos('fin_lotes', `?select=id,situacao&retorno_id=eq.${ret.id}&situacao=neq.cancelado`), noLote = new Map();
    if (lts.length) (await emLotes(lts.map(x => x.id), 'lote_id,situacao,mensagem,depois')).forEach(i => { if (i.situacao !== 'pulado' && i.situacao !== 'erro') noLote.set(i.depois.chave, i); });
    return L.map(l => {
      const o = { l, g: l.ctr, chave: l.doc + '|' + l.prop }, cs = porAux.get(l.ctr) || [];
      if (l.status && !/^pago$/i.test(l.status)) return { ...o, sit: 'nao_pago', obs: 'status ' + l.status };
      if (!cs.length) return { ...o, sit: 'sem_ctr', obs: `Guess ${l.ctr} sem contrato ativo no Imoview` };
      const movs = cs.flatMap(c => M.get(c) || []).filter(m => m.vencimento === l.vencimento);
      o.ct = (movs[0] || {}).contrato || cs[0];
      if (movs.length !== 1) return { ...o, sit: 'duas', obs: `${movs.length} cobranças com vencimento ${br(l.vencimento)}` };
      const m = movs[0], reps = (m.repasses || []).map(p => ({ p, s: nomeSim(p.nome, l.proprietario) })).sort((a, b) => b.s - a.s);
      if (!reps.length || reps[0].s < 0.5 || (reps[1] && reps[1].s === reps[0].s)) return { ...o, sit: 'sem_loc', obs: 'nenhum locador do Imoview casa com o nome do Guess' };
      const p = reps[0].p, rec = !!pagoEm(m); o.m = m; o.p = p;
      o.imv = rec ? +(-Number(p.saldo)).toFixed(2) : +(-soma((p.detalhes || []).filter(d => !ENC_REP.includes(+d.plano)), d => d.valor)).toFixed(2);
      const li = noLote.get(o.chave);
      if (p.pagamento) return { ...o, sit: 'baixado', obs: 'repasse pago em ' + br(p.pagamento) + (li ? ` · lote ${li.lote_id}` : '') };
      if (li) return { ...o, sit: 'lote', obs: `lote ${li.lote_id}: ${(SITI[li.situacao] || [li.situacao])[0]}${li.mensagem ? ' — ' + li.mensagem : ''}` };
      if (Math.abs(o.imv - l.valor) > 0.02) return { ...o, sit: 'valor', obs: `Imoview ${R$(o.imv)}${rec ? '' : ' (sem multa/juros)'} × Guess ${R$(l.valor)}${rec ? '' : ' · boleto ainda em aberto no Imoview'}` };
      if (!rec) return { ...o, sit: 'aguarda', obs: 'boleto do locatário ainda em aberto no Imoview — depois da baixa do boleto o valor bate' };
      return { ...o, sit: 'pronto', obs: '' };
    });
  }
  function renderPP(el, topo) {
    const { r } = _retAb, cls = _retAb.cls, n = {}; cls.forEach(x => { n[x.sit] = (n[x.sit] || 0) + 1; });
    const lote = podeCorrigirFinanceiroEmLote(), sel = cls.filter(x => x.sit === 'pronto' && _retAb.marc.has(x.chave)), vis = _retF === 'todos' ? cls : cls.filter(x => x.sit === _retF);
    const chip = (k, lb, q, cor) => `<button class="btn bsm ${_retF === k ? 'btn-p' : 'btn-o'}" onclick="Financeiro.retFiltro('${k}')" ${cor && _retF !== k ? `style="color:${cor}"` : ''}>${esc(lb)} <b>${q}</b></button>`;
    const vl = L => R$(soma(L, x => x.l.valor)), manual = cls.length - ['pronto', 'aguarda', 'lote', 'baixado', 'nao_pago'].reduce((s, k) => s + (n[k] || 0), 0);
    el.innerHTML = cab('Retorno do banco', 'Repasses pagos pelo Guess × repasses em aberto no Imoview') + topo +
      `<div class="card" style="padding:10px 14px;margin-bottom:12px;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div><b>${cls.length}</b> repasses (${vl(cls)}) pagos em ${br(r.data)}: <b style="color:#047857">${n.pronto || 0}</b> prontos para baixar (${vl(cls.filter(x => x.sit === 'pronto'))})
          ${n.aguarda ? ` · <b style="color:#1d4ed8">${n.aguarda}</b> aguardam a baixa do boleto` : ''}${n.lote ? ` · ${n.lote} no lote` : ''}${n.baixado ? ` · ${n.baixado} já pagos` : ''}${manual ? ` · <b style="color:#b45309">${manual} para baixar à mão</b>` : ''}</div>
        ${lote ? `<button class="btn btn-p" ${sel.length ? '' : 'disabled'} onclick="Financeiro.retLote()">Montar lote de baixa de repasse (${sel.length})</button>` : '<span style="font-size:12px;color:#64748b">O lote de baixa é montado pelo Rodrigo ou pelo Nogueira.</span>'}</div>
      ${n.aguarda ? `<div class="card" style="padding:10px 14px;margin-bottom:12px;font-size:13px;background:#eff6ff;border-color:#bfdbfe">${n.aguarda} repasse(s) ficam prontos quando o boleto do locatário for baixado no Imoview: baixe o retorno de cobrança, depois clique em <b>⟳ Atualizar do Imoview</b> e abra esta planilha de novo.</div>` : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${chip('todos', 'Todos', cls.length)}${Object.keys(SITP).filter(k => n[k]).map(k => chip(k, SITP[k][0], n[k], SITP[k][1])).join('')}</div>
      <div class="tw tbl"><table><thead><tr>${lote ? `<th style="width:30px"><input type="checkbox" ${sel.length && sel.length === (n.pronto || 0) ? 'checked' : ''} onchange="Financeiro.retMarcar('*',this.checked)"></th>` : ''}<th>Contrato</th><th>Proprietário</th><th>Vencimento</th><th>Repasse Guess</th><th>Imoview</th><th>Situação</th></tr></thead><tbody>
      ${vis.length ? vis.map(x => { const l = x.l, c = _ctr.get(x.ct) || {}, s = SITP[x.sit];
        return `<tr${x.sit === 'pronto' && !_retAb.marc.has(x.chave) ? ' style="opacity:.5"' : ''}>${lote ? `<td>${x.sit === 'pronto' ? `<input type="checkbox" ${_retAb.marc.has(x.chave) ? 'checked' : ''} onchange="Financeiro.retMarcar('${esc(x.chave)}',this.checked)">` : ''}</td>` : ''}
          <td>${x.ct ? `<a href="#" onclick="Financeiro.ficha(${x.ct});return false"><b>${x.ct}</b></a>` : '—'}<br><small style="color:#64748b">Guess ${esc(l.ctr)}</small></td>
          <td style="font-size:12px">${esc(l.proprietario)}${l.pct && l.pct !== 100 ? ` <small style="color:#64748b">(${String(l.pct).replace('.', ',')}%)</small>` : ''}${c.endereco ? `<br><small style="color:#64748b">${esc(c.endereco)}</small>` : ''}</td>
          <td>${br(l.vencimento)}</td><td style="text-align:right"><b>${R$(l.valor)}</b><br><small style="color:#64748b">pago ${br(l.pagamento)}</small></td>
          <td style="text-align:right">${x.imv != null ? R$(x.imv) : '—'}</td>
          <td style="font-size:12px">${pill(s[0], s[1], s[2])}${x.obs ? '<br>' + esc(x.obs) : ''}</td></tr>`; }).join('')
        : `<tr><td colspan="${lote ? 7 : 6}"><div class="empty"><div class="ei">✅</div><p>Nada nesta situação.</p></div></td></tr>`}</tbody></table></div>
      <div style="font-size:12px;color:#64748b;margin-top:8px">A baixa quita só o repasse daquele proprietário naquele mês (forma e conta do repasse, data do pagamento ao proprietário), e só depois que o boleto do locatário estiver baixado no Imoview. A tarifa de TED (R$ 3,23) que o Guess desconta do proprietário não entra no Imoview.</div>`;
  }

  async function retAbrir(id) {
    const el = document.getElementById('fin-retorno-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Conferindo com o Imoview…</div>';
    try {
      await carregar();
      const [r] = await db.get('fin_retornos', `?select=*&id=eq.${+id}`); if (!r) { toast('Retorno não encontrado.', 'err'); return retorno(); }
      _retAb = { r, cls: r.tipo === 'cobranca' ? await classificar(r) : ehPP(r) ? await classificarPP(r) : null, marc: new Set() };
      if (_retAb.cls) _retAb.cls.forEach(x => { if (x.sit === 'pronto') _retAb.marc.add(x.chave); });
      _retF = _retAb.cls && _retAb.cls.some(x => x.sit === 'pronto') ? 'pronto' : 'todos';
      renderRet();
    } catch (e) { el.innerHTML = `<div style="padding:20px;color:#b91c1c">Erro: ${esc(e.message)}</div>`; }
  }
  function renderRet() {
    const el = document.getElementById('fin-retorno-root'); if (!el || !_retAb) return;
    const { r } = _retAb, t = r.total || {}, quando = new Date(r.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const topo = `<div class="card" style="padding:12px 14px;margin-bottom:12px;font-size:13px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div><b>${esc(nomeRet(r))}</b>${r.tipo === 'cobranca' ? ` nº ${esc(r.numero)}` : ''} · ${br(r.data)} · enviado por ${esc(r.enviado_por)} em ${quando}<br>
          <span style="color:#047857">✓ leitura conferida com o total do relatório</span>: ${t.linhas} linhas · ${R$(t.pago)} pagos</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-start"><button class="btn btn-o bsm" onclick="Financeiro.retorno()">← Retornos</button>
          <button class="btn btn-o bsm" onclick="Financeiro.retCsv()">Planilha</button>
          ${podeCorrigirFinanceiroEmLote() ? `<button class="btn btn-o bsm" onclick="Financeiro.retExcluir(${r.id})">Excluir este envio</button>` : ''}</div></div>`;
    if (ehPP(r)) return renderPP(el, topo);
    if (r.tipo === 'repasse') {
      el.innerHTML = cab('Retorno do banco', 'Pagamentos de repasse feitos pelo Guess') + topo +
        `<div class="card" style="padding:10px 14px;margin-bottom:12px;font-size:13px;background:#fffbeb;border-color:#fde68a">Este PDF fica só como registro: ele traz <b>um TED por proprietário</b>, somando vários contratos. Para baixar os repasses no Imoview, suba a planilha <b>“Pagamentos PP”</b> do Guess (repasse por contrato) do mesmo dia.</div>
        <div class="tw tbl"><table><thead><tr><th>Documento</th><th>Proprietário</th><th>Banco</th><th>Modalidade</th><th>Pagamento</th><th>Valor</th><th>Mensagem</th></tr></thead><tbody>
        ${r.linhas.map(l => `<tr><td style="font-size:12px">${esc(l.doc)}</td><td>${esc(l.proprietario)}</td><td>${esc(l.banco)}</td><td style="font-size:12px">${esc(l.modalidade)}</td><td>${br(l.pagamento)}</td><td style="text-align:right">${R$(l.valor)}</td><td style="font-size:12px">${esc(l.mensagem)}</td></tr>`).join('')}</tbody></table></div>`;
      return;
    }
    const cls = _retAb.cls, n = {}; cls.forEach(x => { n[x.sit] = (n[x.sit] || 0) + 1; });
    const outras = { baixa: r.linhas.filter(l => l.oc === '9'), semid: r.linhas.filter(l => !l.doc && l.oc === '6'), registro: r.linhas.filter(l => l.oc === '2' || l.oc === '4'), imoview: r.linhas.filter(l => l.imv && l.oc === '6') };
    const somaPago = L => R$(soma(L, x => x.l.pago));
    const chip = (k, lb, q, cor) => `<button class="btn bsm ${_retF === k ? 'btn-p' : 'btn-o'}" onclick="Financeiro.retFiltro('${k}')" ${cor && _retF !== k ? `style="color:${cor}"` : ''}>${esc(lb)} <b>${q}</b></button>`;
    const vis = _retF === 'todos' ? cls : cls.filter(x => x.sit === _retF), sel = cls.filter(x => x.sit === 'pronto' && _retAb.marc.has(x.chave));
    const lote = podeCorrigirFinanceiroEmLote();
    let corpo;
    if (_retF === 'baixa' || _retF === 'registro' || _retF === 'imoview') {
      const L = outras[_retF];
      corpo = `<div style="font-size:12px;color:#64748b;margin-bottom:6px">${_retF === 'baixa' ? 'Boletos baixados no banco sem pagamento (cancelados ou substituídos pelo Guess). Não geram baixa no Imoview; confira se a cobrança do mês continua certa.' : _retF === 'imoview' ? 'Boletos emitidos pelo Imoview (nº curto do Imoview) que foram pagos. A baixa deles vem do retorno do banco processado no próprio Imoview — não entram no lote daqui, para não baixar duas vezes. Confira no Imoview se ficaram quitados.' : 'Registro dos boletos novos no banco (os de nº curto são boletos do Imoview). Nada a fazer.'}</div>
        <div class="tw tbl"><table><thead><tr><th>Documento</th><th>Locatário</th><th>Vencimento</th><th>Valor</th><th>Ocorrência</th></tr></thead><tbody>
        ${L.map(l => `<tr><td style="font-size:12px">${esc(l.doc || l.nn)}</td><td>${esc(l.locatario)}</td><td>${br(l.vencimento)}</td><td style="text-align:right">${R$(l.valor)}</td><td style="font-size:12px">${esc(l.ocorrencia)}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      corpo = `<div class="tw tbl"><table><thead><tr>${lote ? `<th style="width:30px"><input type="checkbox" ${sel.length && sel.length === (n.pronto || 0) ? 'checked' : ''} onchange="Financeiro.retMarcar('*',this.checked)"></th>` : ''}<th>Contrato</th><th>Locatário</th><th>Vencimento</th><th>Boleto</th><th>Pago</th><th>Imoview</th><th>Situação</th></tr></thead><tbody>
        ${vis.length ? vis.map(x => { const l = x.l, c = _ctr.get(x.ct) || {}, s = SITR[x.sit];
          return `<tr${x.sit === 'pronto' && !_retAb.marc.has(x.chave) ? ' style="opacity:.5"' : ''}>${lote ? `<td>${x.sit === 'pronto' ? `<input type="checkbox" ${_retAb.marc.has(x.chave) ? 'checked' : ''} onchange="Financeiro.retMarcar('${esc(x.chave)}',this.checked)">` : ''}</td>` : ''}
            <td>${x.ct ? `<a href="#" onclick="Financeiro.ficha(${x.ct});return false"><b>${x.ct}</b></a>` : '—'}<br><small style="color:#64748b">${x.g ? 'Guess ' + x.g : 'doc ' + esc(l.doc || l.nn)}${x.via === 'nome' ? ' · achado pelo nome' : ''}</small></td>
            <td style="font-size:12px">${esc(l.locatario)}${c.endereco ? `<br><small style="color:#64748b">${esc(c.endereco)}</small>` : ''}</td>
            <td>${br(l.vencimento)}</td><td style="text-align:right">${R$(l.valor)}</td>
            <td style="text-align:right"><b>${R$(l.pago)}</b><br><small style="color:#64748b">${br(l.credito || l.pagto)}</small></td>
            <td style="text-align:right">${x.base != null ? R$(x.base) : '—'}</td>
            <td style="font-size:12px">${pill(s[0], s[1], s[2])}${x.obs ? '<br>' + esc(x.obs) : ''}</td></tr>`; }).join('')
          : `<tr><td colspan="${lote ? 8 : 7}"><div class="empty"><div class="ei">✅</div><p>Nada nesta situação.</p></div></td></tr>`}</tbody></table></div>`;
    }
    el.innerHTML = cab('Retorno do banco', 'Boletos pagos no banco × cobranças em aberto no Imoview') + topo +
      `<div class="card" style="padding:10px 14px;margin-bottom:12px;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div><b>${cls.length}</b> pagamentos (${somaPago(cls)}): <b style="color:#047857">${n.pronto || 0}</b> prontos para baixar (${somaPago(cls.filter(x => x.sit === 'pronto'))})${n.lote ? ` · ${n.lote} no lote` : ''}${n.baixado ? ` · ${n.baixado} já baixados` : ''}
          ${cls.length - (n.pronto || 0) - (n.lote || 0) - (n.baixado || 0) ? ` · <b style="color:#b45309">${cls.length - (n.pronto || 0) - (n.lote || 0) - (n.baixado || 0)} para baixar à mão</b>` : ''}</div>
        ${lote ? `<button class="btn btn-p" ${sel.length ? '' : 'disabled'} onclick="Financeiro.retLote()">Montar lote de baixa (${sel.length})</button>` : '<span style="font-size:12px;color:#64748b">O lote de baixa é montado pelo Rodrigo ou pelo Nogueira.</span>'}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
        ${chip('todos', 'Todos os pagamentos', cls.length)}${Object.keys(SITR).filter(k => n[k]).map(k => chip(k, SITR[k][0], n[k], SITR[k][1])).join('')}
        ${outras.baixa.length ? chip('baixa', 'Baixas simples do banco', outras.baixa.length) : ''}${chip('registro', 'Registros de boleto', outras.registro.length)}${outras.imoview.length ? chip('imoview', 'Pagos — boletos do Imoview', outras.imoview.length) : ''}</div>` + corpo +
      `<div style="font-size:12px;color:#64748b;margin-top:8px">A baixa quita só a cobrança do locatário (valor pago, data do crédito, conta do boleto). Multa e juros do Imoview são zerados quando o boleto foi pago pelo valor; se o banco cobrou juros, eles entram como juros. O repasse ao proprietário não é mexido. Pagamento “sem identificação” no banco não aparece aqui: ${outras.semid.length ? `<b>${outras.semid.length}</b> neste retorno, ver no Guess` : 'nenhum neste retorno'}.</div>`;
  }
  function retFiltro(k) { _retF = k; renderRet(); }
  function retMarcar(chave, v) {
    if (!_retAb) return;
    if (chave === '*') _retAb.cls.forEach(x => { if (x.sit === 'pronto') { if (v) _retAb.marc.add(x.chave); else _retAb.marc.delete(x.chave); } });
    else if (v) _retAb.marc.add(chave); else _retAb.marc.delete(chave);
    renderRet();
  }
  async function retLote() {
    if (!_retAb || !podeCorrigirFinanceiroEmLote()) return;
    const { r } = _retAb, sel = _retAb.cls.filter(x => x.sit === 'pronto' && _retAb.marc.has(x.chave)), pp = ehPP(r);
    const total = soma(sel, x => pp ? x.l.valor : x.l.pago);
    if (!sel.length || !confirm(`Montar o lote de baixa ${pp ? 'de repasse ' : ''}com ${sel.length} ${pp ? 'repasse(s)' : 'pagamento(s)'} (${R$(total)})? Ele fica como rascunho para você conferir e aprovar.`)) return;
    try {
      const resp = await db._fetch(SBU + '/rest/v1/fin_lotes?select=id', { method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify(pp ? { tipo: 'baixa_repasse', titulo: `Repasses pagos pelo Guess em ${br(r.data)} — ${sel.length} repasses`, criado_por: quem(), retorno_id: r.id }
          : { tipo: 'baixa_boleto', titulo: `Baixa do retorno ${r.numero} (${br(r.data)}) — ${sel.length} boletos`, criado_por: quem(), retorno_id: r.id }) });
      const b = await resp.json().catch(() => null); if (!resp.ok) throw new Error((b && b.message) || resp.status);
      const id = b[0].id;
      const itens = pp
        ? sel.map(x => ({ lote_id: id, contrato: x.m.contrato,
            antes: { movimento: x.m.codigo, cliente: x.p.cliente, vencimento: x.l.vencimento, valor: x.imv, doc: x.l.doc, prop_guess: x.l.prop },
            depois: { chave: x.chave, valor_pago: x.l.valor, data: x.l.pagamento }, motivo: `Repasse pago pelo Guess em ${br(r.data)}` }))
        : sel.map(x => ({ lote_id: id, contrato: x.m.contrato,
            antes: { movimento: x.m.codigo, vencimento: x.l.vencimento, base: x.base, doc: x.l.doc, nn: x.l.nn },
            depois: { chave: x.chave, valor_pago: x.l.pago, data: x.l.credito || x.l.pagto, juros: +Math.max(0, x.l.pago - x.l.valor).toFixed(2) },
            motivo: `Baixa pelo retorno do banco nº ${r.numero}` }));
      const r2 = await db._fetch(SBU + '/rest/v1/fin_lote_itens', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(itens) });
      if (!r2.ok) { await db._fetch(SBU + '/rest/v1/fin_lotes?id=eq.' + id, { method: 'DELETE' }); throw new Error('itens não gravados (' + r2.status + ')'); }
      toast(`Lote ${id} montado como rascunho. Confira e aprove.`, 'ok');
      _abrirLote = id; goTo('fin-lotes');
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function retExcluir(id) {
    if (!confirm('Excluir este envio? As linhas somem do portal (o Imoview não é mexido). Lotes já montados com ele continuam.')) return;
    try { const r = await db._fetch(SBU + '/rest/v1/fin_retornos?id=eq.' + (+id), { method: 'DELETE' }); if (!r.ok) throw new Error(r.status); toast('Envio excluído.', 'ok'); retorno(); }
    catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  function retCsv() {
    if (!_retAb) return; const { r } = _retAb, q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', n2 = v => v == null ? '' : String(v).replace('.', ',');
    const linhas = ehPP(r)
      ? [['Documento', 'Contrato Guess', 'Contrato Imoview', 'Cód. proprietário Guess', 'Proprietário', '% sócio', 'Vencimento', 'Aluguel', 'Adm.', 'Acréscimo', 'Desconto', 'Repasse Guess', 'Pago ao proprietário', 'Imoview', 'Situação', 'Observação']].concat((_retAb.cls || []).map(x => { const l = x.l;
          return [l.doc, l.ctr, x.ct || '', l.prop, l.proprietario, n2(l.pct), br(l.vencimento), n2(l.aluguel), n2(l.adm), n2(l.acrescimo), n2(l.desconto), n2(l.valor), br(l.pagamento), x.imv != null ? n2(x.imv) : '', SITP[x.sit][0], x.obs]; }))
      : r.tipo === 'repasse'
      ? [['Documento', 'Proprietário', 'Banco', 'Modalidade', 'Pagamento', 'Valor', 'Mensagem']].concat(r.linhas.map(l => [l.doc, l.proprietario, l.banco, l.modalidade, br(l.pagamento), n2(l.valor), l.mensagem]))
      : [['Documento', 'Nosso número', 'Locatário', 'Vencimento', 'Valor', 'Crédito', 'Pago', 'Ocorrência', 'Contrato Imoview', 'Guess', 'Imoview (sem multa/juros)', 'Situação', 'Observação']].concat(r.linhas.map(l => {
          const x = l.oc === '6' && (_retAb.cls || []).find(c => c.l === l);
          return [l.doc, l.nn, l.locatario, br(l.vencimento), n2(l.valor), br(l.credito), n2(l.pago), OC_TXT[l.oc] || (l.oc + ' ' + l.ocorrencia), x ? x.ct : '', x ? x.g : '', x && x.base != null ? n2(x.base) : '', x ? SITR[x.sit][0] : '', x ? x.obs : '']; }));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `retorno-${r.tipo}-${r.data || r.id}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ── PENDÊNCIAS GUESS × IMOVIEW (01/12/2026) ─────────────────────
  // Lista da conferência da sessão da migração (a cada backup do Guess), carregada por trabalho/fase4/carregar_pendencias.py em
  // fin_pendencias_guess. O financeiro marca "Resolvido" ou "Não precisa" (quem e quando ficam gravados); a carga seguinte mantém
  // o que foi marcado e resolve sozinha o que saiu da conferência.
  const PG_TIPOS = { evento_nao_achado: ['Evento do Guess não achado no Imoview', 'Lançar no Imoview ou marcar “não precisa”'],
    contrato_sem_imoview: ['Contrato do Guess sem contrato no Imoview', 'Criar o contrato no Imoview ou pôr o nº do Guess no “código auxiliar” do contrato que já existe'],
    evento_sem_contrato: ['Evento sem contrato', 'Identificar o contrato e lançar, ou marcar “não precisa”'],
    repasse_sem_conta: ['Repasse sem conta bancária', 'Cadastrar a conta do locador no Imoview (depois o repasse passa para TED)'] };
  const PG_SIT = { pendente: ['Pendente', '#b45309', '#fef3c7'], resolvido: ['Resolvido', '#047857', '#d1fae5'], nao_precisa: ['Não precisa', '#475569', '#f1f5f9'] };
  let _pg = [], _pgCarga = null; const _pgF = { tipo: '', situ: 'pendente', busca: '' };
  async function pendGuess() {
    const el = document.getElementById('fin-pendguess-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try { await carregar(); [_pg, _pgCarga] = await Promise.all([todos('fin_pendencias_guess', '?select=*&order=tipo,vencimento.desc.nullslast,id'), db.get('fin_pendencias_guess_carga', '?select=*&id=eq.1').then(x => x[0] || null)]); }
    catch (e) { el.innerHTML = `<div class="card"><div class="cb" style="color:#b91c1c">${/fin_pendencias/.test(e.message) ? 'Falta rodar o SQL sql/2026-12-01-financeiro-pendencias-guess.sql.' : 'Erro: ' + esc(e.message)}</div></div>`; return; }
    renderPendGuess();
  }
  function pgDetalhe(p) {
    const d = p.dados || {};
    if (p.tipo === 'evento_nao_achado' || p.tipo === 'evento_sem_contrato')
      return `${esc(d.nome_evento || '')}${d.evento ? ` <small style="color:#64748b">(evento ${esc(d.evento)})</small>` : ''} · ${esc(d.lado || '')}${d.boleto_guess ? ` · boleto ${esc(d.boleto_guess)}` : ''}${d.documento ? ` · doc ${esc(d.documento)}` : ''}${d.obs ? `<br><small>${esc(d.obs)}</small>` : ''}
        <br><small style="color:#64748b">lançado no Guess em ${br(d.incluido_guess_em)}${d.usuario_guess ? ' por ' + esc(d.usuario_guess) : ''}</small>`;
    if (p.tipo === 'contrato_sem_imoview') return `situação no Guess: <b>${esc(d.situacao_guess || '—')}</b> · contrato de ${br(d.data_contrato)} · aluguel ${R$(d.aluguel)} · ${d.eventos_periodo || 0} evento(s) no período<br><small style="color:#64748b">criado no Guess em ${br(d.criado_guess_em)}${d.usuario_guess ? ' por ' + esc(d.usuario_guess) : ''}</small>`;
    return 'Locador sem conta bancária no Imoview';
  }
  function renderPendGuess() {
    const el = document.getElementById('fin-pendguess-root'); if (!el) return;
    const q = _pgF.busca.trim().toLowerCase(), n = {}, nt = {};
    _pg.forEach(p => { n[p.situacao] = (n[p.situacao] || 0) + 1; if (p.situacao === 'pendente') nt[p.tipo] = (nt[p.tipo] || 0) + 1; });
    const L = _pg.filter(p => (!_pgF.tipo || p.tipo === _pgF.tipo) && (!_pgF.situ || p.situacao === _pgF.situ)
      && (!q || [p.contrato_guess, p.contrato_imoview, JSON.stringify(p.dados), p.comentario].join(' ').toLowerCase().includes(q)));
    const chip = (k, v, lb, cor) => `<button class="btn bsm ${_pgF[k] === v ? 'btn-p' : 'btn-o'}" onclick="Financeiro.pgFiltro('${k}','${v}')"${cor && _pgF[k] !== v ? ` style="color:${cor}"` : ''}>${lb}</button>`;
    el.innerHTML = cab('Pendências Guess × Imoview', 'Conferência de cada backup do Guess: o que está no Guess e falta (ou está diferente) no Imoview. Marque ao resolver.') +
      `<div class="card" style="padding:10px 14px;margin-bottom:12px;font-size:13px">${_pgCarga ? `Conferência de <b>${br(_pgCarga.gerado_em)}</b> (${esc(_pgCarga.fonte)}), carregada em ${new Date(_pgCarga.carregado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Nenhuma conferência carregada ainda.'}
        · <b style="color:#b45309">${n.pendente || 0} pendente(s)</b> · ${n.resolvido || 0} resolvida(s) · ${n.nao_precisa || 0} não precisa
        <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${Object.entries(PG_TIPOS).map(([k, v]) => `<span style="font-size:12px;color:#475569">${esc(v[0])}: <b>${nt[k] || 0}</b></span>`).join(' · ')}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">${chip('tipo', '', 'Todos os tipos')}${Object.entries(PG_TIPOS).map(([k, v]) => chip('tipo', k, esc(v[0]))).join('')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;align-items:center">${chip('situ', 'pendente', 'Pendentes', '#b45309')}${chip('situ', 'resolvido', 'Resolvidas')}${chip('situ', 'nao_precisa', 'Não precisa')}${chip('situ', '', 'Todas')}
        <input class="fc" style="max-width:280px;margin-left:auto" placeholder="Buscar contrato, evento, nome…" value="${esc(_pgF.busca)}" oninput="Financeiro.pgBusca(this.value)">
        <button class="btn btn-o bsm" onclick="Financeiro.pgCsv()">Planilha</button></div>
      ${_pgF.tipo ? `<div style="font-size:12px;color:#475569;margin-bottom:8px">O que fazer: ${esc(PG_TIPOS[_pgF.tipo][1])}.</div>` : ''}
      <div class="tw tbl"><table><thead><tr><th>Tipo</th><th>Contrato</th><th>Detalhe</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead><tbody>
      ${L.length ? L.slice(0, 500).map(p => { const s = PG_SIT[p.situacao] || PG_SIT.pendente, c = _ctr.get(p.contrato_imoview) || {};
        return `<tr><td style="font-size:12px">${esc((PG_TIPOS[p.tipo] || [p.tipo])[0])}</td>
          <td>${p.contrato_imoview ? `<a href="#" onclick="Financeiro.ficha(${p.contrato_imoview});return false"><b>${p.contrato_imoview}</b></a> <a href="https://app.imoview.com.br/ContratoAluguel/Detalhes/${p.contrato_imoview}" target="_blank" rel="noopener" title="Abrir no Imoview">↗</a>` : '—'}
            ${p.contrato_guess ? `<br><small style="color:#64748b">Guess ${p.contrato_guess}</small>` : ''}${c.locatario_nome ? `<br><small style="color:#64748b">${esc(c.locatario_nome)}</small>` : ''}</td>
          <td style="font-size:13px">${pgDetalhe(p)}${p.motivo ? `<br><small style="color:#b45309">${esc(p.motivo)}</small>` : ''}</td>
          <td>${br(p.vencimento)}</td><td style="text-align:right">${p.valor != null ? R$(p.valor) : '—'}</td>
          <td style="font-size:12px">${pill(s[0], s[1], s[2])}${p.decidido_por ? `<br><small style="color:#64748b">${esc(p.decidido_por)}${p.decidido_em ? ' · ' + new Date(p.decidido_em).toLocaleDateString('pt-BR') : ''}</small>` : ''}${p.comentario ? `<br><small>${esc(p.comentario)}</small>` : ''}</td>
          <td style="white-space:nowrap">${p.situacao === 'pendente'
            ? `<button class="btn btn-p bsm" onclick="Financeiro.pgMarcar(${p.id},'resolvido')">Resolvido</button> <button class="btn btn-o bsm" onclick="Financeiro.pgMarcar(${p.id},'nao_precisa')">Não precisa</button>`
            : `<button class="btn btn-o bsm" onclick="Financeiro.pgMarcar(${p.id},'pendente')">Desfazer</button>`}</td></tr>`; }).join('')
        : '<tr><td colspan="7"><div class="empty"><div class="ei">✅</div><p>Nada neste filtro.</p></div></td></tr>'}</tbody></table></div>
      ${L.length > 500 ? `<div style="font-size:12px;color:#64748b;margin-top:6px">Mostrando 500 de ${L.length}. Use os filtros ou a busca.</div>` : ''}`;
  }
  function pgFiltro(k, v) { _pgF[k] = v; renderPendGuess(); }
  let _pgT; function pgBusca(v) { _pgF.busca = v; clearTimeout(_pgT); _pgT = setTimeout(() => { renderPendGuess(); const i = document.querySelector('#fin-pendguess-root input.fc'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); }
  async function pgMarcar(id, situacao) {
    let comentario = '';
    if (situacao !== 'pendente') { comentario = prompt(situacao === 'resolvido' ? 'Comentário (opcional): o que foi feito?' : 'Por que não precisa? (opcional)', ''); if (comentario === null) return; }
    try {
      const corpo = situacao === 'pendente' ? { situacao, automatico: false, decidido_por: '', decidido_em: null, comentario: '', atualizado_em: new Date().toISOString() }
        : { situacao, automatico: false, decidido_por: quem(), decidido_em: new Date().toISOString(), comentario: comentario.trim().slice(0, 500), atualizado_em: new Date().toISOString() };
      const r = await db._fetch(SBU + '/rest/v1/fin_pendencias_guess?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(corpo) });
      if (!r.ok) throw new Error(r.status);
      Object.assign(_pg.find(p => p.id === id) || {}, corpo); renderPendGuess();
    } catch (e) { toast('Não gravou: ' + e.message, 'err'); }
  }
  function pgCsv() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const L = _pg.filter(p => (!_pgF.tipo || p.tipo === _pgF.tipo) && (!_pgF.situ || p.situacao === _pgF.situ));
    const linhas = [['Tipo', 'Contrato Imoview', 'Guess', 'Evento', 'Nome do evento', 'Lado', 'Vencimento', 'Valor', 'Motivo', 'Situação', 'Quem', 'Quando', 'Comentário']].concat(L.map(p => { const d = p.dados || {};
      return [(PG_TIPOS[p.tipo] || [p.tipo])[0], p.contrato_imoview, p.contrato_guess, d.evento, d.nome_evento, d.lado, br(p.vencimento), p.valor != null ? String(p.valor).replace('.', ',') : '', p.motivo, (PG_SIT[p.situacao] || [p.situacao])[0], p.decidido_por, p.decidido_em ? new Date(p.decidido_em).toLocaleDateString('pt-BR') : '', p.comentario]; }));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `pendencias-guess-imoview-${hojeS()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function recarregar() {
    _carregado = 0; await carregar(true).catch(e => toast('Erro: ' + e.message, 'err'));
    const ativa = document.querySelector('.page.active'); const id = ativa && ativa.id;
    if (id === 'p-fin-painel') painel(); else if (id === 'p-fin-conferencia') renderConf(); else if (id === 'p-fin-ficha') fichaPagina(); else if (id === 'p-fin-relatorios') { _ctrFull = null; relatorios(); } else if (id === 'p-fin-pendguess') pendGuess(); else if (id === 'p-fin-retorno') { if (_retAb) retAbrir(_retAb.r.id); else retorno(); } else if (id === 'p-fin-lotes') { _ctrFull = null; if (_loteAb) loteAbrir(_loteAb.l.id); else if (!_novo) lotes(); }
  }
  window.Financeiro = { painel, conferencia, fichaPagina, procurar, ficha, filtrar, filtrarRemessa, buscar, tratar, desfazer, csv, atualizarAgora, recarregar, relatorios, relTipo, relMes, relCsv, relAbrir,
    lotes, loteNovo, loteComo, loteCampo, loteMarcar, loteData, loteColar, loteSalvar, loteAbrir, loteAprovar, loteCancelar, loteExcluir, loteCsv, loteRepGuess, loteBolGuess, loteCancelarNovo, loteCancelarSalvar,
    retorno, retSubir, retAbrir, retFiltro, retMarcar, retLote, retExcluir, retCsv, pendGuess, pgFiltro, pgBusca, pgMarcar, pgCsv };
})();
