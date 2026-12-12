
// Carrega os líderes do usuário (perfil corretor) antes de montar a tela
function initApp(){
  if (typeof carregarLideresDoUsuario === 'function' && _LIDERES_DO_USUARIO === null) {
    carregarLideresDoUsuario().finally(_initAppTela); return;
  }
  _initAppTela();
}
function _initAppTela(){
  const ini=CUR.nome.split(' ').slice(0,2).map(n=>n[0]).join('');
  document.getElementById('sbav').textContent=ini;
  document.getElementById('sbav').style.background=CUR.cor_avatar||'#1E2D4A';
  document.getElementById('sbn').textContent=CUR.nome.split(' ')[0];
  document.getElementById('sbd').textContent=CUR.dept||'';
  document.getElementById('tbch').textContent=CUR.nome;
  document.getElementById('h-nome').textContent=CUR.nome.split(' ')[0];
  document.getElementById('h-data').textContent=new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  // Pessoal de Vendas (gerentes + assistentes) tambem tem acesso a chamados
  // internos. Representantes puros NAO — so veem o Forum dentro de Vendas.
  const ehRepPuro = (typeof ehRepresentantePuro === 'function') && ehRepresentantePuro();
  const vendasTbm = (typeof podeAcessarVendas === 'function') && podeAcessarVendas() && !ehRepPuro;
  const podeCal = ((typeof podeAcessarCalendar === 'function') ? podeAcessarCalendar() : !!CUR.acesso_calendar) && !ehRepPuro;
  ['jur','int','cal'].forEach(k=>{
    const has=k==='jur'?CUR.acesso_juridico
            : k==='int'?(CUR.acesso_interno || vendasTbm)
            : podeCal;
    document.getElementById('t-'+k).classList.toggle('off',!has);
  });
  // Gestao: lideres/admin (modulo completo) ou colaboradores de avaliacao (so feedback)
  const tGes = document.getElementById('t-ges');
  if (tGes) tGes.classList.toggle('off', !(typeof podeAcessarGestao === 'function' && podeAcessarGestao()));
  // Gestao de Vendas: gerentes + assistentes + admin
  const tAvl = document.getElementById('t-avl');
  if (tAvl) tAvl.classList.toggle('off', false);   // Avaliação: todo usuário logado, inclusive representantes do fórum (01/10/2026)
  const tCob = document.getElementById('t-cob');   // Cobrança: financeiro, jurídico e administrativo (25/11/2026)
  if (tCob) tCob.classList.toggle('off', !(typeof podeAcessarCobranca === 'function' && podeAcessarCobranca()));
  const tFin = document.getElementById('t-fin');   // Financeiro: admin, Nogueira e o time dele (28/11/2026)
  if (tFin) tFin.classList.toggle('off', !(typeof podeAcessarFinanceiro === 'function' && podeAcessarFinanceiro()));
  if (typeof verificarAcessoFinanceiro === 'function') verificarAcessoFinanceiro().then(ok => {
    if (tFin) tFin.classList.toggle('off', !ok);
    if (document.getElementById('pgrid')) renderHome();
  });
  const tAcv = document.getElementById('t-acv');
  if (tAcv) tAcv.classList.toggle('off', !(typeof podeAcessarAcervo === 'function' && podeAcessarAcervo()));
  if (typeof verificarAcessoAcervo === 'function') verificarAcessoAcervo().then(ok => {
    if (tAcv) tAcv.classList.toggle('off', !ok);
    if (document.getElementById('pgrid')) renderHome();
  });
  const tVnd = document.getElementById('t-vnd');
  if (tVnd) tVnd.classList.toggle('off', !(typeof podeAcessarVendas === 'function' && (podeAcessarVendas() || (typeof ehParticipantePiloto==='function' && ehParticipantePiloto()))));
  // Perfil corretor: só Avaliação, feedback do líder, Regras de Vendas e (representante) Fórum
  const ehCor = (typeof ehCorretor === 'function') && ehCorretor();
  if (ehCor) {
    ['jur','int','cal','acv'].forEach(k=>{ const el=document.getElementById('t-'+k); if(el) el.classList.add('off'); });
    if (tVnd) tVnd.classList.toggle('off', !(typeof podeAcessarForumVendas === 'function' && podeAcessarForumVendas()));
  }

  // Corretor da Área do Corretor do site: só a Avaliação (sem tela inicial nem outros módulos) — 14/10/2026
  if (typeof ehSoAvaliacao === 'function' && ehSoAvaliacao()) {
    ['jur','int','cal','ges','reg','vnd','acv','home'].forEach(k=>{ const el=document.getElementById('t-'+k); if(el) el.style.display='none'; });
    if (typeof resolverIcones === 'function') resolverIcones();
    setMod('avaliacao');
    return;
  }

  // Cibele (telefonista): vai direto para abertura de chamado
  if(CUR.dept==='Telefonista'){
    setMod('interno');
    // Após carregar o módulo, abre direto o modal de novo chamado
    setTimeout(()=>openM('m-man'), 400);
    return;
  }

  // Fotógrafo: vai direto pra agenda dele
  if (typeof ehFotografo === 'function' && ehFotografo()) {
    setMod('vendas');
    setTimeout(()=>goTo('vnd-fotografo'), 100);
    return;
  }

  // Corretor: abre direto na Avaliação (os outros módulos permitidos ficam na lateral e na tela inicial)
  if (ehCor) {
    renderHome();
    if (typeof resolverIcones === 'function') resolverIcones();
    setMod('avaliacao');
    return;
  }
  // Representante puro (corretor rep, nao gerente/admin/assistente):
  // vai direto pro Forum. Sem home, sem outros modulos.
  if (typeof ehRepresentantePuro === 'function' && ehRepresentantePuro()) {
    setMod('vendas');
    setTimeout(()=>goTo('vnd-forum'), 100);
    return;
  }

  renderHome();
  if (typeof resolverIcones === 'function') resolverIcones();
  if (typeof atualizarBadgeAvisos === 'function') atualizarBadgeAvisos();
  // Atualiza o badge a cada 5min
  setInterval(()=>{ if (typeof atualizarBadgeAvisos==='function') atualizarBadgeAvisos(); }, 5*60*1000);
}

