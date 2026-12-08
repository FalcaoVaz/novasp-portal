// ═══════════════════════════════════════════════════════════════
// PAUTA AUTOMÁTICA + APRESENTAÇÃO das reuniões (01/12/2026)
// Para a próxima ocorrência de cada reunião (felippe, emilia, renata, christiane, quarta=adm, juridico, locacao):
//   • Retrato do mês até hoje (pauta_retratos) — números com meta e ritmo, sempre visível
//   • Sugestões (pauta_sugestoes) — fora da meta + notícia da quinzena; SÓ ADMIN aprova/recusa. Aprovada vira item da pauta
//     (calendar_pauta) e slide. Recusada não volta enquanto o número não piorar (regra na função falcaovaz pauta-gerar).
//   • ▶ Apresentar — slides em tela cheia: abertura, retrato, fora da meta, pauta, notícia, encaminhamentos
//   • Metas (tabela metas) — editáveis pelo admin
// Dados gerados pela função falcaovaz pauta-gerar (dias úteis 6h) e pelo botão "Atualizar números" (pauta-agora, só admin).
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const AGORA_FN = 'https://falcaovaz.netlify.app/.netlify/functions/pauta-agora';
  const EMAIL_FN = 'https://falcaovaz.netlify.app/.netlify/functions/pauta-email-teste';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const br = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
  const diaSemana = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return ''; return ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(+m[1], +m[2] - 1, +m[3]).getDay()]; };
  const ehAdmin = () => !!(typeof CUR !== 'undefined' && CUR && CUR.admin);
  const quem = () => (typeof CUR !== 'undefined' && CUR && CUR.nome) || '';
  const CORES = { verde: ['#047857', '#d1fae5'], amarelo: ['#b45309', '#fef3c7'], vermelho: ['#b91c1c', '#fee2e2'] };
  const GRAV = { 3: ['Alta', '#b91c1c', '#fee2e2'], 2: ['Média', '#b45309', '#fef3c7'], 1: ['Info', '#475569', '#f1f5f9'] };
  const pill = (t, c, f) => `<span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;color:${c};background:${f}">${esc(t)}</span>`;

  // próxima ocorrência da reunião (mesma regra de 08-pauta.js) → {dia: Date, semana: 'AAAA-MM-DD' (segunda)}
  function proxima(tipo) {
    const cfg = PAUTA_CFG[tipo]; if (!cfg) return null;
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    for (let i = 0; i < 15; i++) {
      const d = new Date(hoje); d.setDate(d.getDate() + i);
      if (d.getDay() !== cfg.dow) continue;
      if (cfg.quinzenal && _paridadeData(d) !== cfg.paridade) continue;
      const s = new Date(d); s.setDate(s.getDate() - ((s.getDay() || 7) - 1));
      const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      return { dia: iso(d), semana: iso(s) };
    }
    return null;
  }

  // última ocorrência até hoje (a reunião que já aconteceu — para a ata) — 08/12/2026
  function ultima(tipo) {
    const cfg = PAUTA_CFG[tipo]; if (!cfg) return null;
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    for (let i = 0; i < 22; i++) {
      const d = new Date(hoje); d.setDate(d.getDate() - i);
      if (d.getDay() !== cfg.dow) continue;
      if (cfg.quinzenal && _paridadeData(d) !== cfg.paridade) continue;
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return null;
  }
  // semana (segunda) da próxima ocorrência DEPOIS do dia dado — é para lá que vão os encaminhamentos da reunião
  function semanaSeguinte(cfg, diaIso) {
    const d0 = new Date(diaIso + 'T12:00:00');
    for (let i = 1; i < 22; i++) { const d = new Date(d0); d.setDate(d.getDate() + i); if (d.getDay() !== cfg.dow) continue; if (cfg.quinzenal && _paridadeData(d) !== cfg.paridade) continue;
      const s = new Date(d); s.setDate(s.getDate() - ((s.getDay() || 7) - 1)); return { dia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, semana: `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}` }; }
    return { dia: diaIso, semana: S ? S.semana : diaIso };
  }
  const ehEnc = x => /^➡️/.test(String(x.item || ''));
  const encDe = diaIso => !S || !diaIso ? [] : (S.todos || []).filter(x => ehEnc(x) && x.data_reuniao === semanaSeguinte(S.cfg, diaIso).semana);
  const semanaDe = diaIso => { const d = new Date(diaIso + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() || 7) - 1)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  let S = null;   // { tipo, cfg, dia, semana, retrato, sugs, itens, todos, ataDia, envioAta }
  async function abrir(tipo) {
    if (!PAUTA_CFG[tipo]) return;
    const p = proxima(tipo);
    S = { tipo, cfg: PAUTA_CFG[tipo], dia: p.dia, semana: p.semana, retrato: null, sugs: [], itens: [], aba: 'preparar' };
    goTo('pauta-apresentacao');
  }
  async function carregar() {
    const el = document.getElementById('pa-root'); if (!el || !S) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try {
      const aba = S.cfg.aba;
      S.ataDia = ultima(S.tipo) || S.dia;
      const [ret, sugs, itens, tars, env, envAta] = await Promise.all([
        db.get('pauta_retratos', `?select=*&reuniao=eq.${aba}&data_reuniao=eq.${S.semana}`),
        db.get('pauta_sugestoes', `?select=*&reuniao=eq.${aba}&data_reuniao=eq.${S.semana}&order=gravidade.desc,ordem.asc,id.asc`),
        db.get('calendar_pauta', `?select=id,item,responsavel,status,data_reuniao,comentario&reuniao=eq.${aba}&order=data_reuniao.asc,id.asc`),
        gasGetCached(GAS_CALENDAR, { action: 'read', sheet: 'TAREFAS' }).then(gasParseRows).catch(() => []),
        db.get('pauta_envios', `?select=enviado_em,enviado_por&reuniao=eq.${aba}&data_reuniao=eq.${S.semana}&momento=eq.antes&resultado=like.ok*&order=enviado_em.desc&limit=1`).catch(() => []),
        db.get('pauta_envios', `?select=enviado_em,enviado_por&reuniao=eq.${aba}&data_reuniao=eq.${semanaDe(S.ataDia)}&momento=eq.depois&resultado=like.ok*&order=enviado_em.desc&limit=1`).catch(() => []),
      ]);
      S.envio = (env || [])[0] || null; S.envioAta = (envAta || [])[0] || null; S.todos = itens || [];
      S.retrato = (ret || [])[0] || null; S.sugs = sugs || [];
      // itens da pauta desta reunião: pendentes de qualquer semana até esta (os concluídos não entram na apresentação)
      const nat = (itens || []).filter(x => { const st = String(x.status || '').toLowerCase(); return st.includes('conclu') ? false : String(x.data_reuniao || '') <= S.semana; });
      // + tarefas do grupo em aberto (mesma regra da página da pauta — 02/12/2026: antes a apresentação dizia "Sem itens" com 9 tarefas na tela)
      const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
      const vistos = new Set(nat.map(x => nrm(x.item)));
      const tg = (typeof pautaTarefasDoGrupo === 'function' ? pautaTarefasDoGrupo(S.tipo, tars, S.semana) : [])
        .filter(t => !String(t.status || '').toLowerCase().includes('conclu'))
        .filter(t => { const k = nrm(t.titulo); if (!k || vistos.has(k)) return false; vistos.add(k); return true; })
        .map(t => ({ id: t.id, item: t.titulo, responsavel: t.responsavel || '', status: t.status || 'Não iniciado', prazo: t.prazo || '', tarefa: true }));
      S.itens = nat.concat(tg);
      render();
    } catch (e) { el.innerHTML = `<div class="card"><div class="cb" style="color:#b91c1c">Erro: ${esc(/pauta_|metas|relation|schema cache/i.test(e.message) ? 'falta rodar o SQL sql/2026-12-01-pauta-automatica.sql' : e.message)}</div></div>`; }
  }

  // ── tela Preparar ──
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const nomeMes = k => k ? MESES[+String(k).slice(5, 7) - 1] + '/' + String(k).slice(2, 4) : '';
  // legenda das colunas: mês atual (até ontem) × mês anterior fechado — 03/12/2026
  const legendaMeses = R => R && R.mes_ant ? `${nomeMes(R.mes)}${R.ate ? ' até ' + br(R.ate).slice(0, 5) : ''} × ${nomeMes(R.mes_ant)}` : '';
  function cardKpi(it, R) {
    const c = CORES[it.cor];
    return `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;background:#fff;${c ? `border-left:4px solid ${c[0]}` : ''}">
      <div style="font-size:12px;color:#64748b">${esc(it.rotulo)}</div>
      <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><div style="font-size:20px;font-weight:700;color:${c ? c[0] : '#0f172a'}">${esc(it.valor)}${it.ant != null && R ? ` <span style="font-size:11px;font-weight:400;color:#94a3b8">${esc(nomeMes(R.mes))}</span>` : ''}</div>
      ${it.ant != null && R ? `<div style="font-size:15px;font-weight:600;color:#475569">${esc(it.ant)} <span style="font-size:11px;font-weight:400;color:#94a3b8">${esc(nomeMes(R.mes_ant))}</span></div>` : ''}</div>
      ${it.var ? `<div style="font-size:12px;font-weight:700;color:${(CORES[it.var.cor] || ['#475569'])[0]}">${esc(it.var.txt)}</div>` : ''}
      ${it.meta ? `<div style="font-size:11px;color:#64748b">${esc(it.meta)}</div>` : ''}${it.ritmo ? `<div style="font-size:11px;color:#475569">${esc(it.ritmo)}</div>` : ''}${it.nota ? `<div style="font-size:11px;color:#64748b">${esc(it.nota)}</div>` : ''}</div>`;
  }
  // 04/12/2026: blocos da produção da equipe — 'atencao' (pontos de atenção e destaques), 'funil' (barras) e 'tabela' (por corretor, comparação)
  const NIVEL = { vermelho: ['#b91c1c', '#fee2e2', '●'], amarelo: ['#b45309', '#fef3c7', '●'], verde: ['#047857', '#d1fae5', '★'], info: ['#475569', '#f1f5f9', 'ℹ'] };
  function celHtml(x) {
    x = x || {}; const c = CORES[x.cor];
    return `<td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;${c ? `background:${c[1]}` : ''}"><div style="font-weight:600;${c ? `color:${c[0]}` : ''}">${esc(x.v == null ? '—' : x.v)}</div>${x.ant != null ? `<div style="font-size:11px;color:#94a3b8">${esc(x.ant)}</div>` : ''}${x.nota ? `<div style="font-size:10px;color:${c ? c[0] : '#64748b'}">${esc(x.nota)}</div>` : ''}</td>`;
  }
  function blocoHtml(b, R) {
    const tit = `<div style="font-weight:700;margin:14px 0 6px">${esc(b.titulo)}</div>`;
    if (b.tipo === 'atencao') return tit + `<div style="border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:6px 14px">${b.itens.map(i => { const n = NIVEL[i.nivel] || NIVEL.info;
      return `<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;align-items:flex-start"><span style="color:${n[0]};font-size:14px;line-height:20px">${n[2]}</span><span style="font-size:14px;line-height:20px;color:${i.nivel === 'info' ? '#64748b' : '#0f172a'}">${esc(i.texto)}</span></div>`; }).join('')}</div>`;
    if (b.tipo === 'funil') { const a0 = Math.max(1, b.etapas[0].a), p0 = Math.max(1, b.etapas[0].p);   // cada mês proporcional aos próprios leads
      return tit + `<div style="border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:12px 14px">${b.nota ? `<div style="font-size:12px;color:#64748b;margin-bottom:8px">${esc(b.nota)}</div>` : ''}
        ${b.etapas.map((e, i) => { const pa = i && b.etapas[i - 1].a ? Math.round(e.a * 100 / b.etapas[i - 1].a) : null, pp = i && b.etapas[i - 1].p ? Math.round(e.p * 100 / b.etapas[i - 1].p) : null;
          return `<div style="display:grid;grid-template-columns:110px 1fr 1fr;gap:10px;align-items:center;margin:5px 0"><div style="font-size:13px;color:#334155">${esc(e.rotulo)}${pa != null ? `<div style="font-size:11px;color:#64748b">${pa}% · ${esc(nomeMes(R.mes_ant))} ${pp == null ? '—' : pp + '%'}</div>` : ''}</div>
            <div><div style="height:16px;border-radius:4px;background:#0f766e;width:${Math.max(2, e.a * 100 / a0)}%"></div><div style="font-size:12px;font-weight:600">${e.a} <span style="font-weight:400;color:#94a3b8">${esc(nomeMes(R.mes))}</span></div></div>
            <div><div style="height:16px;border-radius:4px;background:#cbd5e1;width:${Math.max(2, e.p * 100 / p0)}%"></div><div style="font-size:12px;color:#475569">${e.p} <span style="color:#94a3b8">${esc(nomeMes(R.mes_ant))}</span></div></div></div>`; }).join('')}</div>`; }
    if (b.tipo === 'tabela') return tit + `${b.nota ? `<div style="font-size:12px;color:#64748b;margin:-2px 0 6px">${esc(b.nota)}</div>` : ''}<div style="overflow:auto;border:1px solid #e2e8f0;border-radius:12px;background:#fff">
      <table style="border-collapse:collapse;width:${b.colunas.length > 4 ? '100%' : 'auto'};min-width:min(100%,560px);font-size:13px"><thead><tr><th style="text-align:left;padding:7px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;font-weight:600"></th>${b.colunas.map(c => `<th style="text-align:right;padding:7px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;font-weight:600;white-space:nowrap">${esc(c.rotulo)}</th>`).join('')}</tr></thead>
      <tbody>${b.linhas.map(l => `<tr style="${l.destaque ? 'background:#f0fdfa' : ''}"><td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;min-width:150px;${l.destaque ? 'font-weight:700' : ''}">${esc(l.nome)}</td>${b.colunas.map(c => celHtml(l.cel[c.k])).join('')}</tr>`).join('')}</tbody></table></div>`;
    return tit + `${b.nota ? `<div style="font-size:12px;color:#64748b;margin:-2px 0 6px">${esc(b.nota)}</div>` : ''}<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px">${(b.itens || []).map(it => cardKpi(it, b.periodo ? null : R)).join('')}</div>`;
  }
  function render() {
    const el = document.getElementById('pa-root'); if (!el || !S) return;
    const adm = ehAdmin(), R = S.retrato && S.retrato.dados;
    const pend = S.sugs.filter(s => s.status === 'pendente'), apr = S.sugs.filter(s => s.status === 'aprovada'), rec = S.sugs.filter(s => s.status === 'recusada');
    const part = (PAUTA_PARTICIPANTES[S.tipo] || []).join(', ');
    const sug = (s, botoes) => { const g = GRAV[s.gravidade] || GRAV[2];
      return `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin-bottom:8px;background:#fff;display:flex;gap:10px;justify-content:space-between;align-items:flex-start">
        <div style="flex:1;min-width:0">${s.tipo === 'noticia' ? pill('Notícia da quinzena', '#1d4ed8', '#dbeafe') : pill(g[0], g[1], g[2])} <b>${esc(s.titulo)}</b>
          ${s.detalhe ? `<div style="font-size:13px;color:#475569;margin-top:4px">${esc(s.detalhe)}</div>` : ''}
          ${s.link ? `<div style="font-size:12px;margin-top:4px"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.fonte || 'fonte')} ↗</a></div>` : ''}</div>
        <div style="display:flex;gap:6px;flex-shrink:0">${botoes}</div></div>`; };
    el.innerHTML = `<div class="ph"><div><h1 class="pt">${esc(R ? R.titulo : (S.cfg.lb || S.tipo))}</h1>
        <div class="pst">${diaSemana(S.dia)}, ${br(S.dia)}${S.cfg.hora ? ' · ' + S.cfg.hora : ''} · ${esc(part)}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-o" onclick="goTo('pauta-${S.tipo}')">← Pauta</button>
        ${adm ? `<button class="btn btn-o" onclick="PautaAuto.atualizar(this)">⟳ Atualizar números</button><button class="btn btn-o" onclick="PautaAuto.testarEmail(this)" title="Manda o e-mail desta reunião só para você, para conferir antes de aprovar">✉ Testar e-mail</button><button class="btn btn-o" onclick="PautaAuto.metas()">Metas</button>` : ''}
        <button class="btn btn-o" onclick="PautaAuto.apresentar()">▶ Apresentar</button>
        ${adm ? (S.envio ? `<span style="align-self:center;font-size:12px;color:#047857">✓ Aprovada e enviada aos participantes em ${new Date(S.envio.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span><button class="btn btn-o" onclick="PautaAuto.aprovarEnviar(this,true)">Reenviar</button>`
          : `<button class="btn btn-p" onclick="PautaAuto.aprovarEnviar(this)" title="Manda a pauta, os números e a notícia aprovada por e-mail a todos os participantes da reunião">✓ Aprovar e enviar aos participantes</button>`) : ''}</div></div>
      <div style="font-size:12px;color:#64748b;margin:-6px 0 12px">${S.retrato ? `Números de ${new Date(S.retrato.gerado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ${R.fracao_mes}% do mês (dias úteis)${R.mes_ant ? ' · ' + legendaMeses(R) : ''}` : 'Ainda sem números para esta reunião — a rotina roda nos dias úteis às 6h' + (adm ? ' (ou clique em ⟳ Atualizar números)' : '') + '.'}</div>
      ${R ? R.blocos.map(b => blocoHtml(b, R)).join('') : ''}
      ${adm ? `<div style="font-weight:700;margin:18px 0 6px">Sugestões para a pauta <span style="font-weight:400;color:#64748b">(${pend.length} para decidir)</span></div>
        ${pend.length ? pend.map(s => sug(s, `<button class="btn btn-p bsm" onclick="PautaAuto.decidir(${s.id},'aprovada')">✓ Aprovar</button><button class="btn btn-o bsm" onclick="PautaAuto.decidir(${s.id},'recusada')">✕</button>`)).join('') : '<div style="font-size:13px;color:#64748b">Nenhuma sugestão nova.</div>'}` : ''}
      <div style="font-weight:700;margin:18px 0 6px">Na apresentação <span style="font-weight:400;color:#64748b">(${apr.length} aprovada(s))</span></div>
      ${apr.length ? apr.map(s => sug(s, adm ? `<button class="btn btn-o bsm" onclick="PautaAuto.decidir(${s.id},'pendente')" title="Volta para decidir e tira o item da pauta">Desfazer</button>` : '')).join('') : '<div style="font-size:13px;color:#64748b">Nada aprovado ainda.</div>'}
      ${adm && rec.length ? `<details style="margin-top:12px"><summary style="cursor:pointer;font-size:13px;color:#64748b">${rec.length} recusada(s)</summary>${rec.map(s => sug(s, `<button class="btn btn-o bsm" onclick="PautaAuto.decidir(${s.id},'pendente')">Desfazer</button>`)).join('')}</details>` : ''}
      <div style="font-weight:700;margin:18px 0 6px">Itens da pauta <span style="font-weight:400;color:#64748b">(${S.itens.length} em aberto)</span></div>
      ${S.itens.length ? `<div class="tw tbl"><table><thead><tr><th>Item</th><th>Responsável</th><th>Status</th></tr></thead><tbody>${S.itens.map(i => `<tr><td>${i.tarefa ? '<span style="font-size:11px;color:#64748b">📋 tarefa</span> ' : ''}${esc(i.item)}</td><td>${esc(i.responsavel)}</td><td>${esc(i.status)}</td></tr>`).join('')}</tbody></table></div>` : '<div style="font-size:13px;color:#64748b">Sem itens em aberto.</div>'}
      ${ataHtml(adm)}`;
  }
  // 08/12/2026 (Rodrigo): encaminhamentos da reunião que já aconteceu + ata por e-mail aos participantes
  function ataHtml(adm) {
    const enc = encDe(S.ataDia), prox = semanaSeguinte(S.cfg, S.ataDia), hoje = S.ataDia === S.dia;
    const parts = PAUTA_PARTICIPANTES[S.tipo] || [];
    return `<div style="font-weight:700;margin:22px 0 6px">Encaminhamentos e ata — reunião de ${diaSemana(S.ataDia)}, ${br(S.ataDia)}${hoje ? ' (hoje)' : ''}</div>
      <div style="border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:10px 14px">
        ${enc.length ? `<ol style="margin:4px 0 10px;padding-left:20px;font-size:14px;line-height:1.6">${enc.map(x => `<li>${esc(String(x.item).replace(/^➡️\s*/, ''))}${x.responsavel ? ` <span style="color:#64748b">— ${esc(x.responsavel)}</span>` : ''} <button class="btn btn-o bsm" style="padding:0 6px" title="Tirar este encaminhamento" onclick="PautaAuto.tirarEnc(${x.id})">✕</button></li>`).join('')}</ol>` : '<div style="font-size:13px;color:#64748b;margin:4px 0 10px">Nenhum encaminhamento registrado ainda.</div>'}
        <div style="display:flex;gap:6px;flex-wrap:wrap"><input class="fc" id="pa-enc2-txt" style="flex:1;min-width:220px" placeholder="Novo encaminhamento" onkeydown="if(event.key==='Enter')PautaAuto.encaminhar('pagina')">
          <select class="fc" id="pa-enc2-resp" style="max-width:200px"><option value="">Responsável</option>${parts.map(n => `<option>${esc(n)}</option>`).join('')}</select>
          <button class="btn btn-o" onclick="PautaAuto.encaminhar('pagina')">Adicionar</button></div>
        <div style="font-size:12px;color:#64748b;margin-top:6px">Os encaminhamentos entram na pauta da próxima reunião (${br(prox.dia)}).</div>
        ${adm ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9">
          <button class="btn btn-o" onclick="PautaAuto.ata(this,'teste')" title="Manda a ata só para você, para conferir">✉ Testar ata</button>
          <button class="btn btn-p" onclick="PautaAuto.ata(this,'ata')" title="Decisões, pauta, encaminhamentos com responsável e os números, para todos os participantes">📝 Enviar ata aos participantes</button>
          ${S.envioAta ? `<span style="font-size:12px;color:#047857">✓ Ata enviada em ${new Date(S.envioAta.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}</div>` : ''}
      </div>`;
  }

  async function decidir(id, status, naPauta) {
    if (!ehAdmin() || !S) return;
    const s = S.sugs.find(x => x.id === id); if (!s) return;
    try {
      const patch = { status, decidido_por: status === 'pendente' ? '' : quem(), decidido_em: status === 'pendente' ? null : new Date().toISOString(), atualizado_em: new Date().toISOString() };
      if (status === 'aprovada' && !s.pauta_id) {   // vira item da pauta (aparece na lista da reunião e é acompanhado como os outros)
        const idItem = Date.now();
        const r = await db._fetch(SBU + '/rest/v1/calendar_pauta', { method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ id: idItem, reuniao: S.cfg.aba, data_reuniao: S.semana, item: (s.tipo === 'noticia' ? '📰 ' : '📊 ') + s.titulo, responsavel: '', status: 'Pendente' }) });
        if (!r.ok) throw new Error('item da pauta não gravado (' + r.status + ')');
        patch.pauta_id = idItem;
      }
      if (status === 'pendente' && s.pauta_id) {
        await db._fetch(SBU + '/rest/v1/calendar_pauta?id=eq.' + s.pauta_id, { method: 'DELETE' });
        patch.pauta_id = null;
      }
      const r = await db._fetch(SBU + '/rest/v1/pauta_sugestoes?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      if (!r.ok) throw new Error('não gravou (' + r.status + ')');
      if (typeof _gasCache !== 'undefined' && _gasCache && _gasCache.clear) _gasCache.clear();
      if (naPauta) { toast(status === 'aprovada' ? 'Aprovada — entrou na pauta e na apresentação.' : status === 'recusada' ? 'Recusada.' : 'Desfeito.', 'ok'); if (typeof renderPauta === 'function') renderPauta(S.tipo); }
      else await carregar();
    } catch (e) { toast('Erro: ' + e.message, 'err'); }
  }
  // Sugestões na própria página da pauta (02/12/2026): o Rodrigo procurava ali e não achava — antes só apareciam em "📊 Números e apresentação".
  async function sugestoesNaPauta(tipo, wk) {
    const box = document.getElementById('pa-sug-' + tipo); if (!box || !ehAdmin() || !PAUTA_CFG[tipo]) return;
    const p = proxima(tipo); if (!p || p.semana !== wk) { box.innerHTML = ''; return; }
    let sugs = [];
    try { sugs = await db.get('pauta_sugestoes', `?select=*&reuniao=eq.${PAUTA_CFG[tipo].aba}&data_reuniao=eq.${p.semana}&order=gravidade.desc,ordem.asc,id.asc`) || []; } catch (e) { return; }
    S = { tipo, cfg: PAUTA_CFG[tipo], dia: p.dia, semana: p.semana, retrato: null, sugs, itens: [], aba: 'preparar' };
    const pend = sugs.filter(s => s.status === 'pendente'), apr = sugs.filter(s => s.status === 'aprovada');
    const cor = PAUTA_CFG[tipo].cor || '#0f766e';
    const linha = s => { const g = GRAV[s.gravidade] || GRAV[2];
      return `<div style="display:flex;gap:10px;justify-content:space-between;align-items:flex-start;padding:9px 0;border-top:1px solid #f1f5f9">
        <div style="flex:1;min-width:0;font-size:13px">${s.tipo === 'noticia' ? pill('Notícia da quinzena', '#1d4ed8', '#dbeafe') : pill(g[0], g[1], g[2])} <b>${esc(s.titulo)}</b>
          ${s.detalhe ? `<div style="font-size:12px;color:#475569;margin-top:3px">${esc(s.detalhe)}</div>` : ''}
          ${s.link ? `<div style="font-size:11px;margin-top:3px"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.fonte || 'fonte')} ↗</a></div>` : ''}</div>
        <div style="display:flex;gap:6px;flex-shrink:0"><button class="btn btn-p bsm" onclick="PautaAuto.decidir(${s.id},'aprovada',true)">✓ Aprovar</button><button class="btn btn-o bsm" onclick="PautaAuto.decidir(${s.id},'recusada',true)" title="Recusar">✕</button></div></div>`; };
    box.innerHTML = `<div style="background:#fff;border:1px solid var(--borda);border-left:3px solid ${cor};border-radius:10px;padding:12px 15px;margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
        <div style="font-size:12px;font-weight:700;color:${cor};letter-spacing:.5px;text-transform:uppercase">Sugestões para a pauta <span style="background:${cor};color:#fff;font-size:10px;padding:1px 7px;border-radius:99px;margin-left:6px">${pend.length}</span>
          <span style="font-weight:400;text-transform:none;letter-spacing:0;color:var(--muted)"> · números fora da meta e notícia da quinzena · ${apr.length} já aprovada(s)</span></div>
        <button class="btn btn-o bsm" onclick="PautaAuto.abrir('${tipo}')">📊 Números e apresentação</button></div>
      ${pend.length ? pend.map(linha).join('') : `<div style="font-size:12px;color:var(--muted);margin-top:6px">${sugs.length ? 'Tudo decidido.' : 'Ainda sem sugestões para esta reunião (a rotina roda nos dias úteis às 6h).'}</div>`}</div>`;
  }

  async function atualizar(btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Pedindo…'; }
    try {
      const r = await fetch(AGORA_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ reuniao: S ? S.tipo : '' }) });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || r.status);
      toast('Atualizando os números… a tela mostra assim que chegarem (1 a 3 minutos; com notícia nova, um pouco mais).', 'ok');
      // confere a cada 15 s se o retrato desta reunião foi refeito (até 5 min) e recarrega a tela
      const antes = S && S.retrato ? S.retrato.gerado_em : '', tipo = S && S.tipo, sem = S && S.semana;
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 15000));
        if (!S || S.tipo !== tipo || !document.getElementById('p-pauta-apresentacao')?.classList.contains('active')) break;
        const [x] = await db.get('pauta_retratos', `?select=gerado_em&reuniao=eq.${S.cfg.aba}&data_reuniao=eq.${sem}`).catch(() => []);
        if (x && x.gerado_em !== antes) { await carregar(); toast('Números atualizados.', 'ok'); break; }
      }
    } catch (e) { toast('Não consegui atualizar: ' + e.message, 'err'); }
    if (btn) { btn.disabled = false; btn.textContent = '⟳ Atualizar números'; }
  }

  // e-mail da reunião: aqui vai só para quem clicou; para os participantes sai no botão "Aprovar e enviar" (aprovarEnviar)
  async function testarEmail(btn) {
    if (!S) return; if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
    try {
      const r = await fetch(EMAIL_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ reuniao: S.tipo }) });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || r.status);
      toast(`E-mail de teste enviado para ${j.para}. Ao aprovar, vai para ${j.participantes} participante(s)` + (j.sem_email && j.sem_email.length ? ` (sem e-mail: ${j.sem_email.join(', ')})` : '') + '.', 'ok');
    } catch (e) { toast('Não enviou: ' + e.message, 'err'); }
    if (btn) { btn.disabled = false; btn.textContent = '✉ Testar e-mail'; }
  }
  // 03/12/2026 (Rodrigo): aprovar a apresentação final (normalmente antes da reunião) = e-mail a todos os participantes
  async function aprovarEnviar(btn, reenviar) {
    if (!S || !ehAdmin()) return;
    if (reenviar && !confirm('Mandar o e-mail de novo a todos os participantes?')) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
    try {
      const r = await fetch(EMAIL_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ reuniao: S.tipo, modo: 'participantes', reenviar: !!reenviar }) });
      const j = await r.json().catch(() => ({}));
      if (j.ja_enviado) { toast('Já tinha sido enviada aos participantes.', 'ok'); await carregar(); return; }
      if (!r.ok || !j.ok) throw new Error(j.erro || j.pulado || r.status);
      toast(`Aprovada — e-mail enviado a ${j.enviados} participante(s)` + (j.sem_email && j.sem_email.length ? ` (sem e-mail no cadastro: ${j.sem_email.join(', ')})` : '') + '.', 'ok');
      await carregar();
    } catch (e) { toast('Não enviou: ' + e.message, 'err'); if (btn) { btn.disabled = false; btn.textContent = reenviar ? 'Reenviar' : '✓ Aprovar e enviar aos participantes'; } }
  }

  // ── metas ──
  async function metas() {
    const el = document.getElementById('pa-root'); if (!el) return;
    const L = await db.get('metas', '?select=*&order=setor,indicador');
    const SET = { vendas: 'Vendas', locacao: 'Locação', juridico: 'Jurídico', adm: 'Administração', geral: 'Geral' };
    el.innerHTML = `<div class="ph"><div><h1 class="pt">Metas das reuniões</h1><div class="pst">Usadas para o retrato do mês e as sugestões de pauta. Indicador sem meta compara com a média dos 3 meses anteriores.</div></div>
      <button class="btn btn-o" onclick="PautaAuto.voltar()">← Voltar</button></div>
      <div class="tw tbl"><table><thead><tr><th>Setor</th><th>Meta</th><th>Valor</th><th>Unidade</th><th></th></tr></thead><tbody>
      ${(L || []).map(m => `<tr><td>${esc(SET[m.setor] || m.setor)}</td><td>${esc(m.descricao)}<br><small style="color:#64748b">${m.sentido === 'min' ? 'no mínimo' : 'no máximo'} · ${esc(m.escopo)} · atualizado por ${esc(m.atualizado_por)}</small></td>
        <td><input class="fc" style="max-width:140px" type="number" step="any" value="${esc(m.valor)}" id="meta-${m.id}" ${ehAdmin() ? '' : 'disabled'}></td><td>${esc(m.unidade)}</td>
        <td>${ehAdmin() ? `<button class="btn btn-o bsm" onclick="PautaAuto.salvarMeta(${m.id})">Salvar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  async function salvarMeta(id) {
    const v = Number(document.getElementById('meta-' + id).value);
    if (!Number.isFinite(v)) { toast('Valor inválido', 'err'); return; }
    const r = await db._fetch(SBU + '/rest/v1/metas?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ valor: v, atualizado_por: quem(), atualizado_em: new Date().toISOString() }) });
    toast(r.ok ? 'Meta salva. Vale na próxima atualização dos números.' : 'Não salvou (' + r.status + ')', r.ok ? 'ok' : 'err');
  }

  // ── apresentação (slides em tela cheia) ──
  let _sl = [], _i = 0;
  function slides() {
    const R = S.retrato && S.retrato.dados, apr = S.sugs.filter(s => s.status === 'aprovada');
    const L = [];
    const part = (PAUTA_PARTICIPANTES[S.tipo] || []).join(' · ');
    L.push(`<div class="pa-capa"><div class="pa-marca">Nova São Paulo</div><h1>${esc(R ? R.titulo : (S.cfg.lb || ''))}</h1>
      <div class="pa-sub">${diaSemana(S.dia)}, ${br(S.dia)}</div><div class="pa-part">${esc(part)}</div></div>`);
    const kpiSl = it => { const c = CORES[it.cor]; return `<div class="pa-kpi" style="${c ? `border-color:${c[0]}` : ''}"><div class="pa-kl">${esc(it.rotulo)}</div>
        <div style="display:flex;align-items:baseline;gap:16px;flex-wrap:wrap"><div class="pa-kv" style="${c ? `color:${c[0] === '#047857' ? '#34d399' : c[0] === '#b45309' ? '#fbbf24' : '#f87171'}` : ''}">${esc(it.valor)}${it.ant != null ? ` <span class="pa-km">${esc(nomeMes(R.mes))}</span>` : ''}</div>
        ${it.ant != null ? `<div class="pa-ka">${esc(it.ant)} <span class="pa-km">${esc(nomeMes(R.mes_ant))}</span></div>` : ''}</div>${it.var ? `<div style="font-weight:700;font-size:15px;margin-top:2px;color:${{ verde: '#34d399', amarelo: '#fbbf24', vermelho: '#f87171' }[it.var.cor] || '#cbd5e1'}">${esc(it.var.txt)}</div>` : ''}${it.meta ? `<div class="pa-km">${esc(it.meta)}</div>` : ''}${it.ritmo ? `<div class="pa-km">${esc(it.ritmo)}</div>` : ''}${it.nota ? `<div class="pa-km">${esc(it.nota)}</div>` : ''}</div>`; };
    const COR_SL = { vermelho: '#f87171', amarelo: '#fbbf24', verde: '#34d399', info: '#94a3b8' };
    const sub = `<div class="pa-sub2">${R ? R.fracao_mes : ''}% do mês percorrido (dias úteis)${R && R.mes_ant ? ' · ' + esc(legendaMeses(R)) : ''}</div>`;
    if (R) R.blocos.forEach(b => {
      if (b.tipo === 'atencao') {
        const imp = b.itens.filter(i => i.nivel !== 'verde' && i.nivel !== 'info'), bom = b.itens.filter(i => i.nivel === 'verde');
        const tt = esc(b.titulo.replace(/ — (pontos de atenção|o que piorou e o que melhorou)$/, ''));
        for (let i = 0; i < Math.max(1, imp.length); i += 5) L.push(`<div class="pa-tag" style="background:#450a0a;color:#fca5a5">${esc(b.tag_ruim || 'Pontos de atenção')}</div><h2>${tt}</h2>
          <ul class="pa-at">${imp.slice(i, i + 5).map(x => `<li><span style="color:${COR_SL[x.nivel]}">●</span>${esc(x.texto)}</li>`).join('') || '<li><span style="color:#34d399">●</span>Nada fora do esperado.</li>'}</ul>`);
        if (bom.length) L.push(`<div class="pa-tag">${esc(b.tag_bom || 'Destaques')}</div><h2>${tt}</h2><ul class="pa-at">${bom.map(x => `<li><span style="color:#34d399">★</span>${esc(x.texto)}</li>`).join('')}</ul>`);
        return;
      }
      if (b.tipo === 'funil') { const a0 = Math.max(1, b.etapas[0].a), p0 = Math.max(1, b.etapas[0].p);   // cada mês proporcional aos próprios leads
        L.push(`<h2>${esc(b.titulo)}</h2>${sub}<div class="pa-funil">${b.etapas.map((e, i) => { const pa = i && b.etapas[i - 1].a ? Math.round(e.a * 100 / b.etapas[i - 1].a) + '%' : '', pp = i && b.etapas[i - 1].p ? Math.round(e.p * 100 / b.etapas[i - 1].p) + '%' : '';
          return `<div class="pa-fl"><div class="pa-fr">${esc(e.rotulo)}<span>${pa || '—'}${pp ? ' · ' + esc(nomeMes(R.mes_ant)) + ' ' + pp : ''}</span></div><div><div class="pa-fb" style="width:${Math.max(1, e.a * 100 / a0)}%"></div><b>${e.a}</b> <span class="pa-km">${esc(nomeMes(R.mes))}</span></div>
            <div><div class="pa-fb pa-fp" style="width:${Math.max(1, e.p * 100 / p0)}%"></div><b class="pa-ka">${e.p}</b> <span class="pa-km">${esc(nomeMes(R.mes_ant))}</span></div></div>`; }).join('')}</div>`);
        return;
      }
      if (b.tipo === 'tabela') {
        for (let i = 0; i < Math.max(1, b.linhas.length); i += 9) L.push(`<h2>${esc(b.titulo)}${b.linhas.length > 9 ? ` <span class="pa-km">(${i / 9 + 1}/${Math.ceil(b.linhas.length / 9)})</span>` : ''}</h2>${b.nota ? `<div class="pa-sub2">${esc(b.nota)}</div>` : ''}
          <table class="pa-tab"><thead><tr><th></th>${b.colunas.map(c => `<th>${esc(c.rotulo)}</th>`).join('')}</tr></thead><tbody>${b.linhas.slice(i, i + 9).map(l => `<tr class="${l.destaque ? 'pa-dest' : ''}"><td>${esc(l.nome)}</td>${b.colunas.map(c => { const x = l.cel[c.k] || {};
            return `<td style="${x.cor ? `color:${COR_SL[x.cor]}` : ''}">${esc(x.v == null ? '—' : x.v)}${x.ant != null ? `<small>${esc(x.ant)}</small>` : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`);
        return;
      }
      if (b.periodo) { L.push(`<h2>${esc(b.titulo)}</h2>${b.nota ? `<div class="pa-sub2">${esc(b.nota)}</div>` : ''}<div class="pa-grid">${(b.itens || []).map(it => kpiSl({ ...it, ant: null })).join('')}</div>`); return; }
      L.push(`<h2>Retrato do mês · ${esc(b.titulo)}</h2>${sub}<div class="pa-grid">${(b.itens || []).map(kpiSl).join('')}</div>`);
    });
    apr.filter(s => s.tipo === 'dado').forEach(s => {
      const d = s.dados || {}, serie = Array.isArray(d.serie) ? d.serie : null, lista = Array.isArray(d.lista) ? d.lista : null;
      const mx = serie ? Math.max(1, ...serie.map(x => x.v), d.meta || 0) : 1;
      L.push(`<div class="pa-tag">Fora da meta</div><h2>${esc(s.titulo)}</h2>${lista ? '' : `<p class="pa-det">${esc(s.detalhe)}</p>`}
        ${serie ? `<div class="pa-barras">${serie.map(x => `<div class="pa-b"><div class="pa-bv" style="height:${Math.round(x.v * 100 / mx)}%"></div><div class="pa-bl">${esc(x.mes)}</div></div>`).join('')}${d.meta ? `<div class="pa-meta" style="bottom:${Math.round(d.meta * 100 / mx)}%"><span>meta</span></div>` : ''}</div>` : ''}
        ${lista ? `<div class="pa-lista">${lista.slice(0, 24).map(x => `<span>${esc(x.nome)} <b>${esc(x.v)}</b></span>`).join('')}</div>` : ''}`);
    });
    for (let i = 0; i < Math.max(1, S.itens.length); i += 7) L.push(`<h2>Pauta</h2>${S.itens.length ? `<ol class="pa-itens" start="${i + 1}">${S.itens.slice(i, i + 7).map(x => `<li>${esc(x.item)}${x.responsavel ? ` <span>— ${esc(x.responsavel)}</span>` : ''}</li>`).join('')}</ol>` : '<p class="pa-det">Sem itens em aberto.</p>'}`);
    apr.filter(s => s.tipo === 'noticia').forEach(s => L.push(`<div class="pa-tag">Notícia da quinzena</div><h2>${esc(s.titulo)}</h2><p class="pa-det">${esc(s.detalhe)}</p>
      ${s.link ? `<div class="pa-fonte"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.fonte || 'fonte')} ↗</a></div>` : ''}`));
    L.push(`<h2>Encaminhamentos</h2><p class="pa-det">O que ficou decidido entra na pauta da próxima reunião.</p>
      <div class="pa-enc"><input id="pa-enc-txt" placeholder="Encaminhamento" onkeydown="event.stopPropagation()"><select id="pa-enc-resp" onkeydown="event.stopPropagation()"><option value="">Responsável</option>${(PAUTA_PARTICIPANTES[S.tipo] || []).map(n => `<option>${esc(n)}</option>`).join('')}</select>
      <button onclick="PautaAuto.encaminhar()">Adicionar</button></div><ul class="pa-encl" id="pa-encl">${encDe(S.dia).map(x => `<li>${esc(String(x.item).replace(/^➡️\s*/, ''))}${x.responsavel ? ' — ' + esc(x.responsavel) : ''}</li>`).join('')}</ul>
      ${ehAdmin() ? `<div class="pa-enc" style="margin-top:18px"><button onclick="PautaAuto.ata(this,'ata',true)">📝 Encerrar e enviar a ata aos participantes</button></div>` : ''}`);
    return L;
  }
  function apresentar() {
    if (!S) return;
    _sl = slides(); _i = 0;
    let o = document.getElementById('pa-show');
    if (!o) {
      o = document.createElement('div'); o.id = 'pa-show';
      o.innerHTML = `<style>
        #pa-show{position:fixed;inset:0;z-index:99999;background:radial-gradient(circle at 20% 0%,#0f3b4a 0%,#0b1220 60%);color:#e2e8f0;font-family:inherit;display:flex;flex-direction:column}
        #pa-show .pa-corpo{flex:1;overflow:auto;padding:5vh 7vw;display:flex;flex-direction:column;justify-content:center}
        #pa-show h1{font-size:clamp(28px,5vw,64px);margin:8px 0;color:#fff} #pa-show h2{font-size:clamp(22px,3.2vw,44px);margin:0 0 10px;color:#fff}
        #pa-show .pa-marca{letter-spacing:.3em;text-transform:uppercase;color:#34d399;font-size:14px} #pa-show .pa-sub{font-size:22px;color:#94a3b8} #pa-show .pa-part{margin-top:18px;color:#cbd5e1}
        #pa-show .pa-sub2{color:#94a3b8;margin-bottom:16px} #pa-show .pa-tag{display:inline-block;align-self:flex-start;padding:3px 10px;border-radius:99px;background:#134e4a;color:#5eead4;font-size:13px;margin-bottom:10px}
        #pa-show .pa-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
        #pa-show .pa-kpi{border:1px solid #334155;border-left:5px solid #334155;border-radius:12px;padding:14px 16px;background:rgba(15,23,42,.6)}
        #pa-show .pa-kl{color:#94a3b8;font-size:14px} #pa-show .pa-kv{font-size:clamp(22px,2.6vw,36px);font-weight:700;color:#fff} #pa-show .pa-km{color:#94a3b8;font-size:13px;font-weight:400} #pa-show .pa-ka{font-size:clamp(17px,1.8vw,24px);font-weight:600;color:#cbd5e1}
        #pa-show .pa-det{font-size:clamp(16px,1.6vw,22px);color:#cbd5e1;max-width:70ch}
        #pa-show .pa-barras{position:relative;display:flex;gap:28px;align-items:flex-end;height:38vh;margin-top:24px;border-bottom:1px solid #334155;max-width:720px}
        #pa-show .pa-b{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center} #pa-show .pa-bv{width:70%;background:linear-gradient(#34d399,#0f766e);border-radius:6px 6px 0 0}
        #pa-show .pa-bl{margin-top:6px;color:#94a3b8} #pa-show .pa-meta{position:absolute;left:0;right:0;border-top:2px dashed #fbbf24} #pa-show .pa-meta span{position:absolute;right:0;top:-20px;color:#fbbf24;font-size:12px}
        #pa-show .pa-at{list-style:none;padding:0;margin:8px 0 0;font-size:clamp(17px,1.7vw,24px);line-height:1.45;max-width:1100px} #pa-show .pa-at li{display:flex;gap:14px;margin:0 0 16px} #pa-show .pa-at li span{flex-shrink:0}
        #pa-show .pa-funil{max-width:1100px} #pa-show .pa-fl{display:grid;grid-template-columns:200px 1fr 1fr;gap:18px;align-items:center;margin:10px 0}
        #pa-show .pa-fr{font-size:clamp(16px,1.5vw,21px)} #pa-show .pa-fr span{display:block;color:#94a3b8;font-size:13px}
        #pa-show .pa-fb{height:22px;border-radius:5px;background:linear-gradient(90deg,#34d399,#0f766e);margin-bottom:4px} #pa-show .pa-fp{background:#475569}
        #pa-show .pa-tab{border-collapse:collapse;width:100%;font-size:clamp(13px,1.15vw,17px)} #pa-show .pa-tab th{color:#94a3b8;font-weight:500;text-align:right;padding:6px 10px;border-bottom:1px solid #334155}
        #pa-show .pa-tab td{text-align:right;padding:7px 10px;border-bottom:1px solid #1e293b;font-weight:600;color:#fff} #pa-show .pa-tab td:first-child,#pa-show .pa-tab th:first-child{text-align:left;font-weight:500;color:#e2e8f0}
        #pa-show .pa-tab small{display:block;font-weight:400;color:#64748b;font-size:.78em} #pa-show .pa-tab tr.pa-dest td{background:rgba(20,184,166,.12)}
        #pa-show .pa-lista{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px} #pa-show .pa-lista span{background:#1e293b;border-radius:8px;padding:6px 10px}
        #pa-show .pa-itens{font-size:clamp(17px,1.8vw,26px);line-height:1.6} #pa-show .pa-itens span{color:#94a3b8;font-size:.8em}
        #pa-show .pa-fonte a{color:#5eead4} #pa-show .pa-enc{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
        #pa-show .pa-enc input,#pa-show .pa-enc select{padding:10px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:16px} #pa-show .pa-enc input{flex:1;min-width:240px}
        #pa-show .pa-enc button,#pa-show .pa-nav button{padding:10px 16px;border-radius:8px;border:0;background:#0f766e;color:#fff;font-size:15px;cursor:pointer}
        #pa-show .pa-encl{margin-top:12px;font-size:18px} #pa-show .pa-nav{display:flex;justify-content:space-between;align-items:center;padding:12px 24px;color:#64748b}
      </style><div class="pa-corpo" id="pa-corpo"></div><div class="pa-nav"><button onclick="PautaAuto.fechar()">✕ Sair</button><span id="pa-cont"></span>
        <span><button onclick="PautaAuto.ir(-1)">←</button> <button onclick="PautaAuto.ir(1)">→</button></span></div>`;
      document.body.appendChild(o);
      document.addEventListener('keydown', teclas);
    }
    o.style.display = 'flex'; mostrar();
    try { if (o.requestFullscreen) o.requestFullscreen().catch(() => {}); } catch (e) { /* */ }
  }
  function teclas(e) { const o = document.getElementById('pa-show'); if (!o || o.style.display === 'none') return; if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); ir(1); } else if (e.key === 'ArrowLeft') ir(-1); else if (e.key === 'Escape') fechar(); }
  function mostrar() { document.getElementById('pa-corpo').innerHTML = _sl[_i]; document.getElementById('pa-cont').textContent = `${_i + 1} / ${_sl.length}`; }
  function ir(n) { _i = Math.max(0, Math.min(_sl.length - 1, _i + n)); mostrar(); }
  function fechar() {
    const o = document.getElementById('pa-show'); if (!o || o.style.display === 'none') return;
    o.style.display = 'none'; try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* */ }
    carregar();
  }
  async function encaminhar(origem) {
    const pag = origem === 'pagina', t = document.getElementById(pag ? 'pa-enc2-txt' : 'pa-enc-txt'), r = document.getElementById(pag ? 'pa-enc2-resp' : 'pa-enc-resp');
    const txt = (t.value || '').trim(); if (!txt) return;
    // vai para a semana da PRÓXIMA ocorrência depois da reunião (a do slide = S.dia; a da página = a última que aconteceu)
    const prox = semanaSeguinte(S.cfg, pag ? S.ataDia : S.dia).semana;
    const row = { id: Date.now(), reuniao: S.cfg.aba, data_reuniao: prox, item: '➡️ ' + txt, responsavel: r.value || '', status: 'Pendente' };
    const resp = await db._fetch(SBU + '/rest/v1/calendar_pauta', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!resp.ok) { toast('Não gravou (' + resp.status + ')', 'err'); return; }
    (S.todos = S.todos || []).push(row);
    if (pag) { render(); setTimeout(() => { const x = document.getElementById('pa-enc2-txt'); if (x) x.focus(); }, 0); return; }
    const li = document.createElement('li'); li.textContent = `${txt}${r.value ? ' — ' + r.value : ''}`; document.getElementById('pa-encl').appendChild(li);
    t.value = ''; r.value = ''; t.focus();
  }
  async function tirarEnc(id) {
    const x = (S.todos || []).find(z => z.id === id); if (!x || !confirm('Tirar este encaminhamento?\n\n' + String(x.item).replace(/^➡️\s*/, ''))) return;
    const r = await db._fetch(SBU + '/rest/v1/calendar_pauta?id=eq.' + id, { method: 'DELETE' });
    if (!r.ok) { toast('Não tirou (' + r.status + ')', 'err'); return; }
    S.todos = S.todos.filter(z => z.id !== id); render();
  }
  // ata (08/12/2026): 'teste' = só para quem clicou; 'ata' = todos os participantes (registro em pauta_envios, momento 'depois')
  async function ata(btn, modo, doSlide) {
    if (!S || !ehAdmin()) return;
    const dia = doSlide ? S.dia : S.ataDia;
    if (modo === 'ata' && !confirm(`Enviar a ata da reunião de ${br(dia)} a todos os participantes?${S.envioAta && !doSlide ? '\n\nJá foi enviada uma vez — vai de novo.' : ''}`)) return;
    const txt0 = btn ? btn.textContent : ''; if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
    try {
      const r = await fetch(EMAIL_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ reuniao: S.tipo, modo: modo === 'ata' ? 'ata' : 'ata-teste', dia }) });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || r.status);
      toast(modo === 'ata' ? `Ata enviada a ${j.enviados} participante(s)` + (j.sem_email && j.sem_email.length ? ` (sem e-mail: ${j.sem_email.join(', ')})` : '') + '.' : `Ata de teste enviada para ${j.para}.`, 'ok');
      if (modo === 'ata') { S.envioAta = { enviado_em: new Date().toISOString() }; if (!doSlide) render(); }
    } catch (e) { toast('Não enviou: ' + e.message, 'err'); }
    if (btn) { btn.disabled = false; btn.textContent = txt0; }
  }

  window.PautaAuto = { abrir, carregar, decidir, sugestoesNaPauta, atualizar, testarEmail, aprovarEnviar, metas, salvarMeta, voltar: () => { if (S) render(); }, apresentar, ir, fechar, encaminhar, tirarEnc, ata, proxima };
})();
