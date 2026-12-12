/* =====================================================================
   GESTÃO › 🎯 METAS 2027 (12/12/2026 — metas decididas na reunião de líderes de 11/12)
   Dados: função metas-2027 do site do jurídico (só a parte de cada um: diretoria vê tudo; líder, a dele).
   Banco: sql/2026-12-12-metas-2027.sql (metas_2027, marcos_2027, metas_2027_lideres), carregado do JSON do planejamento todo dia 2
   (~/Downloads/planejamento-2027/acompanhamento-metas/carregar-portal.mjs). Vendas do mês ao vivo do NSP Intelligence.
   Farol: verde na meta · amarelo até 15% fora · vermelho mais de 15% fora (sentido min = menor é melhor).
   ===================================================================== */
(function () {
  'use strict';
  const FN = 'https://falcaovaz.netlify.app/.netlify/functions/';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const GRUPOS = [
    { k: 'felippe',    nome: 'Equipe Felippe',       equipes: ['Equipe Felippe'],            meta: 'vgv-felippe' },
    { k: 'christiane', nome: 'Equipe Christiane',    equipes: ['Equipe Christiane'],         meta: 'vgv-christiane' },
    { k: 'emilia',     nome: 'Equipe Emília',        equipes: ['Equipe Emília Vitória'],     meta: 'vgv-emilia' },
    { k: 'renata',     nome: 'Moema (Águia + Fênix)', equipes: ['Equipe Águia', 'Equipe Fenix'], meta: 'vgv-moema' },
  ];
  const COR = { verde: ['#047857', '#ecfdf5', '🟢'], amarelo: ['#b45309', '#fffbeb', '🟡'], vermelho: ['#b91c1c', '#fef2f2', '🔴'] };
  const S = { dados: null };
  const num = v => v == null || v === '' || isNaN(Number(v)) ? null : Number(v);
  const fmt = (v, u) => {
    if (v == null) return '—';
    const n = Number(v);
    if (u === 'R$ mi') return 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' mi';
    if (u === 'R$ mil') return 'R$ ' + n.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
    if (u === 'R$') return 'R$ ' + n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
    if (u === '%') return n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
    return n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + (u ? ' ' + u : '');
  };
  const mi = v => 'R$ ' + (Number(v || 0) / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' mi';
  function farol(r, meta, sentido) {
    r = num(r); meta = num(meta);
    if (r == null || meta == null || meta === 0) return null;
    if (sentido === 'min') return r <= meta ? 'verde' : r <= meta * 1.15 ? 'amarelo' : 'vermelho';
    return r >= meta ? 'verde' : r >= meta * 0.85 ? 'amarelo' : 'vermelho';
  }
  const bola = (f, txt) => f ? `<span style="display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:600;color:${COR[f][0]};background:${COR[f][1]}">${COR[f][2]} ${txt || ''}</span>` : (txt ? esc(txt) : '');
  // no ano: soma para o que é do mês (R$, contratos novos, renovações, rescisões, vídeos); média para estoque, %, dias, por semana
  const soma = m => /^R\$/.test(m.unidade || '') || /no mês|novos|vídeos|publicados/i.test(m.indicador || '');

  // ── data ─────────────────────────────────────────────────────────────
  const hoje = () => new Date();
  const mesKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  function diasUteisRestantes() {
    const d = hoje(), fim = new Date(d.getFullYear(), d.getMonth() + 1, 0); let n = 0;
    for (let x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x <= fim; x.setDate(x.getDate() + 1)) if (x.getDay() % 6 !== 0) n++;
    return n;
  }

  async function abrir() {
    const el = document.getElementById('metas27-root'); if (!el) return;
    el.innerHTML = 'Carregando…';
    try {
      const r = await fetch(FN + 'metas-2027', { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.erro || ('HTTP ' + r.status));
      S.dados = j; render();
    } catch (e) { el.innerHTML = `<div class="empty"><div class="ei">⚠️</div><p>Não consegui carregar as metas: ${esc(e.message)}</p></div>`; }
  }

  function render() {
    const el = document.getElementById('metas27-root'), d = S.dados;
    if (!d.diretoria && !d.metas.length && !d.marcos.length && !d.vendas) {
      el.innerHTML = `<div class="empty"><div class="ei">🎯</div><p>Ainda não há metas 2027 ligadas a você.</p><p style="font-size:12px;color:#94a3b8;margin-top:6px">As metas por área foram decididas em 11/12/2026; se a sua não aparece, fale com o Rodrigo.</p></div>`;
      return;
    }
    const metasById = {}; d.metas.forEach(m => metasById[m.id] = m);
    const antes2027 = hoje().getFullYear() < 2027;
    const ultimoMes = (() => { for (let i = 11; i >= 0; i--) if (d.metas.some(m => num((m.realizado || {})[MESES[i]]) != null)) return i; return -1; })();
    let html = '';
    if (antes2027) html += `<div style="padding:12px 14px;background:#eff6ff;border:1px solid #bfdbfe;border-left:4px solid #3b82f6;border-radius:8px;margin-bottom:14px;font-size:13px;color:#1e3a8a">
      📌 As metas valem a partir de <b>janeiro de 2027</b>.${d.vendas ? ' Até lá, os números de vendas abaixo são de 2026, <b>só como referência</b>.' : ''} O primeiro fechamento mensal ${d.vendas ? 'das demais metas ' : ''}é em <b>02/02/2027</b>.</div>`;

    // placar da diretoria
    if (d.diretoria) {
      const medidas = ultimoMes < 0 ? [] : d.metas.filter(m => num(m.meta) != null && num((m.realizado || {})[MESES[ultimoMes]]) != null);
      const f = medidas.map(m => farol(m.realizado[MESES[ultimoMes]], m.meta, m.sentido));
      const card = (n, lb, cor) => `<div style="flex:1;min-width:150px;padding:12px 14px;border:1px solid var(--borda);border-radius:12px;background:#fff"><div style="font-size:24px;font-weight:800;color:${cor}">${n}</div><div style="font-size:12px;color:#64748b">${lb}</div></div>`;
      const atras = d.marcos.filter(k => atrasado(k)).length;
      html += `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">
        ${ultimoMes < 0 ? card('—', 'metas medidas (1º fechamento em 02/02/2027)', '#64748b')
          : card(`${f.filter(x => x === 'verde').length}/${medidas.length}`, `metas na meta em ${MESES[ultimoMes]}`, '#047857') + card(f.filter(x => x === 'vermelho').length, 'mais de 15% fora', '#b91c1c')}
        ${card(d.metas.length, 'metas acompanhadas', '#2a4070')}${card(atras, 'marco(s) atrasado(s)', atras ? '#b91c1c' : '#047857')}</div>`;
    }

    // vendas
    if (d.vendas) {
      if (d.vendas.erro) html += `<div style="padding:10px 12px;border:1px solid #fecaca;background:#fef2f2;border-radius:8px;font-size:13px;margin-bottom:14px">Vendas ao vivo indisponíveis agora (${esc(d.vendas.erro)}).</div>`;
      else {
        const grupos = d.diretoria ? GRUPOS : GRUPOS.filter(g => g.equipes.some(e => (d.equipes || []).includes(e)));
        if (d.diretoria) html += cardEmpresa(d.vendas, metasById['vgv-empresa']);
        html += grupos.map(g => cardVendas(g, d.vendas, metasById[g.meta])).join('');
      }
    }

    // demais metas (sem as de VGV, que já estão nos cartões)
    const outras = d.metas.filter(m => !/^vgv-/.test(m.id));
    if (outras.length) {
      const areas = [...new Set(outras.map(m => m.area))];
      html += `<div class="card" style="margin-bottom:16px"><div class="cb" style="padding:0;overflow:auto">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px"><thead><tr style="background:var(--bg);text-align:left">
          <th style="padding:8px 10px;font-size:11px;color:#94a3b8">META</th><th style="padding:8px;font-size:11px;color:#94a3b8">ALVO</th><th style="padding:8px;font-size:11px;color:#94a3b8">REF. 2026</th>
          ${MESES.map(m => `<th style="padding:8px 4px;font-size:11px;color:#94a3b8;text-align:center">${m}</th>`).join('')}<th style="padding:8px;font-size:11px;color:#94a3b8">NO ANO</th></tr></thead>
        <tbody>${areas.map(a => `<tr><td colspan="16" style="padding:8px 10px;background:#f8fafc;font-weight:700;color:#2a4070;border-top:1px solid var(--borda)">${esc(a)}</td></tr>` +
          outras.filter(m => m.area === a).map(linhaMeta).join('')).join('')}</tbody></table></div></div>`;
    }

    // marcos
    const mk = d.marcos.filter(k => k.status !== 'feito');
    if (mk.length) html += `<div class="card"><div class="cb"><div style="font-weight:700;margin-bottom:8px">📍 Marcos ${d.diretoria ? '' : 'com você'} — próximos e atrasados</div>
      ${mk.map(k => { const at = atrasado(k); return `<div style="display:flex;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--borda);font-size:13px">
        <span style="min-width:70px;font-weight:600;color:${at ? '#b91c1c' : '#334155'}">${esc(prazoTxt(k.prazo))}</span>
        <span style="flex:1">${esc(k.marco)}${d.diretoria && k.responsavel ? ` <span style="color:#94a3b8">· ${esc(k.responsavel)}</span>` : ''}</span>
        ${at ? bola('vermelho', 'atrasado') : `<span style="font-size:12px;color:#64748b">${esc(k.status || '')}</span>`}</div>`; }).join('')}</div></div>`;

    html += `<div style="font-size:12px;color:#94a3b8;margin-top:10px">Farol: 🟢 na meta · 🟡 até 15% fora · 🔴 mais de 15% fora (onde menor é melhor, o contrário). Metas e realizado fechado: atualizados todo dia 2. Vendas: ao vivo do NSP Intelligence${d.vendas && d.vendas.gerado_em ? ' (' + new Date(d.vendas.gerado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + ')' : ''}.</div>`;
    el.innerHTML = html;
  }

  function atrasado(k) { return k.status === 'atrasado' || (k.status !== 'feito' && k.prazo && k.prazo < mesKey(hoje())); }
  function prazoTxt(p) { const m = String(p || '').match(/^(\d{4})-(\d{2})/); return m ? `${MESES[+m[2] - 1]}/${m[1]}` : (p || '—'); }

  function linhaMeta(m) {
    const r = m.realizado || {}, vals = MESES.map(k => num(r[k])), medidos = vals.filter(v => v != null);
    let ano = null, metaAno = null;
    if (medidos.length) {
      if (soma(m)) { ano = medidos.reduce((a, b) => a + b, 0); metaAno = num(m.meta) != null ? num(m.meta) * medidos.length : null; }
      else { ano = medidos.reduce((a, b) => a + b, 0) / medidos.length; metaAno = num(m.meta); }
    }
    return `<tr style="border-top:1px solid var(--borda)">
      <td style="padding:7px 10px">${esc(m.indicador)}${m.obs ? `<div style="font-size:11px;color:#94a3b8">${esc(m.obs)}</div>` : ''}</td>
      <td style="padding:7px 8px;white-space:nowrap">${num(m.meta) == null ? '<span style="color:#b45309">a definir</span>' : (m.sentido === 'min' ? '≤ ' : '') + fmt(m.meta, m.unidade)}</td>
      <td style="padding:7px 8px;white-space:nowrap;color:#64748b">${fmt(m.base_2026, m.unidade)}</td>
      ${vals.map(v => { const f = farol(v, m.meta, m.sentido); return `<td style="padding:7px 4px;text-align:center;white-space:nowrap;${f ? `color:${COR[f][0]};background:${COR[f][1]};font-weight:600` : 'color:#cbd5e1'}">${v == null ? '·' : fmt(v, m.unidade === 'R$ mi' || m.unidade === 'R$ mil' || m.unidade === '%' ? m.unidade : '').replace(/ (por semana|contratos|renovações|rescisões|dias|horas|corretores|vídeos)$/, '')}</td>`; }).join('')}
      <td style="padding:7px 8px;white-space:nowrap">${ano == null ? '—' : bola(farol(ano, metaAno, m.sentido), fmt(ano, m.unidade))}</td></tr>`;
  }

  function somaMeses(meses, equipes, filtro) { return meses.filter(x => equipes.includes(x.equipe) && filtro(x.mes)).reduce((s, x) => s + Number(x.vgv || 0), 0); }
  function barra(v, alvo, cor) { const p = alvo ? Math.min(100, Math.round(100 * v / alvo)) : 0; return `<div style="height:10px;border-radius:99px;background:#e2e8f0;overflow:hidden;margin:6px 0"><div style="height:100%;width:${p}%;background:${cor}"></div></div>`; }

  function cardVendas(g, V, metaRow) {
    const metaMes = (num(metaRow && metaRow.meta) || 3.8) * 1e6, metaTri = metaMes * 3, metaAno = metaMes * 12;
    const mesAt = V.mes_atual, ano = mesAt.slice(0, 4), q = Math.floor((+mesAt.slice(5) - 1) / 3);
    const mesesTri = [0, 1, 2].map(i => `${ano}-${String(q * 3 + i + 1).padStart(2, '0')}`);
    const vMes = somaMeses(V.meses, g.equipes, m => m === mesAt);
    const vTri = somaMeses(V.meses, g.equipes, m => mesesTri.includes(m));
    const vAno = somaMeses(V.meses, g.equipes, m => m.startsWith(ano));
    const pq = q === 0 ? { a: String(+ano - 1), q: 3 } : { a: ano, q: q - 1 };
    const triAnt = [0, 1, 2].map(i => `${pq.a}-${String(pq.q * 3 + i + 1).padStart(2, '0')}`);
    const vTriAnt = somaMeses(V.meses, g.equipes, m => triAnt.includes(m));
    const falta = Math.max(0, metaMes - vMes), du = diasUteisRestantes();
    const fMes = farol(vMes, metaMes, 'max'), fTri = farol(vTri, metaTri, 'max');
    const cor = f => f ? COR[f][0] : '#2a4070';
    const bonus = vTri >= metaTri ? `✅ Trimestre batido: bônus de <b>${+pq.a >= 2027 && vTriAnt >= metaTri ? '2%' : '1%'}</b>.`
      : `Faltam <b>${mi(metaTri - vTri)}</b> no trimestre para o bônus (1% no 1º trimestre batido, 2% em dois seguidos; zera se não bater).${+pq.a >= 2027 && vTriAnt >= metaTri ? ' O trimestre anterior foi batido: batendo este, vai a 2%.' : ''}`;
    const vendas = V.vendas.filter(x => g.equipes.includes(x.equipe) && String(x.data).startsWith(mesAt));
    return `<div class="card" style="margin-bottom:14px"><div class="cb">
      <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px"><div style="font-weight:800;font-size:16px;color:#1e293b">💰 ${esc(g.nome)}</div>
        <div style="font-size:12px;color:#64748b">VGV de venda (data do negócio)</div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px;margin-top:10px">
        <div><div style="font-size:12px;color:#64748b">Mês (${prazoTxt(mesAt)}) até hoje</div><div style="font-size:22px;font-weight:800;color:${cor(fMes)}">${mi(vMes)}</div>
          ${barra(vMes, metaMes, cor(fMes))}<div style="font-size:12px;color:#475569">meta ${mi(metaMes)} · ${falta ? `faltam <b>${mi(falta)}</b> — <b>${mi(du ? falta / du : falta)}</b> por dia útil (${du} restantes)` : '✅ meta do mês batida'}</div></div>
        <div><div style="font-size:12px;color:#64748b">Trimestre (${q + 1}º tri)</div><div style="font-size:22px;font-weight:800;color:${cor(fTri)}">${mi(vTri)}</div>
          ${barra(vTri, metaTri, cor(fTri))}<div style="font-size:12px;color:#475569">${bonus}</div></div>
        <div><div style="font-size:12px;color:#64748b">Ano (${ano})</div><div style="font-size:22px;font-weight:800;color:#2a4070">${mi(vAno)}</div>
          ${barra(vAno, metaAno, '#2a4070')}<div style="font-size:12px;color:#475569">meta ${mi(metaAno)} no ano</div></div>
      </div>
      <details style="margin-top:12px"><summary style="cursor:pointer;font-size:13px;font-weight:600">Vendas do mês (${vendas.length})</summary>
        ${vendas.length ? `<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px">${vendas.map(v => `<tr style="border-top:1px solid var(--borda)">
          <td style="padding:5px 6px;white-space:nowrap">${esc(String(v.data).slice(8, 10) + '/' + String(v.data).slice(5, 7))}</td>
          <td style="padding:5px 6px">${esc([v.categoria, v.edificio, v.bairro].filter(Boolean).join(' · ').toLowerCase())}${v.imoview_codigo ? ` <span style="color:#94a3b8">#${esc(v.imoview_codigo)}</span>` : ''}</td>
          <td style="padding:5px 6px;color:#64748b">${esc(v.corretor || '')}${g.equipes.length > 1 ? ' · ' + esc(String(v.equipe).replace('Equipe ', '')) : ''}</td>
          <td style="padding:5px 6px;text-align:right;white-space:nowrap;font-weight:600">${mi(v.valor)}</td></tr>`).join('')}</table>` : '<div style="font-size:13px;color:#94a3b8;padding:6px 0">Nenhuma venda lançada neste mês ainda.</div>'}
      </details></div></div>`;
  }

  function cardEmpresa(V, metaRow) {
    const todas = [...new Set(V.meses.map(x => x.equipe))];
    const metaMes = (num(metaRow && metaRow.meta) || 15.17) * 1e6, mesAt = V.mes_atual, ano = mesAt.slice(0, 4);
    const vMes = somaMeses(V.meses, todas, m => m === mesAt), vAno = somaMeses(V.meses, todas, m => m.startsWith(ano));
    const f = farol(vMes, metaMes, 'max');
    return `<div class="card" style="margin-bottom:14px;border:1.5px solid #c7d2fe"><div class="cb">
      <div style="font-weight:800;font-size:16px">🏢 Empresa — VGV de venda</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px;margin-top:10px">
        <div><div style="font-size:12px;color:#64748b">Mês (${prazoTxt(mesAt)}) até hoje</div><div style="font-size:22px;font-weight:800;color:${f ? COR[f][0] : '#2a4070'}">${mi(vMes)}</div>${barra(vMes, metaMes, f ? COR[f][0] : '#2a4070')}<div style="font-size:12px;color:#475569">meta ${mi(metaMes)} por mês</div></div>
        <div><div style="font-size:12px;color:#64748b">Ano (${ano})</div><div style="font-size:22px;font-weight:800;color:#2a4070">${mi(vAno)}</div>${barra(vAno, metaMes * 12, '#2a4070')}<div style="font-size:12px;color:#475569">meta ${mi(metaMes * 12)} no ano</div></div>
      </div></div></div>`;
  }

  window.Metas27 = { abrir };
})();