function renderHome(){
  const podeGestao = (typeof podeAcessarGestao === 'function') && podeAcessarGestao();
  const soFeedback = (typeof ehColaboradorGestao === 'function') && ehColaboradorGestao();
  const ehRepPuro = (typeof ehRepresentantePuro === 'function') && ehRepresentantePuro();
  const ehCor = (typeof ehCorretor === 'function') && ehCorretor();
  const cards=[
    {id:'jur',tone:'blue',   ic:'scale',    ti:'Sistema Jurídico', ds:'Processos, prazos, petições IA, documentos extrajudiciais, financeiro e chamados.', ac:CUR.acesso_juridico && !ehRepPuro, mod:'juridico', fn:'abrirJuridico()'},
    {id:'int',tone:'emerald',ic:'building', ti:'Administração',   ds:'Manutenção predial, requisições internas e entrega de chaves.',                        ac:(!ehRepPuro && (CUR.acesso_interno || ((typeof podeAcessarVendas==='function') && podeAcessarVendas()))),  mod:'interno'},
    {id:'cal',tone:'purple', ic:'calendar', ti:'Calendar & Tarefas',ds:'Tarefas, agenda da equipe, horários livres e pauta das reuniões.',                  ac:!ehRepPuro && ((typeof podeAcessarCalendar==='function') ? podeAcessarCalendar() : CUR.acesso_calendar), mod:'calendar'},
    {id:'ges',tone:'amber',  ic:'users',    ti: soFeedback?'Avaliação & Feedback':'Gestão & Feedback', ds: soFeedback?'Avalie seu líder no trimestre.':'Liderados, avaliações trimestrais, metas e cálculo de bônus.', ac:podeGestao && !ehRepPuro, mod:'gestao'},
    {id:'reg',tone:'slate',  ic:'book',     ti:'Regras e Processos', ds:'Diretrizes padronizadas de Vendas, Locação, Financeiro e RH.',                      ac:!ehRepPuro,                 mod:'regras'},
    {id:'vnd',tone:'blue',   ic:'briefcase',ti:'Gestão de Vendas',   ds:'Seleção de imóveis, presença em atividades, cotas de anúncios e agenda do fotógrafo.', ac:(typeof podeAcessarVendas==='function') && (podeAcessarVendas() || (typeof ehParticipantePiloto==='function' && ehParticipantePiloto())), mod:'vendas'},
    {id:'avl',tone:'emerald',ic:'target',   ti:'Avaliação de Imóveis', ds:'Avaliação por endereço em minutos: mercado, ITBI, zoneamento, potencial de incorporação e dossiê em PDF.', ac:true, mod:'avaliacao'},
    {id:'fin',tone:'emerald',ic:'dollar',   ti:'Financeiro',         ds:'Imoview em uma tela: conferência antes da remessa, controles de repasse e cadastro, e ficha completa do contrato.', ac:(typeof podeAcessarFinanceiro==='function') && podeAcessarFinanceiro(), mod:'financeiro'},
    {id:'cob',tone:'amber',  ic:'dollar',   ti:'Cobrança',           ds:'Locatários inadimplentes em tempo real (Imoview), com o responsável pela cobrança: extrajudicial, judicial ou seguro fiança.', ac:(typeof podeAcessarCobranca==='function') && podeAcessarCobranca(), mod:'cobranca'},
    {id:'acv',tone:'slate',  ic:'archive',  ti:'Acervo',             ds:'Histórico dos sistemas antigos, só consulta: Nido (vendas e locação até 2026) e Guess (locação).', ac:(typeof podeAcessarAcervo==='function') && podeAcessarAcervo() && !ehRepPuro, mod:'acervo'}
  ];
  if (ehCor) {   // corretor: Avaliação, feedback do líder, Regras (só Vendas) e Fórum se for representante
    const ok = {avl:true, ges:podeGestao, reg:true, vnd:(typeof podeAcessarForumVendas==='function') && podeAcessarForumVendas()};
    cards.forEach(c => { c.ac = !!ok[c.id]; });
    const r = cards.find(c=>c.id==='reg'); if (r) r.ds = 'Diretrizes de Vendas.';
    const v = cards.find(c=>c.id==='vnd'); if (v) { v.ti = 'Fórum de Vendas'; v.ds = 'Fórum trimestral dos representantes das equipes.'; }
  }
  const ic = (typeof icon==='function') ? icon : (n=>n);
  document.getElementById('pgrid').innerHTML=cards.map(c=>`
    <div class="pc ${!c.ac?'lk':''}" data-tone="${c.tone}" onclick="${c.ac?(c.fn?c.fn:`setMod('${c.mod}')`):''}">
      <div class="pci">${ic(c.ic,32)}</div>
      <div class="pct">${c.ti}</div>
      <div class="pcd">${c.ds}</div>
      <div class="pcb">${c.ac?'Disponível':'Sem acesso'}</div>
    </div>`).join('');
}

