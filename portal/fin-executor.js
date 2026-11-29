// Executor de LOTES do financeiro (29/11/2026 — fase 3). Roda DENTRO da aba do Imoview (app.imoview.com.br), na sessão de quem
// aprovou o lote, carregado pelo favorito "Executar lote NSP" (Financeiro → Correção em lote → Como executar).
// Pede o CÓDIGO do lote (gerado na aprovação), busca os itens na função falcaovaz financeiro-lote e grava um a um pela própria
// tela do Imoview — o mesmo caminho que a pessoa faria à mão. Antes de gravar, confere que o Imoview ainda está como o portal viu
// (se mudou, PULA e avisa). Nada é gravado sem conferir; a sessão é a do Imoview aberto (o executor não pede nem vê senha).
// Tipos: reajuste_data (Ações → Alterar datas → só a data do próximo reajuste).
(function () {
  'use strict';
  if (window.NSPX) { window.NSPX.mostrar(); return; }
  const TESTE = location.hostname === 'localhost';   // só para o teste local do executor
  if (!TESTE && !/(^|\.)imoview\.com\.br$/.test(location.hostname)) { alert('Abra o Imoview (app.imoview.com.br), entre com o seu usuário e clique de novo no favorito.'); return; }
  const FN = TESTE ? '/fn' : 'https://falcaovaz.netlify.app/.netlify/functions/financeiro-lote';
  const VERSAO = '2026-11-29a';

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
        <div id="nspx-prog" style="font-size:12px;color:#475569"></div>`;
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
      $('nspx-prog').textContent = `Gravando contrato ${it.contrato}… (${S.n.ok} ok · ${S.n.pulado} pulados · ${S.n.erro} erros · faltam ${S.itens.length})`;
      let res;
      try { res = await H[S.lote.tipo](it); }
      catch (e) {
        if (/sess[aã]o/i.test(e.message)) { log('⛔ ' + esc(e.message) + ' — entre de novo no Imoview, clique no favorito e cole o mesmo código para continuar.', '#b91c1c'); break; }
        res = { situacao: 'erro', mensagem: e.message };
      }
      try { await api({ acao: 'resultado', codigo: S.codigo, item: it.id, situacao: res.situacao, mensagem: res.mensagem || '' }); }
      catch (e) { log('⛔ Gravou no Imoview mas não consegui avisar o portal (' + esc(e.message) + '). Parei para não perder o controle. Contrato ' + it.contrato + ': ' + esc(res.situacao), '#b91c1c'); break; }
      S.itens.shift(); S.n[res.situacao]++; feitos++;
      log(`${res.situacao === 'ok' ? '✅' : res.situacao === 'pulado' ? '⏭️' : '❌'} <b>${it.contrato}</b> ${esc(res.mensagem || '')}`, res.situacao === 'erro' ? '#b91c1c' : res.situacao === 'pulado' ? '#b45309' : '#047857');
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

  // ── tipos de correção ─────────────────────────────────────────
  const H = {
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
