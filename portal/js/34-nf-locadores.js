// ═══════════════════════════════════════════════════════════════
// NOTAS FISCAIS DOS LOCADORES (03/12/2026) — Financeiro → Notas dos locadores (página fin-notas)
// NFS-e de locação (IBS/CBS) emitida pela NovaSP como PROCURADORA do locador (procuração eletrônica da Receita) com o e-CNPJ da NovaSP.
//   • Notas do mês: "Preparar" cria uma nota por aluguel pago × locador emissor (falcaovaz nf-preparar); "Emitir" manda à NFS-e Nacional
//     (nf-emitir — só admin e Nogueira, financeiro_lote_pode). Ambiente começa em TESTES (produção restrita da Receita).
//   • Emissores: quem emite (PJ sempre; PF > R$ 240 mil e > 3 imóveis), situação da procuração, e-mail.
//   • Certificado (admin e Nogueira — financeiro_lote_pode, 04/12/2026): o .pfx é aberto AQUI no navegador com a senha (node-forge); só certificado + chave vão para o servidor,
//     que cifra e guarda (nf-certificado). A senha não sai do computador.
// SQL: sql/2026-12-03-nf-locadores.sql (+ -carga.sql)
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const FN = 'https://falcaovaz.netlify.app/.netlify/functions/';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const br = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const doc = d => { d = String(d || ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d; };
  const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const mesAdd = (k, n) => { const [a, m] = k.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = k => MESES[+k.slice(5, 7) - 1] + '/' + k.slice(0, 4);
  const rpc = f => fetch(SBU + '/rest/v1/rpc/' + f, { method: 'POST', headers: hdr(), body: '{}' }).then(r => r.ok ? r.json() : null).catch(() => null);
  const post = (fn, body) => fetch(FN + fn, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || ('HTTP ' + r.status)); return j; });
  const SIT = { pronta: ['Pronta', '#1d4ed8', '#dbeafe'], emitindo: ['Emitindo…', '#b45309', '#fef3c7'], emitida: ['Emitida', '#047857', '#d1fae5'], erro: ['Erro', '#b91c1c', '#fee2e2'], cancelada: ['Cancelada', '#64748b', '#f1f5f9'], dispensada: ['Dispensada', '#64748b', '#f1f5f9'] };
  const pill = (t, c, f) => `<span style="display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:600;color:${c};background:${f}">${esc(t)}</span>`;

  const S = { aba: 'notas', mes: mesAdd(mesAtual(), -1), notas: [], emis: [], cfg: {}, cert: null, pode: false, lote: false, admin: false, marcadas: new Set(), filtro: '' };

  async function abrir() {
    const el = document.getElementById('fin-notas-root'); if (!el) return;
    el.innerHTML = '<div style="padding:20px;color:#94a3b8">Carregando…</div>';
    try {
      const [pode, lote, cfg, emis, cert] = await Promise.all([rpc('financeiro_pode'), rpc('financeiro_lote_pode'), db.get('nf_config', '?select=chave,valor'), db.get('nf_emissores', '?select=*&order=situacao,receita_ano_ant.desc.nullslast'), rpc('nf_certificado_status')]);
      S.pode = pode === true; S.lote = lote === true; S.admin = !!(typeof CUR !== 'undefined' && CUR && CUR.admin);
      S.cfg = Object.fromEntries((cfg || []).map(c => [c.chave, c.valor])); S.emis = emis || []; S.cert = cert;
      S.dje = await rpc('dje_status');   // Domicílio Judicial Eletrônico (08/12/2026); null se o SQL ainda não rodou
      await carregarNotas();
    } catch (e) { el.innerHTML = `<div class="card"><div class="cb" style="color:#b91c1c">Erro: ${esc(/nf_|relation|schema cache/i.test(e.message) ? 'falta rodar o SQL sql/2026-12-03-nf-locadores.sql' : e.message)}</div></div>`; }
  }
  async function carregarNotas() {
    S.notas = await db.get('nf_notas', `?select=id,competencia,contrato,locador_codigo,percentual,valor,tomador_doc,tomador_nome,imovel,vencimento,pagamento,situacao,ambiente,chave,numero_nfse,erro,emitida_em,emitida_por&competencia=eq.${S.mes}&order=locador_codigo,contrato`) || [];
    S.marcadas.clear(); render();
  }
  function aba(k) { S.aba = k; render(); }

  function render() {
    const el = document.getElementById('fin-notas-root'); if (!el) return;
    const amb = S.cfg.ambiente || 'restrita';
    const tabs = [['notas', 'Notas do mês'], ['emissores', `Emissores (${S.emis.filter(e => e.situacao === 'emite').length})`], ['config', 'Certificado e configuração']]
      .map(([k, lb]) => `<button class="btn ${S.aba === k ? 'btn-p' : 'btn-o'} bsm" onclick="NfLoc.aba('${k}')">${lb}</button>`).join('');
    el.innerHTML = `<div class="ph"><div><h1 class="pt">Notas fiscais dos locadores</h1>
        <div class="pst">NFS-e de locação emitida pela NovaSP em nome do locador (procuração eletrônica da Receita) · ${amb === 'producao' ? '<b style="color:#047857">PRODUÇÃO</b>' : '<b style="color:#b45309">AMBIENTE DE TESTES da Receita — as notas não valem</b>'}</div></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${tabs}</div><div id="nf-corpo"></div>`;
    const c = document.getElementById('nf-corpo');
    if (S.aba === 'notas') c.innerHTML = notasHtml(); else if (S.aba === 'emissores') c.innerHTML = emissoresHtml(); else c.innerHTML = configHtml();
  }

  // ── notas do mês ──
  const nomeEmis = cod => { const e = S.emis.find(x => x.locador_codigo === cod); return e ? e.nome : String(cod); };
  function notasHtml() {
    const N = S.notas, cont = k => N.filter(n => n.situacao === k).length, soma = k => N.filter(n => !k || n.situacao === k).reduce((s, n) => s + Number(n.valor), 0);
    const L = S.filtro ? N.filter(n => n.situacao === S.filtro) : N;
    const sel = L.filter(n => ['pronta', 'erro'].includes(n.situacao));
    const certOk = S.cert && S.cert.validade && new Date(S.cert.validade) > new Date();
    const kp = (k, lb, cor) => `<div onclick="NfLoc.filtrar('${S.filtro === k ? '' : k}')" style="cursor:pointer;border:1px solid ${S.filtro === k ? cor : '#e2e8f0'};border-radius:10px;padding:8px 12px;background:#fff;min-width:120px"><div style="font-size:12px;color:#64748b">${lb}</div><div style="font-size:20px;font-weight:700;color:${cor}">${cont(k)}</div><div style="font-size:11px;color:#64748b">${brl(soma(k))}</div></div>`;
    return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <button class="btn btn-o bsm" onclick="NfLoc.mes(-1)">←</button><b style="min-width:130px;text-align:center">${nomeMes(S.mes)}</b><button class="btn btn-o bsm" onclick="NfLoc.mes(1)">→</button>
        ${S.pode ? `<button class="btn btn-o bsm" onclick="NfLoc.preparar(this)" title="Cria uma nota para cada aluguel PAGO com vencimento no mês, dos locadores marcados como 'emite'">⟳ Preparar notas do mês</button>` : ''}
        <span style="flex:1"></span>
        ${S.lote ? `<button class="btn btn-p bsm" ${S.marcadas.size && certOk ? '' : 'disabled'} onclick="NfLoc.emitir(this)">Emitir ${S.marcadas.size || ''} selecionada(s)</button>` : ''}
        ${S.pode ? `<button class="btn btn-o bsm" ${S.marcadas.size ? '' : 'disabled'} onclick="NfLoc.dispensar()" title="Não emitir (ex.: locador pediu, valor errado). Pode voltar depois.">Dispensar</button>` : ''}</div>
      ${!certOk ? `<div style="background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;padding:8px 12px;font-size:13px;margin-bottom:10px">Para emitir falta instalar o certificado digital (e-CNPJ A1) da NovaSP — aba <b>Certificado e configuração</b>${S.lote ? '' : ' (Nogueira ou Rodrigo)'}.</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${kp('pronta', 'Prontas para emitir', '#1d4ed8')}${kp('emitida', 'Emitidas', '#047857')}${kp('erro', 'Com erro', '#b91c1c')}${kp('dispensada', 'Dispensadas', '#64748b')}</div>
      ${L.length ? `<div class="tw tbl"><table><thead><tr><th><input type="checkbox" ${sel.length && sel.every(n => S.marcadas.has(n.id)) ? 'checked' : ''} onchange="NfLoc.marcarTodas(this.checked)"></th><th>Locador (prestador)</th><th>Inquilino (tomador)</th><th>Contrato / imóvel</th><th style="text-align:right">Valor</th><th>Pago em</th><th>Situação</th></tr></thead><tbody>
        ${L.map(n => { const s = SIT[n.situacao] || SIT.pronta, pode = ['pronta', 'erro'].includes(n.situacao);
          return `<tr><td>${pode ? `<input type="checkbox" ${S.marcadas.has(n.id) ? 'checked' : ''} onchange="NfLoc.marcar(${n.id},this.checked)">` : (n.situacao === 'dispensada' && S.pode ? `<a href="#" title="Voltar para pronta" onclick="NfLoc.voltar(${n.id});return false">↺</a>` : '')}</td>
            <td>${esc(nomeEmis(n.locador_codigo))}${Number(n.percentual) < 100 ? ` <span style="font-size:11px;color:#64748b">(${Number(n.percentual)}%)</span>` : ''}</td>
            <td>${esc(n.tomador_nome)}<br><span style="font-size:11px;color:${n.tomador_doc ? '#64748b' : '#b91c1c'}">${n.tomador_doc ? esc(doc(n.tomador_doc)) : 'sem CPF/CNPJ'}</span></td>
            <td><a href="#" onclick="Financeiro.ficha(${n.contrato});return false">${n.contrato}</a><br><span style="font-size:11px;color:#64748b">${esc(n.imovel)}</span></td>
            <td style="text-align:right;white-space:nowrap">${brl(n.valor)}</td><td>${br(n.pagamento)}</td>
            <td>${pill(s[0], s[1], s[2])}${n.situacao === 'emitida' && S.lote ? ` <a href="#" style="font-size:11px;color:#b91c1c" onclick="NfLoc.cancelar(${n.id});return false">cancelar</a>` : ''}${n.numero_nfse ? `<br><span style="font-size:11px">nº ${esc(n.numero_nfse)}</span>` : ''}${n.chave ? `<br><a style="font-size:11px" href="https://www.nfse.gov.br/consultapublica" target="_blank" rel="noopener" title="${esc(n.chave)}">chave …${esc(n.chave.slice(-8))}</a>` : ''}${n.erro ? `<div style="font-size:11px;color:#b91c1c;max-width:280px">${esc(n.erro)}</div>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>` : `<div style="color:#64748b;font-size:13px">${N.length ? 'Nada neste filtro.' : `Nenhuma nota em ${nomeMes(S.mes)} ainda.${S.pode ? ' Use “Preparar notas do mês” depois que os aluguéis forem pagos.' : ''}`}</div>`}`;
  }
  function mes(n) { S.mes = mesAdd(S.mes, n); S.filtro = ''; carregarNotas(); }
  function filtrar(k) { S.filtro = k; render(); }
  function marcar(id, v) { if (v) S.marcadas.add(id); else S.marcadas.delete(id); render(); }
  function marcarTodas(v) { const L = (S.filtro ? S.notas.filter(n => n.situacao === S.filtro) : S.notas).filter(n => ['pronta', 'erro'].includes(n.situacao)); L.forEach(n => v ? S.marcadas.add(n.id) : S.marcadas.delete(n.id)); render(); }
  async function preparar(btn) {
    btn.disabled = true; btn.textContent = 'Preparando…';
    try { const j = await post('nf-preparar', { competencia: S.mes }); toast(`${j.criadas} nota(s) nova(s) em ${nomeMes(S.mes)}` + (j.sem_doc_inquilino ? ` · ${j.sem_doc_inquilino} contrato(s) sem CPF/CNPJ do inquilino (o sync do financeiro completa)` : '') + (j.aviso ? ' · ' + j.aviso : ''), 'ok'); await carregarNotas(); }
    catch (e) { toast('Não preparou: ' + e.message, 'err'); btn.disabled = false; btn.textContent = '⟳ Preparar notas do mês'; }
  }
  async function emitir(btn) {
    const ids = [...S.marcadas]; if (!ids.length) return;
    const amb = S.cfg.ambiente || 'restrita';
    if (amb === 'producao' && !confirm(`Emitir ${ids.length} nota(s) fiscal(is) DE VERDADE na Receita, em nome dos locadores?`)) return;
    btn.disabled = true; let ok = 0, erro = 0;
    for (let i = 0; i < ids.length; i += 10) {   // em blocos (cada chamada da função tem limite de tempo)
      btn.textContent = `Emitindo ${Math.min(i + 10, ids.length)} de ${ids.length}…`;
      try { const j = await post('nf-emitir', { ids: ids.slice(i, i + 10) }); ok += j.emitidas || 0; erro += j.erros || 0; }
      catch (e) { toast('Parou: ' + e.message, 'err'); break; }
    }
    toast(`${ok} emitida(s)` + (erro ? `, ${erro} com erro (ver a mensagem na linha)` : '') + (amb !== 'producao' ? ' — ambiente de TESTES' : '') + '.', erro ? 'err' : 'ok');
    await carregarNotas();
  }
  async function dispensar() {
    const ids = [...S.marcadas]; if (!ids.length) return;
    const r = await db._fetch(SBU + `/rest/v1/nf_notas?id=in.(${ids.join(',')})&situacao=in.(pronta,erro)`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ situacao: 'dispensada', atualizado_em: new Date().toISOString() }) });
    toast(r.ok ? `${ids.length} dispensada(s).` : 'Não gravou (' + r.status + ')', r.ok ? 'ok' : 'err'); await carregarNotas();
  }
  async function voltar(id) {
    const r = await db._fetch(SBU + `/rest/v1/nf_notas?id=eq.${id}&situacao=eq.dispensada`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ situacao: 'pronta', atualizado_em: new Date().toISOString() }) });
    if (!r.ok) toast('Não gravou (' + r.status + ')', 'err'); await carregarNotas();
  }

  // ── emissores ──
  const PROC = { pendente: 'Pendente', pedida: 'Pedida ao locador', ativa: 'Ativa', vencida: 'Vencida', recusada: 'Recusou' };
  const SE = { emite: 'Emite', avaliar: 'Avaliar', nao_emite: 'Não emite' };
  function emissoresHtml() {
    const ord = { emite: 0, avaliar: 1, nao_emite: 2 };
    const L = [...S.emis].sort((a, b) => (ord[a.situacao] - ord[b.situacao]) || (Number(b.receita_ano_ant || 0) - Number(a.receita_ano_ant || 0)));
    const ativa = S.emis.filter(e => e.situacao === 'emite' && e.procuracao === 'ativa').length, emite = S.emis.filter(e => e.situacao === 'emite').length;
    const sel = (id, campo, opts, v) => S.pode ? `<select class="fc" style="padding:3px 6px;font-size:12px" onchange="NfLoc.salvar(${id},'${campo}',this.value)">${Object.entries(opts).map(([k, lb]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${lb}</option>`).join('')}</select>` : esc(opts[v] || v);
    const inp = (id, campo, v, ph, tipo = 'text', w = 150) => S.pode ? `<input class="fc" type="${tipo}" style="padding:3px 6px;font-size:12px;max-width:${w}px" value="${esc(v || '')}" placeholder="${ph}" onchange="NfLoc.salvar(${id},'${campo}',this.value)">` : esc(v || '');
    return `<div style="font-size:13px;color:#475569;margin-bottom:10px">${emite} locador(es) emitem · <b>${ativa}</b> com procuração ativa. Regra: <b>empresa</b> emite sempre; <b>pessoa física</b> só com mais de R$ 240 mil de aluguel no ano anterior <b>e</b> mais de 3 imóveis (contando imóveis fora da NovaSP). Receita e imóveis abaixo = só o que passa pela NovaSP em 2026.</div>
      <div class="tw tbl"><table><thead><tr><th>Locador</th><th>Situação</th><th>Por quê</th><th style="text-align:right">Aluguel 2026</th><th>Imóv.</th><th>CPF/CNPJ</th><th>CNPJ da nota</th><th>Procuração</th><th>Válida até</th><th>E-mail p/ a nota</th></tr></thead><tbody>
      ${L.map(e => `<tr style="${e.situacao === 'nao_emite' ? 'opacity:.55' : ''}"><td>${esc(e.nome)} <span style="font-size:11px;color:#64748b">${e.tipo} · ${e.locador_codigo}</span></td>
        <td>${sel(e.locador_codigo, 'situacao', SE, e.situacao)}</td><td style="font-size:12px;color:#475569;max-width:260px">${esc(e.motivo)}</td>
        <td style="text-align:right;white-space:nowrap">${e.receita_ano_ant != null ? brl(e.receita_ano_ant) : ''}</td><td>${e.imoveis ?? ''}</td>
        <td style="font-size:12px">${esc(doc(e.doc)) || '<span style="color:#94a3b8">vem do Imoview</span>'}</td>
        <td>${e.tipo === 'PJ' ? '<span style="font-size:12px;color:#64748b">o próprio</span>' : inp(e.locador_codigo, 'cnpj_emissor', doc(e.cnpj_emissor), 'CNPJ de IBS/CBS', 'text', 160)}</td>
        <td>${sel(e.locador_codigo, 'procuracao', PROC, e.procuracao)}</td><td>${inp(e.locador_codigo, 'procuracao_ate', e.procuracao_ate, '', 'date', 140)}</td>
        <td>${inp(e.locador_codigo, 'email', e.email, 'e-mail', 'email', 190)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  async function salvar(cod, campo, v) {
    const patch = { [campo]: campo === 'cnpj_emissor' ? String(v).replace(/\D/g, '') : (v === '' && campo === 'procuracao_ate' ? null : v), atualizado_em: new Date().toISOString(), atualizado_por: (typeof CUR !== 'undefined' && CUR && CUR.nome) || '' };
    if (campo === 'cnpj_emissor' && patch.cnpj_emissor && patch.cnpj_emissor.length !== 14) { toast('CNPJ precisa ter 14 dígitos', 'err'); return; }
    const r = await db._fetch(SBU + `/rest/v1/nf_emissores?locador_codigo=eq.${cod}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    if (!r.ok) { toast('Não gravou (' + r.status + ')', 'err'); return; }
    const e = S.emis.find(x => x.locador_codigo === cod); if (e) Object.assign(e, patch);
    toast('Salvo.', 'ok'); if (campo === 'situacao') render();
  }

  // ── certificado e configuração ──
  function configHtml() {
    const c = S.cert, venc = c && c.validade && new Date(c.validade) < new Date();
    return `<div class="card"><div class="cb">
        <div style="font-weight:700;margin-bottom:6px">Certificado digital da NovaSP (e-CNPJ A1)</div>
        ${c ? `<div style="font-size:13px">${esc(c.titular)} · CNPJ ${esc(doc(c.cnpj))} · <b style="color:${venc ? '#b91c1c' : '#047857'}">${venc ? 'VENCIDO em' : 'válido até'} ${br(c.validade)}</b><br><span style="color:#64748b">instalado por ${esc(c.enviado_por)} em ${new Date(c.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>` : '<div style="font-size:13px;color:#b45309">Ainda não instalado.</div>'}
        ${S.lote ? `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <input type="file" id="nf-pfx" accept=".pfx,.p12" class="fc" style="max-width:280px"><input type="password" id="nf-senha" class="fc" placeholder="Senha do certificado" autocomplete="off" style="max-width:220px">
            <button class="btn btn-p bsm" onclick="NfLoc.instalarCert(this)">${c ? 'Trocar certificado' : 'Instalar certificado'}</button></div>
          <div style="font-size:12px;color:#64748b;margin-top:6px">O arquivo é aberto aqui no seu navegador com a senha; a senha não é enviada nem guardada. Vai para o servidor só o certificado e a chave, que ficam guardados cifrados — ninguém consegue baixar pelo portal.</div>` : ''}
      </div></div>
      <div class="card" style="margin-top:12px"><div class="cb" style="font-size:13px">
        <div style="font-weight:700;margin-bottom:6px">Configuração</div>
        Ambiente: <b>${(S.cfg.ambiente || 'restrita') === 'producao' ? 'Produção' : 'Testes (produção restrita da Receita)'}</b> · Série da DPS: <b>${esc(S.cfg.serie || '')}</b>
        <div style="margin-top:6px">CST/cClassTrib — residencial: <b>${esc((S.cfg.ibscbs_residencial || {}).cClassTrib || 'a definir')}</b> · comercial: <b>${esc((S.cfg.ibscbs_comercial || {}).cClassTrib || 'a definir')}</b> · assinatura ${esc(S.cfg.assinatura || 'sha1')}</div>
        <div style="color:#64748b;margin-top:6px">A troca para produção é feita só quando o contador confirmar códigos de tributação, base de cálculo e momento da emissão.</div>
        ${S.lote && S.cert ? `<button class="btn btn-o bsm" style="margin-top:10px" onclick="NfLoc.diagnostico(this)">Testar conexão com a Receita</button><pre id="nf-diag" style="white-space:pre-wrap;font-size:11px;color:#334155;margin-top:8px"></pre>` : ''}
      </div></div>
      ${djeHtml()}
      <div class="card" style="margin-top:12px"><div class="cb" style="font-size:13px;line-height:1.55">
        <div style="font-weight:700;margin-bottom:6px">Como o locador dá a procuração</div>
        1. Entrar no <b>Portal de Serviços da Receita Federal</b> (gov.br, conta prata ou ouro, ou certificado digital).<br>
        2. Procurar o serviço de <b>procuração para a NFS-e</b> e outorgar ao CNPJ <b>${esc(doc((S.cert && S.cert.cnpj) || '62407218000112'))}</b> (Nova São Paulo), com prazo de validade.<br>
        3. Avisar a NovaSP — marcar aqui em Emissores como <b>Ativa</b>, com a data de validade.
        <div style="color:#64748b;margin-top:6px">O passo a passo detalhado (com telas) vai no informativo aos locadores.</div>
      </div></div>`;
  }
  // ── Domicílio Judicial Eletrônico (08/12/2026): credencial da API do CNJ para o Sistema Jurídico buscar as intimações ──
  function djeHtml() {
    const d = S.dje; if (!S.lote) return '';
    const inp = 'class="fc" autocomplete="off" style="max-width:260px"';
    return `<div class="card" style="margin-top:12px"><div class="cb" style="font-size:13px;line-height:1.55">
      <div style="font-weight:700;margin-bottom:6px">Domicílio Judicial Eletrônico (CNJ) — intimações e citações</div>
      ${d && d.configurado ? `<div>✅ <b>Ligado</b>${d.tenant_nome ? ' — ' + esc(d.tenant_nome) : ''} · CPF final ${esc(d.cpf_final || '')} · cadastrado por ${esc(d.enviado_por || '')} em ${d.enviado_em ? new Date(d.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
          · última busca ${d.ultimo_sync ? new Date(d.ultimo_sync).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
          ${d.ultimo_erro ? `<div style="color:#b91c1c">Último erro: ${esc(d.ultimo_erro)}</div>` : ''}</div>`
        : d ? '<div style="color:#b45309">Ainda não ligado.</div>' : '<div style="color:#b45309">Falta rodar o SQL sql/2026-12-08-domicilio-eletronico.sql.</div>'}
      <div style="color:#64748b;margin:6px 0 8px">Cole aqui o <b>client</b> e o <b>secret</b> gerados no site do Domicílio (Gerenciar credenciais API → Solicitações → Credencial acesso) e o <b>CPF</b> de uma pessoa cadastrada como usuária da NovaSP no Domicílio. Ficam guardados cifrados; ninguém consegue ver de novo pelo portal. As intimações aparecem no Sistema Jurídico → <b>Intimações</b>.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input id="dje-client" ${inp} placeholder="client (client_id)">
        <input id="dje-secret" type="password" class="fc" autocomplete="new-password" style="max-width:260px" placeholder="secret">
        <input id="dje-cpf" ${inp} inputmode="numeric" placeholder="CPF (só números)" style="max-width:170px">
        <button type="button" class="btn btn-p bsm" onclick="NfLoc.djeSalvar(this)">${d && d.configurado ? 'Trocar credencial' : 'Ligar'}</button></div>
      <div id="dje-msg" style="margin-top:8px;font-weight:600"></div>
    </div></div>`;
  }
  async function djeSalvar(btn) {
    // 09/12/2026: o resultado fica escrito embaixo do botão (o aviso flutuante some em 3 s e o Nogueira achou que "não acontecia nada")
    const msg = (t, cor) => { const m = document.getElementById('dje-msg'); if (m) { m.style.color = cor || '#334155'; m.textContent = t; } };
    const v = id => (document.getElementById(id)?.value || '').trim();
    const body = { acao: 'credencial', clientId: v('dje-client'), clientSecret: v('dje-secret'), cpf: v('dje-cpf') };
    const falta = [!body.clientId && 'o client', !body.clientSecret && 'o secret', body.cpf.replace(/\D/g, '').length !== 11 && 'o CPF com 11 números (de UMA pessoa só)'].filter(Boolean);
    if (falta.length) { msg('Falta preencher ' + falta.join(', ') + '.', '#b91c1c'); toast('Falta preencher ' + falta.join(', ') + '.', 'err'); return; }
    btn.disabled = true; btn.textContent = 'Conferindo no CNJ…'; msg('Conferindo a credencial no CNJ… (pode levar até 30 segundos)', '#b45309');
    try {
      const j = await post('dje', body);
      ['dje-client', 'dje-secret', 'dje-cpf'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
      const t = `Domicílio ligado${j.empresa ? ' (' + j.empresa + ')' : ''}. ${j.erroSync ? 'A primeira busca falhou: ' + j.erroSync : (j.comunicacoes ?? 0) + ' comunicação(ões) nos últimos 14 dias.'}`;
      toast(t, j.erroSync ? 'err' : 'ok');
      S.dje = await rpc('dje_status'); render(); msg(t, j.erroSync ? '#b91c1c' : '#047857');
    } catch (e) { msg('Não ligou: ' + e.message, '#b91c1c'); toast('Não ligou: ' + e.message, 'err'); btn.disabled = false; btn.textContent = 'Ligar'; }
  }
  let _forge = null;
  function carregarForge() {
    if (window.forge) return Promise.resolve(window.forge);
    if (_forge) return _forge;
    _forge = new Promise((ok, nok) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/forge/1.3.1/forge.min.js'; s.onload = () => ok(window.forge); s.onerror = () => nok(new Error('não carregou o leitor de certificado')); document.head.appendChild(s); });
    return _forge;
  }
  async function instalarCert(btn) {
    const f = document.getElementById('nf-pfx').files[0], senhaEl = document.getElementById('nf-senha');
    if (!f) { toast('Escolha o arquivo .pfx', 'err'); return; }
    btn.disabled = true; btn.textContent = 'Abrindo…';
    try {
      const forge = await carregarForge();
      const bin = forge.util.binary.raw.encode(new Uint8Array(await f.arrayBuffer()));
      let p12; try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin), senhaEl.value); } catch (e) { throw new Error('senha errada ou arquivo inválido'); }
      const bags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
      const kb = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [])[0] || (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
      if (!kb || !bags.length) throw new Error('o arquivo não tem certificado e chave');
      const certPem = bags.map(b => forge.pki.certificateToPem(b.cert)).join('\n'), keyPem = forge.pki.privateKeyToPem(kb.key);
      senhaEl.value = '';
      btn.textContent = 'Instalando…';
      const j = await post('nf-certificado', { certPem, keyPem });
      toast(`Certificado instalado: ${j.titular} — válido até ${br(j.validade)}.`, 'ok');
      S.cert = await rpc('nf_certificado_status'); render();
    } catch (e) { toast('Não instalou: ' + e.message, 'err'); btn.disabled = false; btn.textContent = 'Instalar certificado'; }
  }

  async function diagnostico(btn) {
    btn.disabled = true; const el = document.getElementById('nf-diag'); el.textContent = 'Conectando com o e-CNPJ da NovaSP…';
    try { const j = await post('nf-emitir', { acao: 'diagnostico' });
      const sit = st => st >= 200 && st < 300 ? '✅ respondeu' : st === 401 || st === 403 ? '⛔ certificado recusado' : st === 0 ? '❌ sem conexão' : st === 404 ? '⚠️ não encontrado' : '⚠️ HTTP ' + st;
      el.textContent = `Ambiente: ${j.ambiente}\n\n` + (j.resultados || []).map(r => `${sit(r.status)} (HTTP ${r.status}) — ${r.nome}\n   ${r.caminho}\n   ${typeof r.resposta === 'string' ? r.resposta : JSON.stringify(r.resposta).slice(0, 600)}`).join('\n\n'); }
    catch (e) { el.textContent = 'Falhou: ' + e.message; }
    btn.disabled = false;
  }
  async function cancelar(id) {
    const motivo = prompt('Motivo do cancelamento (mínimo 15 letras). A nota é cancelada na Receita em nome do locador.');
    if (!motivo) return; if (motivo.trim().length < 15) { toast('Motivo muito curto', 'err'); return; }
    try { await post('nf-emitir', { acao: 'cancelar', id, motivo }); toast('Nota cancelada.', 'ok'); } catch (e) { toast('Não cancelou: ' + e.message, 'err'); }
    await carregarNotas();
  }

  window.NfLoc = { djeSalvar, diagnostico, cancelar, abrir, aba, mes, filtrar, marcar, marcarTodas, preparar, emitir, dispensar, voltar, salvar, instalarCert };
})();