// Botão "Início" do menu lateral: fecha o módulo aberto e volta aos cards
function voltarInicio(){
  if (typeof ehSoAvaliacao === 'function' && ehSoAvaliacao()) { setMod('avaliacao'); return; }
  ['jur','int','cal','ges','reg','vnd','acv','avl','cob'].forEach(k=>{ const el=document.getElementById('t-'+k); if(el) el.classList.remove('active'); });
  const nav=document.getElementById('nav'); if(nav) nav.innerHTML='';
  const tHome=document.getElementById('t-home'); if(tHome) tHome.classList.add('active');
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  const ph=document.getElementById('p-home'); if(ph) ph.classList.add('active');
  const tbt=document.getElementById('tbt'); if(tbt) tbt.textContent='Portal';
  if (typeof renderHome==='function') renderHome();
  if (window.innerWidth<=768 && typeof closeSB==='function') closeSB();
}
function setMod(mod){
  if (typeof ehSoAvaliacao === 'function' && ehSoAvaliacao() && mod !== 'avaliacao') return;   // corretor do site: só Avaliação
  // Corretor: só os módulos do perfil (prevalece sobre a regra de representante)
  const ehCorM = (typeof ehCorretor === 'function') && ehCorretor();
  if (ehCorM) {
    const vnd = (typeof podeAcessarForumVendas==='function') && podeAcessarForumVendas();
    if (!['avaliacao','gestao','regras'].includes(mod) && !(mod==='vendas' && vnd)) return;
  }
  // Representante puro so acessa Vendas (e dentro dela, so o Forum)
  const ehRepPuro = !ehCorM && (typeof ehRepresentantePuro === 'function') && ehRepresentantePuro();
  if (ehRepPuro && mod !== 'vendas' && mod !== 'avaliacao') return;   // representante do fórum também avalia
  if(mod==='juridico'&&!CUR.acesso_juridico)return;
  // Interno: tambem libera p/ pessoal de Vendas (chamados TI/Manutencao), mas nao rep puro
  if(mod==='interno' && !CUR.acesso_interno && !((typeof podeAcessarVendas==='function' && podeAcessarVendas()) && !ehRepPuro)) return;
  if(mod==='calendar'){
    const podeCal = (typeof podeAcessarCalendar==='function') ? podeAcessarCalendar() : !!CUR.acesso_calendar;
    if (!podeCal) return;
  }
  if(mod==='gestao'&&typeof podeAcessarGestao==='function'&&!podeAcessarGestao())return;
  const soPreanalise = mod==='vendas' && typeof podeAcessarVendas==='function' && !podeAcessarVendas() && typeof ehParticipantePiloto==='function' && ehParticipantePiloto();
  if(mod==='vendas'&&typeof podeAcessarVendas==='function'&&!podeAcessarVendas()&&!soPreanalise)return;
  if(mod==='acervo'&&typeof podeAcessarAcervo==='function'&&!podeAcessarAcervo())return;
  if(mod==='cobranca'&&!(typeof podeAcessarCobranca==='function'&&podeAcessarCobranca()))return;
  if(mod==='financeiro'&&!(typeof podeAcessarFinanceiro==='function'&&podeAcessarFinanceiro()))return;
  // regras: liberado para todos os usuarios autenticados
  const modAbreviada = {juridico:'jur', interno:'int', calendar:'cal', gestao:'ges', regras:'reg', vendas:'vnd', acervo:'acv', avaliacao:'avl', cobranca:'cob', financeiro:'fin'}[mod] || mod;
  ['jur','int','cal','ges','reg','vnd','acv','avl','cob','fin'].forEach(k=>{
    const el = document.getElementById('t-'+k);
    if(el) el.classList.remove('active');
  });
  const tabEl = document.getElementById('t-'+modAbreviada);
  if(tabEl) tabEl.classList.add('active');
  const itens = (mod==='gestao' && typeof menuGestaoItens==='function') ? menuGestaoItens()
              : (mod==='vendas' && typeof menuVendasItens==='function') ? menuVendasItens()
              : (MENUS[mod]||[]).filter(i=>!i.soAdmin || (typeof CUR!=='undefined' && CUR && CUR.admin))
                  .filter(i=> i.se!=='cobranca' || (typeof podeAcessarCobranca==='function' && podeAcessarCobranca()))
                  .filter(i=> i.se!=='lote' || (typeof podeCorrigirFinanceiroEmLote==='function' && podeCorrigirFinanceiroEmLote()))
                  .filter(i=> !(typeof ehCorretor==='function' && ehCorretor() && mod==='regras' && i.pg!=='reg-vendas'))
                  .filter(i=> mod!=='acervo' || typeof podeAcervoItem!=='function' || podeAcervoItem(i.pg));   // Nido x Guess (22/10)
  const nav=document.getElementById('nav');
  if(tabEl && nav && tabEl.nextElementSibling!==nav) tabEl.after(nav);   // páginas do módulo logo abaixo dele (menu vertical)
  const tHome=document.getElementById('t-home'); if(tHome) tHome.classList.remove('active');
  nav.innerHTML=itens.map(i=>`<div class="ni" onclick="goTo('${i.pg}')" id="n-${i.pg}"><span class="ic">${(typeof icon==='function'?icon(i.ic):'')||i.ic}</span><span>${i.lb}</span></div>`).join('');
  if(mod==='interno'){goTo('interno-home');}
  else if(mod==='regras'){goTo('regras-home');}
  else if(mod==='vendas'){goTo(soPreanalise ? 'vnd-preanalise' : 'vendas-home');}
  else{const first=itens[0];if(first)goTo(first.pg);}
  if (typeof resolverIcones === 'function') resolverIcones();
  if(window.innerWidth<=768)closeSB();
}

