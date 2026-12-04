// Executor de LOTES do financeiro (29/11/2026 — fase 3). Roda DENTRO da aba do Imoview (app.imoview.com.br), na sessão de quem
// aprovou o lote, carregado pelo favorito "Executar lote NSP" (Financeiro → Correção em lote → Como executar).
// Pede o CÓDIGO do lote (gerado na aprovação), busca os itens na função falcaovaz financeiro-lote e grava um a um pela própria
// tela do Imoview — o mesmo caminho que a pessoa faria à mão. Antes de gravar, confere que o Imoview ainda está como o portal viu
// (se mudou, PULA e avisa). Nada é gravado sem conferir; a sessão é a do Imoview aberto (o executor não pede nem vê senha).
// Tipos: reajuste_data (Ações → Alterar datas → só a data do próximo reajuste);
//        baixa_boleto (30/11: quita a cobrança do locatário pelo retorno do banco — mesma rotina das baixas de 18 e 25/11);
//        baixa_repasse (30/11: quita o repasse do proprietário pela planilha Pagamentos PP do Guess);
//        cancelar_contrato (02/12: Ações → Cancelar, para contrato só de locação que o Imoview segue cobrando).
(function () {
  'use strict';
  if (window.NSPX) { window.NSPX.mostrar(); return; }
  const TESTE = location.hostname === 'localhost';   // só para o teste local do executor
  if (!TESTE && !/(^|\.)imoview\.com\.br$/.test(location.hostname)) { alert('Abra o Imoview (app.imoview.com.br), entre com o seu usuário e clique de novo no favorito.'); return; }
  const FN = TESTE ? '/fn' : 'https://falcaovaz.netlify.app/.netlify/functions/financeiro-lote';
  const VERSAO = '2026-12-02c';

  // espera que não dorme em aba de fundo (o navegador atrasa setTimeout em abas escondidas)
  const wk = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })));
  const cbs = {}; let wid = 0; wk.onmessage = e => { const f = cbs[e.data]; delete cbs[e.data]; if (f) f(); };
  const sleep = ms => new Promise(r => { const id = ++wid; cbs[id] = r; wk.postMessage({ id, ms }); });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const br = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const api = async body => { const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || ('HTTP ' + r.status)); return j; };

  // ── painel ────────────────────────────────────────────────────
  const P = document.createElement('div');
  P.style.cssText = 'position:fixed;right:16px;bottom:16px;width:420px;max-height:70vh;display:flex;flex-direction:column;background:#fff;border:2px solid #047857;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.25);z-index:2147483000;font:13px Arial,Helvetica,sans-serif;color:#1e293b';
  P.innerHTML = `<div style="background:#047857;color:#fff;padding:8px 12px;font-weight:700;display:flex;justify-content:space-between;align-items:center">
      <span>Lote NSP — executor</span><span><small style="opacity:.8;font-weight:400">${VERSAO}</small> <a href="#" id="nspx-x" style="color:#fff;text-decoration:none;margin-left:8px">✕</a></span></div>
    <div style="padding:10px 12px" id="nspx-topo">
      <div style="margin-bottom:6px">Cole o <b>código do lote</b> (Portal → Financeiro → Correção em lote):</div>
      <div style="display:flex;gap:6px"><input id="nspx-cod" style="flex:1;padding:6px;border:1px solid #cbd5e1;border-radius:6px;font-family:monospace" autocomplete="off">
      <button id="nspx-abrir" style="padding:6px 10px;border:0;border-radius:6px;background:#047857;color:#fff;cursor:pointer">Abrir</button></div></div>
    <div id="nspx-info" style="padding:0 12px"></div>
    <div id="nspx-log" style="overflow:auto;padding:6px 12px 10px;flex:1;font-size:12px"></div>`;
  document.body.appendChild(P);
  const $ = id => P.querySelector('#' + id);
  const log = (html, cor) => { const d = document.createElement('div'); d.style.cssText = 'padding:3px 0;border-top:1px solid #f1f5f9' + (cor ? ';color:' + cor : ''); d.innerHTML = html; $('nspx-log').prepend(d); };
  $('nspx-x').onclick = e => { e.preventDefault(); if (S.rodando && !confirm('O lote está rodando. Parar e fechar?')) return; S.parar = true; P.style.display = 'none'; };

  const S = { codigo: '', lote: null, itens: [], rodando: false, parar: false, n: { ok: 0, erro: 0, pulado: 0 } };
  // o que o item vai gravar, em português (aparece antes e depois de cada gravação, para quem roda conferir no Imoview)
  function titulo(tipo, it) {
    const a = it.antes || {}, d = it.depois || {};
    // de onde veio no Guess (contrato e, no boleto, o nº do título) e qual movimento do Imoview — para conferir nas duas telas
    const g = d.guess || (String(d.chave || '').match(/^G(\d+)/) || [])[1];
    const orig = [g ? `Guess contr. ${esc(g)}` : '', d.documento ? `título ${esc(d.documento)}` : '', a.movimento ? `Imoview mov. ${esc(a.movimento)}` : ''].filter(Boolean).join(' · ');
    const fim = orig ? `<br><span style="padding-left:18px;color:#64748b">${orig}</span>` : '';
    if (tipo === 'baixa_repasse') return `repasse ao proprietário cód. ${esc(a.cliente)} · boleto venc. ${br(a.vencimento)} · ${fmt(+d.valor_pago)} · pago no Guess em ${br(d.data)}${fim}`;
    if (tipo === 'baixa_boleto') return `boleto do inquilino venc. ${br(a.vencimento)} · pago ${fmt(+d.valor_pago)} em ${br(d.data)}${+d.juros ? ' (juros ' + fmt(+d.juros) + ')' : ''}${fim}`;
    if (tipo === 'reajuste_data') return `próximo reajuste ${br(a.data_proximo_reajuste)} → ${br(d.data_proximo_reajuste)}`;
    if (tipo === 'cancelar_contrato') return 'cancelar o contrato (só locação)';
    return '';
  }
  const linkContrato = c => `<a href="/ContratoAluguel/Detalhes/${encodeURIComponent(c)}" target="_blank" style="color:inherit;font-weight:700">contrato ${esc(c)}</a>`;
  window.NSPX = { mostrar: () => { P.style.display = 'flex'; } };

  $('nspx-abrir').onclick = async () => {
    const c = $('nspx-cod').value.trim().toLowerCase();
    if (!/^[0-9a-f]{36}$/.test(c)) { log('Código inválido (são 36 letras e números).', '#b91c1c'); return; }
    try {
      const j = await api({ acao: 'abrir', codigo: c });
      if (!H[j.lote.tipo]) { log('Este executor não sabe fazer o tipo "' + esc(j.lote.tipo) + '". Recarregue a página do Imoview e clique de novo no favorito.', '#b91c1c'); return; }
      S.codigo = c; S.lote = j.lote; S.itens = j.itens;
      $('nspx-info').innerHTML = `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:8px;margin-bottom:6px">
          <b>Lote ${j.lote.id}</b> · ${esc(j.lote.titulo || j.lote.tipo)}<br>Aprovado por ${esc(j.lote.aprovado_por || '—')} · <b>${j.itens.length}</b> item(ns) a gravar</div>
        <div style="display:flex;gap:6px;margin-bottom:6px"><button id="nspx-um" style="padding:6px 10px;border:1px solid #047857;border-radius:6px;background:#fff;color:#047857;cursor:pointer">Gravar só o 1º (teste)</button>
          <button id="nspx-todos" style="padding:6px 10px;border:0;border-radius:6px;background:#047857;color:#fff;cursor:pointer">Gravar todos</button>
          <button id="nspx-parar" style="padding:6px 10px;border:1px solid #b91c1c;border-radius:6px;background:#fff;color:#b91c1c;cursor:pointer;display:none">Parar</button></div>
        <div id="nspx-prog" style="font-size:12px;color:#475569"></div>
        ${j.itens.length ? `<div style="font-size:12px;color:#475569;margin:4px 0 6px"><b>Próximos:</b>${j.itens.slice(0, 5).map(it => `<div>• ${linkContrato(it.contrato)} — ${titulo(j.lote.tipo, it)}</div>`).join('')}${j.itens.length > 5 ? `<div>… e mais ${j.itens.length - 5}</div>` : ''}</div>` : ''}`;
      $('nspx-topo').style.display = 'none';
      $('nspx-um').onclick = () => rodar(1);
      $('nspx-todos').onclick = () => { if (confirm(`Gravar ${S.itens.length} item(ns) no Imoview agora?`)) rodar(Infinity); };
      $('nspx-parar').onclick = () => { S.parar = true; log('Parando depois do item atual…', '#b45309'); };
      if (!j.itens.length) log('Nada pendente neste lote.', '#475569');
    } catch (e) { log('Não abriu: ' + esc(e.message), '#b91c1c'); }
  };

  async function rodar(max) {
    if (S.rodando) return; S.rodando = true; S.parar = false;
    $('nspx-um').disabled = $('nspx-todos').disabled = true; $('nspx-parar').style.display = '';
    let feitos = 0;
    while (S.itens.length && feitos < max && !S.parar) {
      const it = S.itens[0];
      $('nspx-prog').innerHTML = `Gravando ${linkContrato(it.contrato)} — ${titulo(S.lote.tipo, it)}… (${S.n.ok} ok · ${S.n.pulado} pulados · ${S.n.erro} erros · faltam ${S.itens.length})`;
      let res;
      try { res = await H[S.lote.tipo](it); }
      catch (e) {
        if (/sess[aã]o/i.test(e.message)) { log('⛔ ' + esc(e.message) + ' — entre de novo no Imoview, clique no favorito e cole o mesmo código para continuar.', '#b91c1c'); break; }
        res = { situacao: 'erro', mensagem: e.message };
      }
      try { await api({ acao: 'resultado', codigo: S.codigo, item: it.id, situacao: res.situacao, mensagem: res.mensagem || '' }); }
      catch (e) { log('⛔ Gravou no Imoview mas não consegui avisar o portal (' + esc(e.message) + '). Parei para não perder o controle. Contrato ' + it.contrato + ': ' + esc(res.situacao), '#b91c1c'); break; }
      S.itens.shift(); S.n[res.situacao]++; feitos++;
      log(`${res.situacao === 'ok' ? '✅' : res.situacao === 'pulado' ? '⏭️' : '❌'} ${linkContrato(it.contrato)} — ${titulo(S.lote.tipo, it)}<br><span style="padding-left:18px;display:inline-block">${res.situacao === 'ok' ? 'Gravado' : res.situacao === 'pulado' ? 'Pulado (nada gravado)' : 'Erro'}: ${esc(res.mensagem || '')}</span>`, res.situacao === 'erro' ? '#b91c1c' : res.situacao === 'pulado' ? '#b45309' : '#047857');
      await sleep(700);
    }
    S.rodando = false; $('nspx-parar').style.display = 'none'; $('nspx-um').disabled = $('nspx-todos').disabled = false;
    $('nspx-prog').textContent = `${S.n.ok} ok · ${S.n.pulado} pulados · ${S.n.erro} erros · faltam ${S.itens.length}`;
    try { const f = await api({ acao: 'fim', codigo: S.codigo, executado_por: quem() }); if (f.concluido) { log('🏁 Lote concluído. O resultado já está no portal; o Imoview confirma na próxima atualização do Financeiro.', '#047857'); $('nspx-um').disabled = $('nspx-todos').disabled = true; } }
    catch (e) { log('Aviso: não consegui fechar o lote no portal (' + esc(e.message) + ').', '#b45309'); }
  }
  const quem = () => { const e = document.querySelector('.username, .user-name, #nomeUsuarioLogado, .dropdown-user .text, .hidden-xs.ng-binding'); return (e && e.textContent.trim().slice(0, 80)) || 'aba do Imoview'; };

  // ── ferramentas da tela do Imoview ────────────────────────────
  // abre a página do contrato num iframe escondido (mesmo endereço, mesma sessão) e espera o que precisa aparecer
  function frame(url) {
    return new Promise((res, rej) => {
      let f = document.getElementById('nspx-frame'); if (f) f.remove();
      f = document.createElement('iframe'); f.id = 'nspx-frame'; f.style.cssText = 'width:1200px;height:800px;position:fixed;left:-3000px;top:0';
      const t = setTimeout(() => rej(new Error('a página do contrato não carregou')), 30000);
      f.onload = () => { clearTimeout(t); res(f); }; f.src = url; document.body.appendChild(f);
    });
  }
  async function esperar(fn, ms, erro) { for (let i = 0; i < ms / 250; i++) { const v = fn(); if (v) return v; await sleep(250); } throw new Error(erro); }
  const logado = f => !/login|acesso|entrar/i.test(f.contentWindow.location.pathname);

  // ── movimentos (mesmas chamadas da tela "Movimento" do Imoview) ──
  const brv = v => (Math.round(Math.abs(v) * 100 + 1e-6) / 100).toFixed(2).replace('.', ',');
  const fmt = v => 'R$ ' + brv(v);
  async function getJ(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (/LogOn|login/i.test(r.url)) throw new Error('sessão do Imoview caiu');
    try { return await r.json(); } catch (e) { throw new Error('sessão do Imoview caiu (resposta não é JSON)'); }
  }
  function post(url, body) {
    const jq = window.jQuery || window.$; if (!jq || !jq.ajax) return Promise.reject(new Error('jQuery da tela não encontrado'));
    return new Promise((res, rej) => jq.ajax({ url: '/' + url, type: 'POST', data: JSON.stringify(body), contentType: 'application/json; charset=utf-8', dataType: 'text',
      success: t => { if (/<!DOCTYPE|<html/i.test(String(t).slice(0, 200)) || /Fa.a login/i.test(t)) return rej(new Error('sessão do Imoview caiu'));
        let r; try { r = t ? JSON.parse(t) : null; } catch (e) { r = t; }
        if (typeof r === 'string' && /^\s*ATEN/i.test(r)) return rej(new Error('Imoview: ' + r.slice(0, 200))); res(r); },
      error: x => rej(new Error(url + ' ' + x.status + ' ' + String(x.responseText || '').replace(/<[^>]+>/g, ' ').slice(0, 200))) }));
  }
  // cobranças EM ABERTO do locatário (OpcaoAnalitica=1) de um contrato
  const FILTRO = (c, op) => 'CodigoUnidade=0&CodigoContrato=' + c + '&SituacaoContrato=0&RepasseBloqueado=0&Periodo=0&TipoMovimento=0&Modulo=2&FormaQuitacao=0&CodigoConta=0&FormaRecebimento=0&FormaRepasse=0&PeriodoRecebidoEm=0&PeriodoRepasseEm=0&AluguelGarantido=0&StatusContrato=0&ConsiderarAtrasados=false&PadraoContrato=0&OpcaoQuitacao=0&OpcaoMovimentoContaExtra=0&SomenteTaxasRecebidas=false&CodigoContaRecebido=0&FormaGarantiaContrato=0&CodigoResponsavelContrato=0&TipoLocatario=0&TipoContaRepasse=0&TipoLocador=0&SituacaoMovimento=1&CodigoCarteiraBoleto=0&CodigoCarteiraTransferencia=0&CodigoBarras=0&OpcaoAnalitica=' + (op || 1) + '&Ordenacao=5';
  // resposta do Imoview em texto curto (para o erro dizer o motivo: permissão, conta, valor…)
  const respImoview = r => { if (r == null || r === '') return '(vazia)'; const s = typeof r === 'string' ? r : JSON.stringify(r); return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 220); };
  // op 1 = locatário (TipoEnvolvido 1) · op 6 = repasses aos locadores (TipoEnvolvido 2, mesmo CodigoMovimento da cobrança)
  async function abertos(c, op) {
    let all = [];
    for (let p = 1; p < 20; p++) { const j = await getJ('/Movimento/CarregarRegistros?' + FILTRO(c, op) + '&Pagina=' + p); const L = (j && j.Lista) || [];
      all = all.concat(L); if (!L.length || all.length >= (j.TotalRegistros || 0)) break; }
    return all.filter(x => String(x.CodigoContrato || c) === String(c));
  }
  const abertosLocatario = async c => (await abertos(c, 1)).filter(x => x.TipoEnvolvido == 1);

  const temAcao = async (contrato, tipo) => {
    const r = await fetch('/ContratoAluguel/Detalhes/' + contrato, { credentials: 'same-origin' });
    if (/LogOn|login/i.test(r.url)) throw new Error('sessão do Imoview caiu');
    const d = new DOMParser().parseFromString(await r.text(), 'text/html');
    return [...d.querySelectorAll('[data-tipo]')].some(a => a.getAttribute('data-tipo') === tipo);
  };

  // ── tipos de correção ─────────────────────────────────────────
  const H = {
    // Cancelar contrato (mesma chamada do botão "Cancelar" da tela: POST ContratoAluguel/Cancelar?codigo=&motivo=). Só se o contrato
    // ainda tem a ação "Cancelar" (está ativo). Relê o contrato e informa as cobranças do locatário em aberto antes e depois.
    async cancelar_contrato(it) {
      const jq = window.jQuery || window.$; if (!jq || !jq.ajax) throw new Error('jQuery da tela não encontrado');
      if (!(await temAcao(it.contrato, 'cancelar'))) return { situacao: 'pulado', mensagem: 'contrato sem a ação "Cancelar" (não está ativo?); nada gravado' };
      const antes = (await abertosLocatario(it.contrato)).length;
      await new Promise((res, rej) => jq.ajax({ url: '/ContratoAluguel/Cancelar?codigo=' + encodeURIComponent(it.contrato) + '&motivo=' + encodeURIComponent(it.motivo || 'Contrato sem administração'),
        dataType: 'text', type: 'POST', contentType: 'application/json; charset=utf-8', processData: false, cache: false,
        success: x => (/<!DOCTYPE|<html/i.test(String(x).slice(0, 200)) ? rej(new Error('sessão do Imoview caiu')) : res(x)),
        error: x => rej(new Error('Imoview recusou: ' + String((x && x.responseText) || (x && x.status) || '').replace(/<[^>]+>/g, ' ').slice(0, 200))) }));
      if (await temAcao(it.contrato, 'cancelar')) return { situacao: 'erro', mensagem: 'mandei cancelar, mas o contrato continua ativo' };
      const depois = (await abertosLocatario(it.contrato)).length;
      return { situacao: 'ok', mensagem: `cancelado · cobranças do locatário em aberto: ${antes} antes → ${depois} depois` };
    },
    // Baixa de repasse pela planilha "Pagamentos PP" do Guess: só se a cobrança do locatário daquele vencimento JÁ estiver quitada no Imoview;
    // acha o repasse em aberto do locador (mesmo cliente e vencimento), confere valor = Guess e quita (forma 7, conta 2, data do pagamento;
    // sem conta de repasse no Imoview: forma 2 Dinheiro + observação — 04/12/2026).
    async baixa_repasse(it) {
      const a = it.antes || {}, d = it.depois || {}, venc = br(a.vencimento), dataQ = br(d.data), valor = +d.valor_pago;
      if (!venc || !dataQ || !(valor > 0) || !a.cliente) return { situacao: 'erro', mensagem: 'item incompleto' };
      if ((await abertosLocatario(it.contrato)).some(x => x.DataVencimento === venc)) return { situacao: 'pulado', mensagem: `o boleto do locatário de ${venc} ainda está em aberto no Imoview; baixe o boleto antes` };
      const doMes = async () => (await abertos(it.contrato, 6)).filter(x => x.TipoEnvolvido == 2 && String(x.CodigoCliente) === String(a.cliente) && (x.DataVencimento === venc || String(x.CodigoMovimento) === String(a.movimento)));
      let r = await doMes();
      if (r.length > 1) r = r.filter(x => String(x.CodigoMovimento) === String(a.movimento));
      if (!r.length) return { situacao: 'pulado', mensagem: `repasse de ${venc} não está em aberto no Imoview (já pago?)` };
      if (r.length > 1) return { situacao: 'pulado', mensagem: `mais de um repasse em aberto de ${venc} para este proprietário` };
      const rp = r[0];
      if (!(rp.Valor < 0)) return { situacao: 'pulado', mensagem: 'repasse com saldo devedor do proprietário; nada gravado' };
      if (Math.abs(-rp.Valor - valor) > 0.02) return { situacao: 'pulado', mensagem: `repasse no Imoview ${fmt(-rp.Valor)} ≠ Guess ${fmt(valor)}; nada gravado` };
      // Transf./dep. (7): a tela do Imoview manda a conta bancária do proprietário (acertoContasFunctions.js); sem ela o Quitar não grava
      // 04/12/2026 (Rodrigo): sem conta de repasse cadastrada, NÃO pula — o repasse já foi pago pelo Guess e a baixa só registra o fato.
      // Quita como Dinheiro (forma 2: a tela do Imoview não pede conta bancária nessa forma — acertoContasFunctions, transBox false)
      // e anota a origem em Informações complementares. Nenhuma das duas formas gera remessa/TED.
      const contaCli = rp.CodigoContaBancariaRepasse, semConta = !(contaCli > 0);
      const respQ = await post('Movimento/Quitar', { DataQuitacao: dataQ, Movimentos: [{ CodigoMovimento: String(rp.CodigoMovimento), CodigoCliente: String(rp.CodigoCliente), TipoEnvolvido: '2' }],
        Quitacoes: [{ FormaQuitacao: semConta ? '2' : '7', ValorQuitacao: brv(-rp.Valor),   // o valor do Imoview (confere com o Guess até R$ 0,02 acima)
          CodigoContaQuitacao: '2', CodigoContaBancariaClienteQuitacao: semConta ? null : String(contaCli), ChequeBancoQuitacao: null, ChequeNumeroAgenciaQuitacao: null,
          ChequeNumeroContaQuitacao: null, ChequeNumeroQuitacao: null, NumeroParcelasQuitacao: null,
          InformacoesComplementaresQuitacao: semConta ? `Pago pelo Guess em ${dataQ} (conta de repasse não cadastrada no Imoview)` : null }], QuitacaoManualComCancelamento: false });
      if ((await doMes()).some(x => String(x.CodigoMovimento) === String(rp.CodigoMovimento) && String(x.CodigoCliente) === String(rp.CodigoCliente)))
        return { situacao: 'erro', mensagem: `mandei quitar, mas o repasse continua em aberto · resposta do Imoview: ${respImoview(respQ)}` };
      return { situacao: 'ok', mensagem: `repasse de ${venc}: quitado ${fmt(-rp.Valor)} em ${dataQ}${semConta ? ' (forma Dinheiro: proprietário sem conta de repasse no Imoview)' : ''}` };
    },
    // Baixa de boleto pelo retorno do banco: acha a cobrança EM ABERTO do locatário com o vencimento do boleto, confere que o valor do mês
    // (sem multa/juros/correção) = valor do boleto, zera os encargos (ou põe os juros cobrados pelo banco), confere total = valor pago e
    // quita (forma Boleto, conta 2, data do crédito). Relê para confirmar que saiu de "em aberto". O repasse não é mexido.
    async baixa_boleto(it) {
      const a = it.antes || {}, d = it.depois || {}, venc = br(a.vencimento), dataQ = br(d.data), pago = +d.valor_pago, juros = Math.max(0, +(d.juros || 0));
      if (!venc || !dataQ || !(pago > 0) || !(+a.base > 0)) return { situacao: 'erro', mensagem: 'item incompleto' };
      const doMes = async () => (await abertosLocatario(it.contrato)).filter(x => x.DataVencimento === venc);
      let r = await doMes();
      if (!r.length) return { situacao: 'pulado', mensagem: `nenhuma cobrança em aberto com vencimento ${venc} (já baixada?)` };
      if (r.length > 1) { r = r.filter(x => String(x.CodigoMovimento) === String(a.movimento)); if (r.length !== 1) return { situacao: 'pulado', mensagem: `mais de uma cobrança em aberto com vencimento ${venc}` }; }
      let mv = r[0];
      const acr = (await getJ('/Movimento/RetornarAcrescimos/' + mv.CodigoMovimento)) || [];
      const enc = acr.reduce((s, x) => s + (+x.Multa || 0) + (+x.Juros || 0) + (+x.Correcao || 0) + (+x.Honorarios || 0), 0), base = +(mv.Valor - enc).toFixed(2);
      if (Math.abs(base - +a.base) > 0.02) return { situacao: 'pulado', mensagem: `valor do mês no Imoview ${fmt(base)} ≠ boleto ${fmt(a.base)}; nada gravado` };
      const jurosHoje = acr.reduce((s, x) => s + (+x.Juros || 0), 0);
      if (acr.some(x => +x.Multa || +x.Correcao || +x.Honorarios) || Math.abs(jurosHoje - juros) > 0.005) {
        if (!acr.length) return { situacao: 'pulado', mensagem: 'pago com juros, mas a cobrança não tem linha para lançar; nada gravado' };
        let pos = acr.findIndex(x => /^Aluguel/i.test(x.Historico || '')); if (pos < 0) pos = 0;
        await post('Movimento/AlterarAcrescimos', { codigoMovimento: mv.CodigoMovimento, codigoCliente: mv.CodigoCliente, codigoUsuarioAutenticado: '', motivo: it.motivo || 'Baixa pelo retorno do banco',
          acrescimos: acr.map((x, k) => ({ CodigoDetalhe: x.CodigoDetalhe, Correcao: 0, Juros: k === pos ? juros : 0, Multa: 0, Honorarios: 0 })) });
        mv = (await doMes()).find(x => String(x.CodigoMovimento) === String(mv.CodigoMovimento));
        if (!mv) throw new Error('a cobrança sumiu da lista depois de acertar os encargos');
      }
      if (Math.abs(mv.Valor - pago) > 0.02) return { situacao: 'erro', mensagem: `encargos acertados, mas o total ficou ${fmt(mv.Valor)} (pago ${fmt(pago)}); NÃO quitado` };
      const respQ = await post('Movimento/Quitar', { DataQuitacao: dataQ, Movimentos: [{ CodigoMovimento: String(mv.CodigoMovimento), CodigoCliente: String(mv.CodigoCliente), TipoEnvolvido: '1' }],
        Quitacoes: [{ FormaQuitacao: '1', ValorQuitacao: brv(pago), CodigoContaQuitacao: '2', CodigoContaBancariaClienteQuitacao: null, ChequeBancoQuitacao: null, ChequeNumeroAgenciaQuitacao: null,
          ChequeNumeroContaQuitacao: null, ChequeNumeroQuitacao: null, NumeroParcelasQuitacao: null, InformacoesComplementaresQuitacao: null }], QuitacaoManualComCancelamento: false });
      if ((await doMes()).some(x => String(x.CodigoMovimento) === String(mv.CodigoMovimento))) return { situacao: 'erro', mensagem: `mandei quitar, mas a cobrança continua em aberto · resposta do Imoview: ${respImoview(respQ)}` };
      return { situacao: 'ok', mensagem: `venc. ${venc}: quitado ${fmt(pago)} em ${dataQ}${enc ? ` (encargos do Imoview ${fmt(enc)} → ${juros ? 'juros ' + fmt(juros) : 'zerados'})` : ''}` };
    },
    // Data do próximo reajuste: Ações → "Alterar datas" → troca SÓ a data do próximo reajuste (os demais campos vão como a tela trouxe).
    async reajuste_data(it) {
      const de = br(it.antes.data_proximo_reajuste), para = br(it.depois.data_proximo_reajuste);
      if (!para) return { situacao: 'erro', mensagem: 'item sem a data nova' };
      const f = await frame('/ContratoAluguel/Detalhes/' + it.contrato);
      if (!logado(f)) throw new Error('sessão do Imoview caiu');
      const w = f.contentWindow, d = f.contentDocument;
      const acao = await esperar(() => [...d.querySelectorAll('a.acao, [data-tipo="alterarDatas"]')].find(a => a.getAttribute('data-tipo') === 'alterarDatas' || a.textContent.trim() === 'Alterar datas'), 15000, 'contrato sem a ação "Alterar datas" (rescindido ou sem permissão?)')
        .catch(e => ({ _pula: e.message }));
      if (acao._pula) return { situacao: 'pulado', mensagem: acao._pula };
      acao.click();
      const campo = await esperar(() => d.querySelector(".modal.in [name='ContratoAluguel.DataProximoReajusteContrato']"), 10000, 'a janela "Alterar datas" não abriu');
      const atual = String(campo.value || '').trim();
      if (atual === para) return { situacao: 'pulado', mensagem: 'já estava com ' + para };
      if (de && atual !== de) return { situacao: 'pulado', mensagem: `no Imoview está ${atual || 'vazio'} (o lote esperava ${de}); nada gravado` };
      const jq = w.jQuery || w.$; if (!jq || !jq.ajax) throw new Error('jQuery da tela não encontrado');
      jq(campo).val(para);
      const mot = d.querySelector('.modal.in #motivoContrato'); if (mot) jq(mot).val(it.motivo || 'Correção em lote do portal NSP');
      // a tela monta o pedido; seguro o envio para conferir que só a data do reajuste mudou
      const orig = jq.ajax; let pedido = null;
      jq.ajax = function (o) { if (o && /ContratoAluguel\/AlterarDatas/i.test(o.url || '')) { pedido = o; return { done() { return this; }, fail() { return this; }, always() { return this; } }; } return orig.apply(this, arguments); };
      try {
        const btn = d.querySelector('.modal.in #alterarDatasContrato'); if (!btn) throw new Error('botão Salvar não encontrado');
        btn.click();
        await esperar(() => pedido, 5000, 'a tela não aceitou salvar (campo obrigatório vazio?)');
      } finally { jq.ajax = orig; }
      let obj; try { obj = JSON.parse(pedido.data).objModel; } catch (e) { throw new Error('não consegui ler o pedido da tela'); }
      if (String(obj.CodigoContrato) !== String(it.contrato)) throw new Error('pedido de outro contrato (' + obj.CodigoContrato + ')');
      if (obj.DataProximoReajuste !== para) throw new Error('a tela mudou a data para ' + obj.DataProximoReajuste);
      await new Promise((res, rej) => orig.call(jq, Object.assign({}, pedido, { success: res, error: x => rej(new Error('Imoview recusou: ' + String((x && x.responseText) || (x && x.status) || '').replace(/<[^>]+>/g, ' ').slice(0, 200))) })));
      // confere relendo o contrato
      try {
        const h = await fetch('/ContratoAluguel/Alterar/' + it.contrato, { credentials: 'same-origin' }).then(r => r.text());
        const lab = new DOMParser().parseFromString(h, 'text/html').getElementById('proximoReajusteLabel');
        const v = lab ? (lab.value !== undefined && lab.tagName === 'INPUT' ? lab.value : lab.textContent).trim() : '';
        if (v && v !== para) return { situacao: 'erro', mensagem: `gravou, mas o Imoview mostra ${v}` };
        return { situacao: 'ok', mensagem: `${atual} → ${para}${v ? ' (conferido)' : ''}` };
      } catch (e) { return { situacao: 'ok', mensagem: `${atual} → ${para}` }; }
    },
  };
  log('Pronto. Cole o código do lote e clique em Abrir.', '#475569');
})();
