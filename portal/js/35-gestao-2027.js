/* =====================================================================
   GESTÃO › AVALIAÇÕES 2027 (11/12/2026 — reunião de líderes "Balanço 2026 · Plano 2027")
   Handover: ~/Downloads/planejamento-2027/handover-20261211/HANDOVER-PORTAL-AVALIACOES.md
   Banco: sql/2026-12-11-avaliacoes-2027.sql (gestao_metas, formato/anexo em gestao_avaliacoes,
          bucket gestao-avaliacoes, gestao_lembretes). Lembrete por e-mail: função avaliacoes-lembrete (site do jurídico).
   · Avaliação trimestral em 3 formatos:
       curta    = as metas da pessoa (resultado + atingiu?) e 3 perguntas — o PADRÃO novo;
       livre    = conversa registrada: texto e/ou anexo (PDF, Word, foto) — vale como avaliação feita;
       completa = o formulário antigo (js/11-gestao.js), para quem quiser.
   · Metas: 1 ou 2 por colaborador (gestao_metas); sugestões da área (colaborador_id nulo) aplicadas com um clique.
   · "Montar minha equipe": lista de todos com caixinhas (substitui o adicionar um por um).
   · Pendências do trimestre (só admin): por líder, quem falta — para cobrar na reunião quinzenal.
   Este arquivo SUBSTITUI carregarAvaliacoes / abrirAvaliacao / salvarAvaliacao / gerarTermo* do 11-gestao.js;
   o formato "completa" chama as versões antigas (guardadas em OLD).
   ===================================================================== */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BUCKET = 'gestao-avaliacoes', MAX_ARQ = 15 * 1024 * 1024, MAX_METAS = 2;
  const PERGUNTAS = [['bem', 'O que foi bem no trimestre?'], ['melhorar', 'O que precisa melhorar?'], ['precisa', 'O que a pessoa precisa de você, como líder?']];
  const FMT = {
    curta:    { ic: '⚡', lb: 'Curta',               ds: 'metas + 3 perguntas' },
    livre:    { ic: '💬', lb: 'Conversa registrada', ds: 'texto e/ou anexo (PDF, Word, foto)' },
    completa: { ic: '📋', lb: 'Completa',            ds: 'o formulário antigo, com notas' }
  };
  const ATING = { sim: ['Atingiu', '#047857', '#ecfdf5'], parcial: ['Parcial', '#b45309', '#fffbeb'], nao: ['Não atingiu', '#b91c1c', '#fef2f2'] };
  const ESPERADOS = ['Anderson', 'Camille'];   // líderes que ainda montam a equipe (até janeiro/2027)
  const OLD = { abrir: window.abrirAvaliacao, salvar: window.salvarAvaliacao, termo: window.gerarTermoAvaliacao, termoFin: window.gerarTermoAvaliacaoFinalizada };
  const S = { colab: null, nome: '', fmt: 'curta', aval: null, metas: [], penPeriodo: null, eqLider: null, eqVinc: [], eqMarc: new Set(), eqBusca: '' };
  const nomeJs = s => String(s || '').replace(/['"\\]/g, '');
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const diaBr = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const ini = n => String(n || '').split(' ').filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();
  const avatar = (n, cor, t = 36) => `<div style="width:${t}px;height:${t}px;border-radius:50%;background:${cor || '#1E2D4A'};color:#fff;display:flex;align-items:center;justify-content:center;font-size:${Math.round(t / 3)}px;font-weight:700;flex-shrink:0">${esc(ini(n))}</div>`;

  // modal criado na hora (não precisa de HTML fixo no index)
  function modal(id, largura) {
    let m = document.getElementById(id);
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = id;
      m.innerHTML = `<div class="modal" style="max-width:${largura || 640}px"><div class="mh"><div class="mt" id="${id}-t"></div><button class="mc" onclick="closeM('${id}')">×</button></div><div class="mb" id="${id}-b"></div><div class="mf" id="${id}-f"></div></div>`;
      document.body.appendChild(m);
    }
    return { t: document.getElementById(id + '-t'), b: document.getElementById(id + '-b'), f: document.getElementById(id + '-f') };
  }
  const aberto = id => !!document.getElementById(id)?.classList.contains('open');

  // ── storage (anexo da conversa) ──────────────────────────────────────────
  async function subir(arquivo, caminho) {
    const h = hdr({ 'Content-Type': arquivo.type || 'application/octet-stream', 'x-upsert': 'false' }); delete h.Prefer;
    const r = await fetch(`${SBU}/storage/v1/object/${BUCKET}/${caminho.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: h, body: arquivo });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('anexo: ' + (j.message || j.error || r.status)); }
  }
  async function abrirAnexo(caminho) {
    try {
      const h = hdr({ 'Content-Type': 'application/json' }); delete h.Prefer;
      const r = await fetch(`${SBU}/storage/v1/object/sign/${BUCKET}/${caminho.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: h, body: JSON.stringify({ expiresIn: 300 }) });
      const j = await r.json(); if (!r.ok || !j.signedURL) throw new Error(j.message || 'não consegui abrir o anexo');
      window.open(SBU + '/storage/v1' + j.signedURL, '_blank', 'noopener');
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function apagarAnexo(caminho) {
    try { const h = hdr({ 'Content-Type': 'application/json' }); delete h.Prefer;
      await fetch(`${SBU}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: h, body: JSON.stringify({ prefixes: [caminho] }) }); } catch (_) {}
  }

  // ══════════════════════════════════════════════════════════════════════
  // 1. LISTA DE AVALIAÇÕES (cards por liderado)
  // ══════════════════════════════════════════════════════════════════════
  async function carregarAvaliacoes() {
    const el = document.getElementById('avaliacoes-lista');
    if (!el) return;
    el.innerHTML = 'Carregando...';
    try {
      let q = '?ativo=eq.true&select=*,colaborador:usuarios!gestao_liderados_colaborador_id_fkey(id,nome,cor_avatar,dept),lider:usuarios!gestao_liderados_lider_id_fkey(id,nome)';
      if (!_isAdmin()) q += `&lider_id=eq.${CUR.id}`;
      const lista = await db.get('gestao_liderados', q);
      _gestaoLiderados = lista || [];
      if (!_gestaoLiderados.length) {
        el.innerHTML = `<div class="empty"><div class="ei">📝</div><p>Sua equipe ainda não está cadastrada.</p>
          <p style="margin-top:12px"><button class="btn btn-p" onclick="Gestao27.equipe()">👥 Montar minha equipe</button></p></div>`;
        return;
      }
      const periodo = _periodoAvalSelecionado(), ehAtual = periodo === _periodoAtual('trimestral');
      const ids = _gestaoLiderados.map(l => l.colaborador?.id).filter(Boolean);
      const [avals, metas] = await Promise.all([
        db.get('gestao_avaliacoes', `?periodo=eq.${periodo}&colaborador_id=in.(${ids.join(',')})&select=id,colaborador_id,status,formato,anexo_nome`),
        db.get('gestao_metas', `?ativa=eq.true&colaborador_id=in.(${ids.join(',')})&select=colaborador_id,descricao,alvo&order=ordem.asc`)
      ]);
      const byColab = {}; (avals || []).forEach(a => byColab[a.colaborador_id] = a);
      const metasDe = {}; (metas || []).forEach(m => (metasDe[m.colaborador_id] = metasDe[m.colaborador_id] || []).push(m));
      const prazo = _prazoTrimestre();
      const pend = _gestaoLiderados.filter(l => byColab[l.colaborador?.id]?.status !== 'finalizada').length;
      const semMeta = _gestaoLiderados.filter(l => !(metasDe[l.colaborador?.id] || []).length).length;

      let aviso = '';
      const caixa = (cor, fundo, borda, txt) => `<div style="padding:12px 14px;background:${fundo};border:1px solid ${borda};border-left:4px solid ${cor};border-radius:8px;margin-bottom:14px;font-size:13px">${txt}</div>`;
      if (ehAtual && pend && prazo.vencido) aviso = caixa('#dc2626', '#fef2f2', '#fecaca', `⛔ <b>Avaliações em atraso.</b> O trimestre fechou em <b>${prazo.fimStr}</b> e faltam <b>${pend}</b>.`);
      else if (ehAtual && pend && prazo.cobrando) aviso = caixa('#d97706', '#fffbeb', '#fde68a', `⏰ <b>Prazo chegando:</b> entregar até <b>${prazo.fimStr}</b> (faltam ${prazo.diasRestantes} dia(s)). Pendentes: <b>${pend}</b>.`);
      else if (!ehAtual && pend) aviso = caixa('#3b82f6', '#eff6ff', '#bfdbfe', `📌 Você está vendo um <b>trimestre anterior</b> (${_formatPeriodo(periodo)}). Não finalizadas: <b>${pend}</b>.`);

      const selPeriodo = `<select onchange="mudarPeriodoAval(this.value)" style="padding:6px 12px;border:1.5px solid var(--borda);border-radius:8px;font-size:13px;font-weight:600">
        ${_periodosTrimestrais(6).map(p => `<option value="${p}" ${p === periodo ? 'selected' : ''}>${_formatPeriodo(p)}${p === _periodoAtual('trimestral') ? ' (atual)' : ''}</option>`).join('')}</select>`;
      const como = `<div style="padding:12px 14px;background:#f8fafc;border:1px solid var(--borda);border-radius:10px;margin-bottom:14px;font-size:13px;color:#334155;line-height:1.55">
        <b>Como funciona em 2027:</b> uma avaliação por pessoa a cada trimestre, no formato que você preferir —
        <b>⚡ Curta</b> (as metas da pessoa + 3 perguntas, uns 5 minutos), <b>💬 Conversa registrada</b> (escreva o resumo ou anexe suas anotações, PDF, Word ou foto)
        ou <b>📋 Completa</b> (o formulário antigo). Qualquer uma, finalizada, conta como avaliação feita.
        ${semMeta ? `<div style="margin-top:6px;color:#b45309">🎯 <b>${semMeta}</b> pessoa(s) ainda sem meta — cadastre 1 ou 2 metas em “🎯 Metas”.</div>` : ''}</div>`;

      el.innerHTML = aviso + como + `<p style="font-size:13px;color:#64748b;margin-bottom:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">Período: ${selPeriodo}${ehAtual ? ` · entrega até <b>${prazo.fimStr}</b>` : ''} · <b>${_gestaoLiderados.length - pend}</b> de ${_gestaoLiderados.length} feitas</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px">
        ${_gestaoLiderados.slice().sort((a, b) => String(a.colaborador?.nome).localeCompare(String(b.colaborador?.nome))).map(l => {
          const c = l.colaborador || {}, av = byColab[c.id], ms = metasDe[c.id] || [], nm = nomeJs(c.nome);
          const fin = av?.status === 'finalizada', ras = av?.status === 'rascunho';
          const f = FMT[av?.formato || 'completa'];
          const badge = fin ? `<span class="badge b-green">✅ Feita · ${f.ic} ${f.lb}</span>` : ras ? `<span class="badge b-amber">✏️ Rascunho · ${f.ic} ${f.lb}</span>` : '<span class="badge b-gray">— Pendente</span>';
          const cobrar = ehAtual && (prazo.cobrando || prazo.vencido) && !fin;
          const lMetas = ms.length ? ms.map(m => `<div style="font-size:12px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">🎯 ${esc(m.descricao)}${m.alvo ? ` — <b>${esc(m.alvo)}</b>` : ''}</div>`).join('')
            : `<div style="font-size:12px;color:#b45309">🎯 sem meta cadastrada</div>`;
          return `<div style="padding:16px;border:1px solid ${cobrar ? (prazo.vencido ? '#fecaca' : '#fde68a') : 'var(--borda)'};border-radius:12px;display:flex;flex-direction:column">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">${avatar(c.nome, c.cor_avatar, 42)}
              <div style="flex:1;min-width:0"><div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.nome || '—')}</div>
              <div style="font-size:11px;color:#94a3b8">${esc(c.dept || '—')}${_isAdmin() && l.lider?.nome ? ' · líder: ' + esc(l.lider.nome) : ''}</div></div></div>
            <div style="margin-bottom:8px">${badge}</div>
            <div style="margin-bottom:12px;flex:1">${lMetas}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn btn-p bsm" style="flex:1;min-width:90px" onclick="abrirAvaliacao('${c.id}','${nm}')">${av ? (fin ? 'Ver / editar' : 'Continuar') : 'Avaliar'}</button>
              <button class="btn btn-o bsm" onclick="Gestao27.metas('${c.id}','${nm}')">🎯 Metas</button>
              <button class="btn btn-o bsm" onclick="abrirHistoricoColab('${c.id}','${nm}')">📈</button>
              ${fin ? `<button class="btn btn-o bsm" title="Termo em PDF" onclick="gerarTermoAvaliacaoFinalizada('${c.id}','${nm}')">📄</button>` : ''}
            </div></div>`;
        }).join('')}</div>`;
    } catch (e) { console.error('[carregarAvaliacoes 2027]', e); el.innerHTML = `<div class="empty"><div class="ei">⚠️</div><p>Erro: ${esc(e.message)}</p></div>`; }
  }

  // ══════════════════════════════════════════════════════════════════════
  // 2. FORMULÁRIO (curta / conversa / completa)
  // ══════════════════════════════════════════════════════════════════════
  // manter = reabrir com o que já foi digitado (troca de formato / volta das metas), sem reler a avaliação do banco
  async function abrirAvaliacao(colabId, nome, fmtForcado, manter) {
    const mesmo = S.colab === String(colabId) && aberto('m-avaliacao');
    const emMemoria = manter && mesmo ? S.aval : undefined;
    S.colab = String(colabId); S.nome = nome;
    _gestaoAvalAlvo = { id: colabId, nome };
    document.getElementById('aval-titulo').textContent = `Avaliação trimestral — ${nome}`;
    const form = document.getElementById('aval-form');
    form.innerHTML = 'Carregando...';
    openM('m-avaliacao');
    try {
      const periodo = _periodoAvalSelecionado();
      const [ex, metas] = await Promise.all([
        db.get('gestao_avaliacoes', `?colaborador_id=eq.${colabId}&periodo=eq.${periodo}&limit=1`),
        db.get('gestao_metas', `?colaborador_id=eq.${colabId}&ativa=eq.true&order=ordem.asc,id.asc`)
      ]);
      S.aval = emMemoria !== undefined ? emMemoria : (ex?.[0] || null); S.metas = metas || [];
      S.fmt = fmtForcado || (mesmo && S.fmt) || S.aval?.formato || 'curta';
      if (S.fmt === 'completa') {
        await OLD.abrir(colabId, nome);           // formulário antigo (preenche #aval-form)
        form.insertAdjacentHTML('afterbegin', barraFormato(periodo, true));   // o formulário antigo já tem o cabeçalho azul
        return;
      }
      form.innerHTML = barraFormato(periodo) + (S.fmt === 'livre' ? htmlLivre() : htmlCurta());
    } catch (e) { console.error('[abrirAvaliacao 2027]', e); form.innerHTML = `Erro: ${esc(e.message)}`; }
  }

  function barraFormato(periodo, soBotoes) {
    const fin = S.aval?.id && S.aval.status === 'finalizada';
    return (soBotoes ? '' : `<div style="padding:12px 14px;background:linear-gradient(90deg,#2a4070,#4a6090);color:#fff;border-radius:10px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div><div style="font-size:12px;opacity:.85">Avaliação do trimestre</div><div style="font-size:18px;font-weight:700">${_formatPeriodo(periodo)}</div></div>
        <div style="font-size:12px;opacity:.9">${fin ? '✅ Finalizada' : S.aval?.id ? '✏️ Rascunho salvo' : 'Nova'}</div></div>`) +
      `<div style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap">${Object.entries(FMT).map(([k, f]) => {
        const sel = k === S.fmt;
        return `<button type="button" onclick="Gestao27.formato('${k}')" style="flex:1;min-width:150px;text-align:left;padding:9px 12px;border-radius:10px;cursor:pointer;border:1.5px solid ${sel ? '#2a4070' : 'var(--borda)'};background:${sel ? '#eef2f8' : '#fff'}">
          <div style="font-weight:700;font-size:13px;color:${sel ? '#2a4070' : '#334155'}">${f.ic} ${f.lb}</div><div style="font-size:11px;color:#64748b">${f.ds}</div></button>`;
      }).join('')}</div>`;
  }

  function htmlMetas() {
    const salvas = {}; (S.aval?.metas || []).forEach(m => { salvas[m.id] = m; });
    if (!S.metas.length) return `<div style="padding:12px 14px;border:1px dashed #f59e0b;background:#fffbeb;border-radius:10px;font-size:13px;margin-bottom:14px">
        🎯 ${esc(S.nome)} ainda não tem meta cadastrada. <button class="btn btn-o bxs" onclick="Gestao27.metas('${S.colab}','${nomeJs(S.nome)}',true)">Cadastrar meta</button>
        <div style="font-size:12px;color:#92400e;margin-top:4px">Dá para finalizar sem meta, mas a reunião de resultados vai pedir.</div></div>`;
    return `<div style="margin-bottom:16px;border:1px solid var(--borda);border-radius:10px;overflow:hidden">
      <div style="padding:10px 14px;background:var(--bg);font-weight:700;font-size:13px;display:flex;justify-content:space-between;align-items:center">🎯 Metas do trimestre
        <button class="btn btn-o bxs" onclick="Gestao27.metas('${S.colab}','${nomeJs(S.nome)}',true)">Editar metas</button></div>
      <div style="padding:12px 14px">${S.metas.map(m => {
        const v = salvas[m.id] || {};
        return `<div style="margin-bottom:12px" data-meta="${m.id}">
          <div style="font-size:13px;font-weight:600">${esc(m.descricao)}${m.alvo ? ` — <span style="color:#2a4070">${esc(m.alvo)}</span>` : ''}</div>
          ${m.como_medir ? `<div style="font-size:11px;color:#94a3b8;margin-bottom:6px">Como medir: ${esc(m.como_medir)}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <input class="av27-res" data-id="${m.id}" placeholder="Resultado no trimestre (ex.: 6 por semana)" value="${esc(v.resultado || '')}" style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--borda);border-radius:8px;font-size:13px">
            <div style="display:flex;gap:4px">${Object.entries(ATING).map(([k, a]) => `<label style="display:flex;align-items:center;gap:4px;padding:7px 9px;white-space:nowrap;border:1.5px solid ${v.atingiu === k ? a[1] : 'var(--borda)'};background:${v.atingiu === k ? a[2] : '#fff'};color:${v.atingiu === k ? a[1] : '#64748b'};border-radius:8px;font-size:12px;font-weight:600;cursor:pointer">
              <input type="radio" name="av27-at-${m.id}" value="${k}" ${v.atingiu === k ? 'checked' : ''} onchange="Gestao27.marcaAting(this)" style="margin:0">${a[0]}</label>`).join('')}</div>
          </div></div>`;
      }).join('')}</div></div>`;
  }

  function htmlCurta() {
    const r = S.aval?.respostas || {};
    return htmlMetas() + `<div style="border:1px solid var(--borda);border-radius:10px;overflow:hidden;margin-bottom:14px">
      <div style="padding:10px 14px;background:var(--bg);font-weight:700;font-size:13px">💭 3 perguntas</div>
      <div style="padding:14px">${PERGUNTAS.map(([k, p], i) => `<div style="margin-bottom:12px">
        <label style="font-size:13px;display:block;margin-bottom:5px;font-weight:600">${i + 1}. ${p}</label>
        <textarea id="av27-${k}" rows="3" style="width:100%;padding:10px;border:1px solid var(--borda);border-radius:8px;font-family:inherit;font-size:13px;resize:vertical">${esc(r[k] || '')}</textarea></div>`).join('')}
      </div></div>`;
  }

  function htmlLivre() {
    const a = S.aval || {};
    return `<div style="font-size:13px;color:#475569;margin-bottom:12px">Fez do seu jeito (bate-papo, avaliação própria, anotações no papel)? Registre aqui: um resumo escrito <b>ou</b> o arquivo — os dois também valem.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <label style="font-size:13px;font-weight:600">Data da conversa<br><input type="date" id="av27-data" value="${esc(a.data_conversa || hojeIso())}" style="margin-top:4px;padding:7px 10px;border:1px solid var(--borda);border-radius:8px"></label></div>
      <label style="font-size:13px;font-weight:600;display:block;margin-bottom:5px">Resumo da conversa e o que ficou combinado</label>
      <textarea id="av27-texto" rows="7" style="width:100%;padding:10px;border:1px solid var(--borda);border-radius:8px;font-family:inherit;font-size:13px;resize:vertical">${esc(a.formato === 'livre' ? (a.observacoes || '') : '')}</textarea>
      <div style="margin-top:12px;padding:12px 14px;border:1px dashed var(--borda);border-radius:10px">
        <div style="font-size:13px;font-weight:600;margin-bottom:6px">📎 Anexo (PDF, Word ou foto — até 15 MB)</div>
        ${a.anexo_path ? `<div style="font-size:13px;margin-bottom:8px">Anexado: <a href="#" onclick="Gestao27.anexo('${esc(a.anexo_path)}');return false">${esc(a.anexo_nome || 'arquivo')}</a> <span style="color:#94a3b8">(escolher outro arquivo substitui)</span></div>` : ''}
        <input type="file" id="av27-arq" accept=".pdf,.doc,.docx,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document">
      </div>
      ${S.metas.length ? `<div style="margin-top:14px">${htmlMetas()}</div>` : ''}`;
  }

  function marcaAting(inp) {
    document.querySelectorAll(`input[name="${inp.name}"]`).forEach(o => {
      const a = ATING[o.value], l = o.closest('label'); if (!l) return;
      l.style.borderColor = o.checked ? a[1] : 'var(--borda)'; l.style.background = o.checked ? a[2] : '#fff'; l.style.color = o.checked ? a[1] : '#64748b';
    });
  }

  // guarda o que já foi digitado antes de trocar de formato / reabrir
  function lerForm() {
    const metas = S.metas.map(m => ({ id: m.id, descricao: m.descricao, alvo: m.alvo || '', como_medir: m.como_medir || '',
      resultado: (document.querySelector(`.av27-res[data-id="${m.id}"]`)?.value || '').trim(),
      atingiu: document.querySelector(`input[name="av27-at-${m.id}"]:checked`)?.value || '' }));
    const respostas = Object.assign({}, S.aval?.respostas || {});
    PERGUNTAS.forEach(([k]) => { const el = document.getElementById('av27-' + k); if (el) respostas[k] = el.value.trim(); });
    return { metas, respostas, texto: document.getElementById('av27-texto')?.value.trim(), data: document.getElementById('av27-data')?.value || null,
      arq: document.getElementById('av27-arq')?.files?.[0] || null };
  }

  function guardaDigitado() {
    const f = lerForm();
    S.aval = Object.assign({}, S.aval || {}, { metas: f.metas, respostas: f.respostas, data_conversa: f.data || S.aval?.data_conversa });
    if (f.texto != null) Object.assign(S.aval, { observacoes: f.texto, formato: 'livre' });
  }
  function formato(k) {
    if (k === S.fmt) return;
    if (S.fmt !== 'completa') guardaDigitado();
    abrirAvaliacao(S.colab, S.nome, k, S.fmt !== 'completa');
  }

  async function salvarAvaliacao(status) {
    if (!S.colab) return;
    const periodo = _periodoAvalSelecionado();
    if (S.fmt === 'completa') {
      await OLD.salvar(status);
      try { const ex = await db.get('gestao_avaliacoes', `?colaborador_id=eq.${S.colab}&periodo=eq.${periodo}&select=id,formato&limit=1`);
        if (ex?.[0] && ex[0].formato !== 'completa') await db.patch('gestao_avaliacoes', ex[0].id, { formato: 'completa' }); } catch (_) {}
      return;
    }
    const f = lerForm();
    if (f.arq && f.arq.size > MAX_ARQ) { toast('O anexo passa de 15 MB.', 'err'); return; }
    if (status === 'finalizada') {
      if (S.fmt === 'curta') {
        const falta = PERGUNTAS.map(([k], i) => f.respostas[k] ? 0 : i + 1).filter(Boolean);
        if (falta.length) { toast(`Responda a pergunta ${falta.join(' e ')} para finalizar.`, 'err'); return; }
        if (f.metas.some(m => !m.atingiu)) { toast('Marque, em cada meta, se atingiu, parcial ou não atingiu.', 'err'); return; }
      } else if (!f.texto && !f.arq && !S.aval?.anexo_path) { toast('Escreva o resumo ou anexe o arquivo para finalizar.', 'err'); return; }
    }
    const btns = document.querySelectorAll('#m-avaliacao .mf button'); btns.forEach(b => b.disabled = true);
    try {
      const dados = { formato: S.fmt, status, metas: f.metas, respostas: f.respostas, finalizada_em: status === 'finalizada' ? new Date().toISOString() : null };
      if (S.fmt === 'livre') {
        dados.observacoes = f.texto || ''; dados.data_conversa = f.data || null;
        if (f.arq) {
          const nomeArq = f.arq.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
          const caminho = `${S.colab}/${periodo}/${Date.now()}-${nomeArq}`;
          await subir(f.arq, caminho);
          if (S.aval?.anexo_path) apagarAnexo(S.aval.anexo_path);
          dados.anexo_path = caminho; dados.anexo_nome = f.arq.name;
        }
      }
      const ex = await db.get('gestao_avaliacoes', `?colaborador_id=eq.${S.colab}&periodo=eq.${periodo}&select=id&limit=1`);
      if (ex?.length) await db.patch('gestao_avaliacoes', ex[0].id, dados);
      else await db.post('gestao_avaliacoes', Object.assign({ colaborador_id: S.colab, lider_id: CUR.id, periodo }, dados));
      closeM('m-avaliacao');
      toast(status === 'finalizada' ? '✅ Avaliação finalizada!' : '💾 Rascunho salvo', 'ok');
      carregarAvaliacoes();
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
    finally { btns.forEach(b => b.disabled = false); }
  }

  // ── termo em PDF (curta e conversa; a completa usa o termo antigo) ─────────
  function termoHtml(d) {
    const per = _formatPeriodo(d.periodo), hoje = new Date().toLocaleDateString('pt-BR'), fin = d.status === 'finalizada';
    const metas = (d.metas || []).length ? `<h3>Metas do trimestre</h3><table class="qt"><tr><th>Meta</th><th>Resultado</th><th>Situação</th></tr>${d.metas.map(m =>
      `<tr><td>${esc(m.descricao)}${m.alvo ? ' — <b>' + esc(m.alvo) + '</b>' : ''}${m.como_medir ? `<div class="mm">Como medir: ${esc(m.como_medir)}</div>` : ''}</td><td>${esc(m.resultado || '—')}</td><td class="a">${ATING[m.atingiu] ? ATING[m.atingiu][0] : '—'}</td></tr>`).join('')}</table>` : '';
    const corpo = d.formato === 'livre'
      ? `<h3>Conversa${d.data_conversa ? ' de ' + diaBr(d.data_conversa) : ''}</h3><div class="obs">${esc(d.texto || '—')}</div>${d.anexo_nome ? `<p class="mm">Anexo registrado no portal: ${esc(d.anexo_nome)}</p>` : ''}`
      : `<h3>Perguntas</h3>${PERGUNTAS.map(([k, p], i) => `<div class="pq">${i + 1}. ${esc(p)}</div><div class="obs">${esc((d.respostas || {})[k] || '—')}</div>`).join('')}`;
    return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Avaliação — ${esc(d.colab)} — ${esc(per)}</title><style>
      @page{size:A4;margin:18mm 16mm}*{box-sizing:border-box}body{font-family:'Segoe UI',Arial,sans-serif;color:#1a2233;font-size:12px;line-height:1.5;margin:0}
      .hd{text-align:center;border-bottom:2px solid #2a4070;padding-bottom:12px;margin-bottom:16px}.hd h1{font-size:18px;color:#2a4070;margin:0 0 2px}.hd p{margin:0;color:#64748b;font-size:11px}
      table.meta{width:100%;border-collapse:collapse;margin-bottom:14px}table.meta td{padding:5px 8px;border:1px solid #d8e0ec}table.meta td.k{background:#eef2f8;font-weight:700;width:120px;color:#2a4070}
      h3{font-size:13px;color:#2a4070;margin:16px 0 6px;border-left:4px solid #2a4070;padding-left:8px}
      table.qt{width:100%;border-collapse:collapse}table.qt td,table.qt th{padding:6px 8px;border:1px solid #e2e8f0;vertical-align:top;text-align:left}table.qt th{background:#eef2f8;color:#2a4070}table.qt td.a{width:100px;text-align:center}
      .mm{font-size:10.5px;color:#64748b}.pq{font-weight:700;margin-top:10px}.obs{margin-top:4px;padding:8px 10px;border:1px solid #e2e8f0;background:#fffdf5;border-radius:4px;white-space:pre-wrap}
      .ciente{margin-top:20px;font-size:11px;color:#475569}.ass{display:flex;gap:48px;margin-top:54px;page-break-inside:avoid}.ass .c{flex:1;text-align:center}.ass .ln{border-top:1px solid #1a2233;margin-bottom:6px}.ass .rl{font-size:11px;color:#64748b}
      .ft{margin-top:26px;font-size:10px;color:#94a3b8;text-align:center;border-top:1px solid #e2e8f0;padding-top:8px}
      .draft{position:fixed;top:42%;left:50%;transform:translate(-50%,-50%) rotate(-25deg);font-size:96px;color:rgba(220,38,38,.07);font-weight:800;z-index:-1}
      @media print{.noprint{display:none}}.noprint{text-align:center;margin-bottom:14px}.noprint button{font:inherit;background:#2a4070;color:#fff;border:none;padding:9px 20px;border-radius:6px;cursor:pointer}
      </style></head><body>${fin ? '' : '<div class="draft">RASCUNHO</div>'}
      <div class="noprint"><button onclick="window.print()">🖨️ Imprimir / Salvar PDF</button></div>
      <div class="hd"><h1>Avaliação Trimestral</h1><p>Nova São Paulo Imobiliária · ${esc(FMT[d.formato]?.lb || '')}</p></div>
      <table class="meta"><tr><td class="k">Colaborador(a)</td><td>${esc(d.colab)}</td><td class="k">Departamento</td><td>${esc(d.dept || '—')}</td></tr>
        <tr><td class="k">Líder</td><td>${esc(d.lider)}</td><td class="k">Período</td><td>${esc(per)}</td></tr>
        <tr><td class="k">Situação</td><td>${fin ? 'Finalizada' : 'Rascunho'}</td><td class="k">Emitido em</td><td>${hoje}</td></tr></table>
      ${metas}${corpo}
      <div class="ciente">Declaro que esta avaliação foi conversada entre as partes e que o(a) colaborador(a) está ciente do seu conteúdo.</div>
      <div class="ass"><div class="c"><div class="ln"></div><b>${esc(d.colab)}</b><div class="rl">Colaborador(a) — ciente</div></div><div class="c"><div class="ln"></div><b>${esc(d.lider)}</b><div class="rl">Líder</div></div></div>
      <div class="ft">Documento gerado pelo Portal Nova São Paulo · Gestão &amp; Feedback · ${hoje}</div></body></html>`;
  }
  const deptDe = id => (_gestaoLiderados.find(l => String(l.colaborador?.id) === String(id))?.colaborador?.dept) || '';
  function gerarTermoAvaliacao() {
    if (!S.colab) { toast('Abra uma avaliação primeiro.', 'err'); return; }
    if (S.fmt === 'completa') return OLD.termo();
    const f = lerForm();
    _imprimirTermo(termoHtml({ formato: S.fmt, colab: S.nome, dept: deptDe(S.colab), lider: CUR?.nome || '', periodo: _periodoAvalSelecionado(), status: S.aval?.status || 'rascunho',
      metas: f.metas, respostas: f.respostas, texto: f.texto, data_conversa: f.data, anexo_nome: f.arq?.name || S.aval?.anexo_nome }));
  }
  async function gerarTermoAvaliacaoFinalizada(colabId, nome) {
    try {
      const periodo = _periodoAvalSelecionado();
      const [a] = await db.get('gestao_avaliacoes', `?colaborador_id=eq.${colabId}&periodo=eq.${periodo}&limit=1`) || [];
      if (!a) { toast('Avaliação não encontrada.', 'err'); return; }
      if (!a.formato || a.formato === 'completa') return OLD.termoFin(colabId, nome);
      const lid = USERS.find(u => String(u.id) === String(a.lider_id));
      _imprimirTermo(termoHtml({ formato: a.formato, colab: nome, dept: deptDe(colabId), lider: lid?.nome || CUR?.nome || '', periodo, status: a.status,
        metas: a.metas, respostas: a.respostas, texto: a.observacoes, data_conversa: a.data_conversa, anexo_nome: a.anexo_nome }));
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }

  // ══════════════════════════════════════════════════════════════════════
  // 3. METAS DA PESSOA (1 ou 2) + sugestões da área
  // ══════════════════════════════════════════════════════════════════════
  const M = { colab: null, nome: '', voltar: false, edit: null };
  async function metas(colabId, nome, voltarParaAvaliacao) {
    M.colab = String(colabId); M.nome = nome; M.voltar = !!voltarParaAvaliacao; M.edit = null;
    const m = modal('m-metas27', 620);
    m.t.textContent = `🎯 Metas — ${nome}`;
    m.f.innerHTML = `<button class="btn btn-p" onclick="Gestao27.metasFechar()">Pronto</button>`;
    openM('m-metas27');
    await metasRender();
  }
  async function metasRender() {
    const b = document.getElementById('m-metas27-b'); b.innerHTML = 'Carregando...';
    try {
      const qSug = _isAdmin() ? '' : `&lider_id=eq.${CUR.id}`;
      const [minhas, sug] = await Promise.all([
        db.get('gestao_metas', `?colaborador_id=eq.${M.colab}&ativa=eq.true&order=ordem.asc,id.asc`),
        db.get('gestao_metas', `?colaborador_id=is.null&ativa=eq.true${qSug}&select=*,lider:usuarios!gestao_metas_lider_id_fkey(nome)&order=area.asc,funcao.asc,ordem.asc`)
      ]);
      const cheio = minhas.length >= MAX_METAS && !M.edit;
      const e = M.edit ? minhas.find(x => String(x.id) === String(M.edit)) || {} : {};
      const inp = (id, ph, v) => `<input id="${id}" placeholder="${ph}" value="${esc(v || '')}" style="width:100%;padding:8px 10px;border:1px solid var(--borda);border-radius:8px;font-size:13px;margin-bottom:6px">`;
      b.innerHTML = `<div style="font-size:13px;color:#475569;margin-bottom:12px">Uma ou duas metas de produção, cada uma com <b>número</b> e <b>forma de medir</b>. Elas aparecem na avaliação do trimestre para marcar o resultado.</div>
        ${minhas.length ? minhas.map((x, i) => `<div style="padding:10px 12px;border:1px solid var(--borda);border-radius:10px;margin-bottom:8px;display:flex;gap:10px;align-items:flex-start">
          <div style="font-weight:800;color:#2a4070">${i + 1}</div>
          <div style="flex:1"><div style="font-weight:600;font-size:13px">${esc(x.descricao)}${x.alvo ? ` — <span style="color:#2a4070">${esc(x.alvo)}</span>` : ''}</div>
            <div style="font-size:11px;color:#94a3b8">${x.como_medir ? 'Como medir: ' + esc(x.como_medir) : 'sem forma de medir'}</div></div>
          <button class="btn btn-o bxs" onclick="Gestao27.metaEditar(${x.id})">Editar</button>
          <button class="btn btn-o bxs" style="color:var(--danger)" onclick="Gestao27.metaExcluir(${x.id})">🗑️</button></div>`).join('')
          : '<div style="padding:12px;text-align:center;color:#94a3b8;font-size:13px;border:1px dashed var(--borda);border-radius:10px;margin-bottom:8px">Nenhuma meta ainda.</div>'}
        ${cheio ? `<div style="font-size:12px;color:#64748b;margin:6px 0 14px">Já tem ${MAX_METAS} metas — o limite combinado. Para trocar, edite ou exclua uma.</div>` : `
        <div style="padding:12px;border:1px solid #c7d2fe;background:#f8faff;border-radius:10px;margin:10px 0 14px">
          <div style="font-weight:700;font-size:13px;margin-bottom:8px">${M.edit ? '✏️ Editar meta' : '+ Nova meta'}</div>
          ${inp('mt27-desc', 'O que medir (ex.: Vistorias realizadas)', e.descricao)}
          ${inp('mt27-alvo', 'Número / prazo (ex.: 7 por semana)', e.alvo)}
          ${inp('mt27-medir', 'Como medir (ex.: relatório do Imoview)', e.como_medir)}
          <div style="display:flex;gap:6px;justify-content:flex-end">${M.edit ? '<button class="btn btn-o bsm" onclick="Gestao27.metaCancelar()">Cancelar</button>' : ''}<button class="btn btn-p bsm" onclick="Gestao27.metaSalvar()">${M.edit ? 'Salvar' : 'Adicionar'}</button></div></div>`}
        ${sug.length && !cheio && !M.edit ? `<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin-bottom:6px">Sugestões da área (o que os líderes mandaram) — clique para usar</div>
          ${sug.map(x => `<div style="padding:8px 10px;border:1px solid var(--borda);border-radius:8px;margin-bottom:6px;display:flex;gap:8px;align-items:center">
            <div style="flex:1;font-size:12.5px"><span style="color:#94a3b8">${esc(x.funcao || x.area || '')}${_isAdmin() && x.lider?.nome ? ' · ' + esc(x.lider.nome) : ''}</span><br><b>${esc(x.descricao)}</b>${x.alvo ? ' — ' + esc(x.alvo) : ''}${x.como_medir ? ` <span style="color:#94a3b8">(${esc(x.como_medir)})</span>` : ''}</div>
            <button class="btn btn-o bxs" onclick="Gestao27.metaUsar(${x.id})">Usar</button></div>`).join('')}` : ''}`;
    } catch (e) { b.innerHTML = 'Erro: ' + esc(e.message); }
  }
  async function metaSalvar() {
    const descricao = document.getElementById('mt27-desc')?.value.trim(), alvo = document.getElementById('mt27-alvo')?.value.trim(), como_medir = document.getElementById('mt27-medir')?.value.trim();
    if (!descricao) { toast('Diga o que a meta mede.', 'err'); return; }
    try {
      if (M.edit) await db.patch('gestao_metas', M.edit, { descricao, alvo, como_medir, atualizado_em: new Date().toISOString() });
      else {
        const n = (await db.get('gestao_metas', `?colaborador_id=eq.${M.colab}&ativa=eq.true&select=id`)).length;
        if (n >= MAX_METAS) { toast(`Máximo de ${MAX_METAS} metas.`, 'err'); return; }
        await db.post('gestao_metas', { colaborador_id: M.colab, lider_id: CUR.id, descricao, alvo, como_medir, ordem: n + 1, criado_por: CUR.id });
      }
      M.edit = null; toast('✅ Meta salva.', 'ok'); metasRender();
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function metaUsar(id) {
    try {
      const [s] = await db.get('gestao_metas', `?id=eq.${id}`);
      const n = (await db.get('gestao_metas', `?colaborador_id=eq.${M.colab}&ativa=eq.true&select=id`)).length;
      if (n >= MAX_METAS) { toast(`Máximo de ${MAX_METAS} metas.`, 'err'); return; }
      await db.post('gestao_metas', { colaborador_id: M.colab, lider_id: s.lider_id || CUR.id, area: s.area, funcao: s.funcao, descricao: s.descricao, alvo: s.alvo, como_medir: s.como_medir, ordem: n + 1, criado_por: CUR.id });
      toast('✅ Meta aplicada.', 'ok'); metasRender();
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  async function metaExcluir(id) {
    if (!confirm('Excluir esta meta? As avaliações já feitas guardam o resultado.')) return;
    try { await db.patch('gestao_metas', id, { ativa: false, atualizado_em: new Date().toISOString() }); metasRender(); } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  function metasFechar() {
    closeM('m-metas27');
    if (M.voltar && aberto('m-avaliacao')) { guardaDigitado(); abrirAvaliacao(M.colab, M.nome, S.fmt, true); }
    else if (document.getElementById('p-avaliacoes')?.classList.contains('active')) carregarAvaliacoes();
    else if (document.getElementById('p-liderados')?.classList.contains('active')) carregarLiderados();
  }

  // ══════════════════════════════════════════════════════════════════════
  // 4. MONTAR MINHA EQUIPE (caixinhas)
  // ══════════════════════════════════════════════════════════════════════
  function lideresPossiveis() {
    return (USERS || []).filter(u => u.ativo !== false && (String(u.id) === String(CUR.id) || u.admin ||
      (typeof LIDERES_GESTAO !== 'undefined' && LIDERES_GESTAO.some(l => String(u.nome || '').toLowerCase().includes(l.toLowerCase()))))).sort((a, b) => a.nome.localeCompare(b.nome));
  }
  async function equipe(liderId) {
    S.eqLider = String(liderId || S.eqLider || CUR.id); S.eqBusca = '';
    const m = modal('m-equipe27', 640);
    m.t.textContent = '👥 Montar equipe';
    m.f.innerHTML = `<button class="btn btn-o" style="margin-right:auto" onclick="closeM('m-equipe27');abrirNovoFuncionario()">+ Pessoa que não está na lista</button>
      <button class="btn btn-o" onclick="closeM('m-equipe27')">Cancelar</button><button class="btn btn-p" id="eq27-salvar" onclick="Gestao27.equipeSalvar()">Salvar equipe</button>`;
    m.b.innerHTML = 'Carregando...';
    openM('m-equipe27');
    try {
      S.eqVinc = await db.get('gestao_liderados', '?ativo=eq.true&select=id,lider_id,colaborador_id');
      S.eqMarc = new Set(S.eqVinc.filter(v => String(v.lider_id) === S.eqLider).map(v => String(v.colaborador_id)));
      S.eqOrig = new Set(S.eqMarc);
      equipeRender();
    } catch (e) { m.b.innerHTML = 'Erro: ' + esc(e.message); }
  }
  function equipeRender() {
    const b = document.getElementById('m-equipe27-b');
    const nomeU = {}; (USERS || []).forEach(u => nomeU[u.id] = u.nome);
    const liderDe = {}; S.eqVinc.forEach(v => liderDe[v.colaborador_id] = v.lider_id);
    const busca = S.eqBusca.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const pessoas = (USERS || []).filter(u => u.ativo !== false && String(u.id) !== S.eqLider)
      .filter(u => !busca || (u.nome + ' ' + (u.dept || '')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(busca))
      .sort((a, b) => (S.eqMarc.has(String(b.id)) - S.eqMarc.has(String(a.id))) || a.nome.localeCompare(b.nome));
    const lid = nomeU[S.eqLider] || '';
    const selLider = _isAdmin() ? `<label style="font-size:13px;font-weight:600;display:block;margin-bottom:10px">Equipe de
        <select onchange="Gestao27.equipe(this.value)" style="margin-left:6px;padding:6px 10px;border:1.5px solid var(--borda);border-radius:8px">${lideresPossiveis().map(u => `<option value="${u.id}" ${String(u.id) === S.eqLider ? 'selected' : ''}>${esc(u.nome)}</option>`).join('')}</select></label>` : '';
    b.innerHTML = `${selLider}<div style="font-size:13px;color:#475569;margin-bottom:10px">Marque quem responde diretamente a ${_isAdmin() && S.eqLider !== String(CUR.id) ? esc(lid) : 'você'}. <b>${S.eqMarc.size}</b> marcado(s).
        Quem já é de outro líder aparece com o nome dele — marcar transfere para esta equipe.</div>
      <input id="eq27-busca" placeholder="🔎 Procurar por nome ou setor" value="${esc(S.eqBusca)}" oninput="Gestao27.equipeBusca(this.value)" style="width:100%;padding:9px 12px;border:1.5px solid var(--borda);border-radius:8px;font-size:13px;margin-bottom:10px">
      <div style="max-height:52vh;overflow:auto;border:1px solid var(--borda);border-radius:10px">${pessoas.map(u => {
        const on = S.eqMarc.has(String(u.id)), outro = liderDe[u.id] && String(liderDe[u.id]) !== S.eqLider;
        return `<label style="display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--borda);cursor:pointer;background:${on ? '#f0fdf4' : '#fff'}">
          <input type="checkbox" ${on ? 'checked' : ''} onchange="Gestao27.equipeMarca('${u.id}',this.checked)">${avatar(u.nome, u.cor_avatar, 28)}
          <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">${esc(u.nome)}</div><div style="font-size:11px;color:#94a3b8">${esc(u.dept || '')}${outro ? ` · <span style="color:#b45309">equipe de ${esc(nomeU[liderDe[u.id]] || 'outro líder')}</span>` : ''}</div></div></label>`;
      }).join('') || '<div style="padding:14px;color:#94a3b8;font-size:13px">Ninguém com esse nome.</div>'}</div>`;
    const i = document.getElementById('eq27-busca'); if (i && S.eqBusca) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  async function equipeSalvar() {
    const novos = [...S.eqMarc].filter(id => !S.eqOrig.has(id)), saem = [...S.eqOrig].filter(id => !S.eqMarc.has(id));
    if (!novos.length && !saem.length) { closeM('m-equipe27'); return; }
    const nomeU = {}; (USERS || []).forEach(u => nomeU[u.id] = u.nome);
    const transf = novos.filter(id => S.eqVinc.some(v => String(v.colaborador_id) === id && String(v.lider_id) !== S.eqLider));
    const msg = [novos.length && `Entram ${novos.length}: ${novos.map(id => nomeU[id]).join(', ')}`, transf.length && (transf.length === 1 ? '(1 vem de outra equipe e será transferido)' : `(${transf.length} vêm de outra equipe e serão transferidos)`),
      saem.length && `Saem ${saem.length}: ${saem.map(id => nomeU[id]).join(', ')}`].filter(Boolean).join('\n');
    if (!confirm(msg + '\n\nConfirmar?')) return;
    const btn = document.getElementById('eq27-salvar'); if (btn) btn.disabled = true;
    const hoje = hojeIso();
    try {
      for (const id of novos) {   // mesma regra do salvarLiderado: reaproveita a linha do colaborador (restrição única)
        const todos = await db.get('gestao_liderados', `?colaborador_id=eq.${id}&select=id,lider_id,ativo&order=id.desc`);
        const reap = (todos || []).find(r => r.ativo) || (todos || [])[0];
        if (reap) await db.patch('gestao_liderados', reap.id, { lider_id: S.eqLider, ativo: true, data_inicio: hoje, data_fim: null });
        else await db.post('gestao_liderados', { lider_id: S.eqLider, colaborador_id: id, ativo: true, data_inicio: hoje });
      }
      for (const id of saem) {
        const v = S.eqVinc.find(x => String(x.colaborador_id) === id && String(x.lider_id) === S.eqLider);
        if (v) await db.patch('gestao_liderados', v.id, { ativo: false, data_fim: hoje });
      }
      closeM('m-equipe27'); toast('✅ Equipe salva.', 'ok');
      if (document.getElementById('p-liderados')?.classList.contains('active')) carregarLiderados();
      if (document.getElementById('p-avaliacoes')?.classList.contains('active')) carregarAvaliacoes();
    } catch (e) { toast('Erro: ' + e.message, 'err'); if (btn) btn.disabled = false; }
  }

  // ══════════════════════════════════════════════════════════════════════
  // 5. PENDÊNCIAS DO TRIMESTRE (admin) — para cobrar na reunião quinzenal
  // ══════════════════════════════════════════════════════════════════════
  async function pendencias(periodo) {
    const el = document.getElementById('aval-pend-root'); if (!el) return;
    if (!_isAdmin()) { el.innerHTML = '<div class="empty"><p>Só para administradores.</p></div>'; return; }
    if (periodo) S.penPeriodo = periodo;
    const per = S.penPeriodo || _periodoAtual('trimestral');
    el.innerHTML = 'Carregando...';
    try {
      const [vinc, avals, metas, lembr] = await Promise.all([
        db.get('gestao_liderados', '?ativo=eq.true&select=lider_id,colaborador_id,colaborador:usuarios!gestao_liderados_colaborador_id_fkey(nome)'),
        db.get('gestao_avaliacoes', `?periodo=eq.${per}&select=colaborador_id,status,formato`),
        db.get('gestao_metas', '?ativa=eq.true&colaborador_id=not.is.null&select=colaborador_id'),
        db.get('gestao_lembretes', `?periodo=eq.${per}&order=enviado_em.desc`).catch(() => [])
      ]);
      const av = {}; avals.forEach(a => av[a.colaborador_id] = a);
      const comMeta = new Set(metas.map(m => String(m.colaborador_id)));
      const nomeU = {}; (USERS || []).forEach(u => nomeU[u.id] = u.nome);
      const L = {};
      vinc.forEach(v => { (L[v.lider_id] = L[v.lider_id] || []).push(v); });
      (USERS || []).filter(u => ESPERADOS.includes(u.nome) && !L[u.id]).forEach(u => { L[u.id] = []; });
      const linhas = Object.entries(L).map(([lid, eq]) => {
        const feitas = eq.filter(v => av[v.colaborador_id]?.status === 'finalizada'), ras = eq.filter(v => av[v.colaborador_id]?.status === 'rascunho');
        const pend = eq.filter(v => av[v.colaborador_id]?.status !== 'finalizada');
        const porFmt = {}; feitas.forEach(v => { const f = av[v.colaborador_id].formato || 'completa'; porFmt[f] = (porFmt[f] || 0) + 1; });
        return { lid, nome: nomeU[lid] || '—', eq, feitas, ras, pend, porFmt, metas: eq.filter(v => comMeta.has(String(v.colaborador_id))).length };
      }).sort((a, b) => (!a.eq.length) - (!b.eq.length) || b.pend.length - a.pend.length || a.nome.localeCompare(b.nome));
      const tot = linhas.reduce((s, l) => s + l.eq.length, 0), totF = linhas.reduce((s, l) => s + l.feitas.length, 0), totM = linhas.reduce((s, l) => s + l.metas, 0);
      const semEq = linhas.filter(l => !l.eq.length);
      const outrosSemEq = (typeof LIDERES_GESTAO !== 'undefined' ? (USERS || []).filter(u => u.ativo !== false && !L[u.id] && !/telmo/i.test(u.nome) &&
        LIDERES_GESTAO.some(n => String(u.nome).toLowerCase().includes(n.toLowerCase()))) : []).map(u => u.nome);
      const prazo = _prazoTrimestre(), ehAtual = per === _periodoAtual('trimestral');
      const card = (n, lb, cor) => `<div style="flex:1;min-width:140px;padding:12px 14px;border:1px solid var(--borda);border-radius:12px"><div style="font-size:24px;font-weight:800;color:${cor}">${n}</div><div style="font-size:12px;color:#64748b">${lb}</div></div>`;
      S.penTexto = `Avaliações ${_formatPeriodo(per)} — ${totF} de ${tot} feitas\n` + linhas.filter(l => l.pend.length || !l.eq.length).map(l => !l.eq.length ? `• ${l.nome}: equipe não cadastrada`
        : `• ${l.nome}: faltam ${l.pend.length} de ${l.eq.length} (${l.pend.map(v => String(v.colaborador?.nome || '').split(' ')[0]).join(', ')})${l.metas < l.eq.length ? ` · ${l.eq.length - l.metas} sem meta` : ''}`).join('\n');
      el.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
          <select onchange="Gestao27.pendencias(this.value)" style="padding:6px 12px;border:1.5px solid var(--borda);border-radius:8px;font-weight:600">${_periodosTrimestrais(6).map(p => `<option value="${p}" ${p === per ? 'selected' : ''}>${_formatPeriodo(p)}${p === _periodoAtual('trimestral') ? ' (atual)' : ''}</option>`).join('')}</select>
          ${ehAtual ? `<span style="font-size:13px;color:#64748b">entrega até <b>${prazo.fimStr}</b> (${prazo.vencido ? 'vencido' : prazo.diasRestantes + ' dia(s)'})</span>` : ''}
          <button class="btn btn-o bsm" style="margin-left:auto" onclick="Gestao27.copiarPendencias()">📋 Copiar resumo para a reunião</button></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">${card(`${totF}/${tot}`, 'avaliações feitas', '#047857')}${card(tot - totF, 'pendentes', tot - totF ? '#b91c1c' : '#047857')}
          ${card(`${totM}/${tot}`, 'pessoas com meta', '#2a4070')}${card(semEq.length, 'líder(es) sem equipe cadastrada', semEq.length ? '#b45309' : '#047857')}</div>
        <div class="card"><div class="cb" style="padding:0;overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead><tr style="background:var(--bg);text-align:left">${['Líder', 'Equipe', 'Com meta', 'Feitas', 'Pendentes (quem falta)'].map(h => `<th style="padding:10px;font-size:11px;color:#94a3b8;text-transform:uppercase">${h}</th>`).join('')}</tr></thead>
          <tbody>${linhas.map(l => {
            const ok = l.eq.length && !l.pend.length;
            const fmt = Object.entries(l.porFmt).map(([k, n]) => `${FMT[k]?.ic || ''}${n}`).join(' ');
            return `<tr style="border-top:1px solid var(--borda);background:${!l.eq.length ? '#fffbeb' : ok ? '#f0fdf4' : '#fff'}">
              <td style="padding:10px;font-weight:700;white-space:nowrap">${esc(l.nome)}</td>
              <td style="padding:10px">${l.eq.length || '<span style="color:#b45309;font-weight:600">não cadastrada</span>'}</td>
              <td style="padding:10px;color:${l.metas < l.eq.length ? '#b45309' : '#047857'}">${l.eq.length ? `${l.metas}/${l.eq.length}` : '—'}</td>
              <td style="padding:10px;white-space:nowrap">${l.eq.length ? `<b>${l.feitas.length}</b>/${l.eq.length} <span style="color:#94a3b8;font-size:12px">${fmt}</span>` : '—'}</td>
              <td style="padding:10px;color:#475569">${!l.eq.length ? 'montar a equipe no portal (até janeiro)' : ok ? '✅ em dia' : l.pend.map(v => esc(v.colaborador?.nome || '') + (av[v.colaborador_id]?.status === 'rascunho' ? ' <span style="color:#b45309">(rascunho)</span>' : '')).join(', ')}</td></tr>`;
          }).join('')}</tbody></table></div></div>
        ${outrosSemEq.length ? `<div style="font-size:12px;color:#94a3b8;margin-top:10px">Também com acesso de líder e sem equipe no portal: ${outrosSemEq.map(esc).join(', ')}.</div>` : ''}
        <div style="font-size:12px;color:#94a3b8;margin-top:6px">Formatos: ⚡ curta · 💬 conversa registrada · 📋 completa. Lembretes por e-mail aos líderes: 15 dias antes do fim do trimestre e na véspera${lembr.length ? ` — último: ${new Date(lembr[0].enviado_em).toLocaleDateString('pt-BR')} (${lembr[0].enviados} e-mail(s))` : ''}.</div>`;
    } catch (e) { console.error('[pendencias]', e); el.innerHTML = `<div class="empty"><div class="ei">⚠️</div><p>Erro: ${esc(e.message)}</p></div>`; }
  }
  async function copiarPendencias() {
    try { await navigator.clipboard.writeText(S.penTexto || ''); toast('Resumo copiado — cole no WhatsApp ou na pauta.', 'ok'); }
    catch (_) { prompt('Copie o resumo:', S.penTexto || ''); }
  }

  // ── troca as funções do 11-gestao.js (os onclick do HTML chamam pelo nome) ──
  window.carregarAvaliacoes = carregarAvaliacoes;
  window.abrirAvaliacao = abrirAvaliacao;
  window.salvarAvaliacao = salvarAvaliacao;
  window.gerarTermoAvaliacao = gerarTermoAvaliacao;
  window.gerarTermoAvaliacaoFinalizada = gerarTermoAvaliacaoFinalizada;
  window.Gestao27 = { formato, marcaAting, anexo: abrirAnexo, metas, metasFechar, metaSalvar, metaUsar, metaExcluir,
    metaEditar: id => { M.edit = id; metasRender(); }, metaCancelar: () => { M.edit = null; metasRender(); },
    equipe, equipeBusca: v => { S.eqBusca = v; equipeRender(); }, equipeMarca: (id, on) => { on ? S.eqMarc.add(String(id)) : S.eqMarc.delete(String(id)); equipeRender(); }, equipeSalvar,
    pendencias, copiarPendencias };
})();