function goTo(pg){
  // Pré-análise (piloto): só os participantes do piloto
  if(pg==='vnd-preanalise' && !(typeof ehParticipantePiloto==='function' && ehParticipantePiloto())) pg='vendas-home';
  // Bússola NSP (em teste): a própria página confere a liberação (bussola_acesso / admin)
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.ni').forEach(n=>n.classList.remove('active'));
  // req-ti e req-manut compartilham a mesma pagina p-requisicoes com modo fixo
  const pgEfetivo = (pg==='req-ti'||pg==='req-manut') ? 'requisicoes' : pg;
  const p=document.getElementById('p-'+pgEfetivo);if(p)p.classList.add('active');
  const n=document.getElementById('n-'+pg);if(n)n.classList.add('active');
  document.getElementById('tbt').textContent=TITLES[pg]||pg;
  if(pg==='manutencao')loadMan();
  if(pg==='inadimplentes' && window.Cobranca) Cobranca.abrir();   // cobrança (25/11/2026)
  if(pg==='fin-painel' && window.Financeiro) Financeiro.painel();   // financeiro (28/11/2026)
  if(pg==='fin-conferencia' && window.Financeiro) Financeiro.conferencia();
  if(pg==='fin-ficha' && window.Financeiro) Financeiro.fichaPagina();
  if(pg==='fin-relatorios' && window.Financeiro) Financeiro.relatorios();
  if(pg==='fin-retorno' && window.Financeiro) Financeiro.retorno();
  if(pg==='fin-pendguess' && window.Financeiro) Financeiro.pendGuess();   // 01/12/2026
  if(pg==='fin-lotes' && window.Financeiro) Financeiro.lotes();
  if(pg==='fin-notas' && window.NfLoc) NfLoc.abrir();   // notas dos locadores (03/12/2026)
  if(pg==='entrega' && window.EntregaChaves) EntregaChaves.abrir();   // entrega de chaves no banco (23/11/2026)
  if(pg==='requisicoes'){ _reqModoFixo=null; loadReq(); }
  if(pg==='req-ti'){      _reqModoFixo='ti';      loadReq(); }
  if(pg==='req-manut'){   _reqModoFixo='manut';   loadReq(); }
  if(pg==='regras-home')    renderRegrasHome?.();
  if(pg==='reg-vendas')     renderRegras?.('vendas');
  if(pg==='reg-locacao')    renderRegras?.('locacao');
  if(pg==='reg-financeiro') renderRegras?.('financeiro');
  if(pg==='reg-rh')         renderRegras?.('rh');
  if(pg==='reg-adm')        renderRegras?.('adm');
  if(pg==='avisos')         carregarAvisos?.();
  if(pg==='tarefas')loadTar();
  if(pg==='ativ-semanais') carregarAtividadesSemanais?.();
  if(pg==='vendas-home')   {
    const cardPen = document.getElementById('card-vnd-peneira');
    if (cardPen) cardPen.style.display = (typeof ehVotantePeneira==='function' && ehVotantePeneira()) ? '' : 'none';
    const cardFor = document.getElementById('card-vnd-forum');
    if (cardFor) cardFor.style.display = (typeof podeAcessarForumVendas==='function' && podeAcessarForumVendas()) ? '' : 'none';
    const cardPre = document.getElementById('card-vnd-preanalise');
    if (cardPre) cardPre.style.display = (typeof ehParticipantePiloto==='function' && ehParticipantePiloto()) ? '' : 'none';
    if (window.BussolaPortal) { window.BussolaPortal.mostrarCard(); window.BussolaPortal.checar(); }
    // Representante puro (corretor rep, nao gerente/admin) so ve o Forum.
    // Esconde todos os outros cards de Vendas.
    if (typeof ehRepresentantePuro === 'function' && ehRepresentantePuro()) {
      ['card-vnd-selecao','card-vnd-presenca','card-vnd-fotografo','card-vnd-peneira','card-vnd-preanalise','card-vnd-bussola',
       'card-vp-cota_anuncios_apto','card-vp-cota_extra_apto','card-vp-cota_anuncios_casas','card-vp-cota_extra_casas','card-vp-captacao_placas','card-vp-vendidos_selecao']
        .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
      // Redireciona direto pro forum (sem passar pelo home de Vendas)
      setTimeout(() => goTo('vnd-forum'), 60);
    }
  }
  if(pg==='vnd-selecao')   carregarSelecaoImoveis?.();
  if(pg==='vnd-captacao')  carregarCaptacao?.();
  if(pg==='vnd-peneira')   carregarPeneiraSelecao?.();
  if(pg==='vnd-presenca')  carregarVendasPresenca?.();
  if(pg==='vnd-cotas')     carregarVendasCotas?.();
  if(pg.startsWith('vp-')) window.VendasPlanilhas?.abrirPagina(pg.slice(3));   // Planilha Mensal por EQUIPE
  if(pg==='vnd-preanalise') window.PreAnalise?.abrir();                        // pré-análise de certidões (piloto)
  if(pg==='vnd-bussola')    window.BussolaPortal?.abrir();                     // Bússola NSP (em teste)
  if(pg==='acervo-guess' && typeof podeAcervoItem==='function' && !podeAcervoItem(pg)) { goTo('acervo-nido'); return; }
  if(pg==='acervo-guess')  window.AcervoGuess?.abrir();                        // Acervo (frente 11)
  if(pg==='acervo-nido')   window.AcervoNido?.abrir();
  if(pg==='auditoria')     window.Auditoria?.abrir();
  if(pg==='recrutamento')  window.Recrutamento?.abrir();                        // RH: funil de corretores
  if(pg==='aval-cotas')    window.AvalCotas?.abrir();
  if(pg==='vnd-fotografo') carregarAgendaFotografo?.();
  if(pg==='vnd-foto-disp') carregarFotoDisp?.();
  if(pg==='vnd-forum')     carregarForum?.();
  if(pg==='agenda')renderAg();
  if(pg==='pauta-terca')renderPauta('terca');
  if(pg==='pauta-quarta')renderPauta('quarta');
  if(pg==='pauta-juridico')renderPauta('juridico');
  if(pg==='pauta-renata')renderPauta('renata');
  if(pg==='pauta-felippe')renderPauta('felippe');
  if(pg==='pauta-christiane')renderPauta('christiane');
  if(pg==='pauta-emilia')renderPauta('emilia');
  if(pg==='pauta-locacao')renderPauta('locacao');                                   // 01/12/2026
  if(pg==='pauta-apresentacao' && window.PautaAuto) PautaAuto.carregar();           // apresentação da reunião (01/12/2026)
  if(pg==='horarios')renderHor();
  // Gestao
  if(pg==='liderados')   carregarLiderados?.();
  if(pg==='processos-bpmn') carregarProcessosBpmn?.();
  if(pg==='organograma') carregarOrganograma?.();
  if(pg==='avaliacoes')  carregarAvaliacoes?.();
  if(pg==='aval-pendencias') window.Gestao27?.pendencias();   // 11/12/2026
  if(pg==='metas-2027') window.Metas27?.abrir();   // 12/12/2026
  if(pg==='aval-imoveis') carregarAvalImoveis?.();
  if(pg==='metas')       carregarMetasBonus?.();
  if(pg==='bonus')       carregarBonus?.();
  if(pg==='av-lider')    carregarAvLider?.();
  if(window.innerWidth<=768)closeSB();
}



// MANUTENÇÃO

// Converte qualquer resposta do Apps Script em array de objetos
