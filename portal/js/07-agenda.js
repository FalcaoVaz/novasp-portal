// AGENDA
function getMon(off=0){const d=new Date(),dy=d.getDay()||7;d.setDate(d.getDate()-dy+1+off*7);d.setHours(0,0,0,0);return d;}

// Normaliza nomes: lowercase, sem acentos, sem caracteres especiais
function _agNormNome(s){
  return String(s||'').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g,'')
    .replace(/[^a-z0-9\s]/g,'')
    .replace(/\s+/g,' ').trim();
}

// Pra cada nome encontrado nos eventos, tenta casar com um usuário canônico
// (USERS). Retorna a lista de canônicos que aparecem na agenda, com array
// de variações pra filtrar depois.
function _agParticipantesCanonicos(evs){
  // Coleta todos os nomes únicos dos eventos
  const nomesRaw = new Set();
  evs.forEach(e => {
    String(e.responsavel||e.Responsavel||'').split(/[,;]/).forEach(n => {
      const t = n.trim(); if (t) nomesRaw.add(t);
    });
  });

  // Mapa de canônicos: { chaveNorm: { nome: 'canonical', variacoes: Set } }
  const canonicos = {};

  // Função: dada uma string, tenta achar usuário em USERS que melhor casa.
  // Match por: nome completo igual, primeira palavra igual, ou QUALQUER palavra
  // do nome do usuário aparece no texto buscado.
  const matchUsuario = raw => {
    if (!Array.isArray(USERS) || !USERS.length) return null;
    const rawNorm = _agNormNome(raw);
    if (!rawNorm) return null;
    const rawPalavras = rawNorm.split(' ');

    // 1) Igualdade total
    for (const u of USERS) {
      if (_agNormNome(u.nome) === rawNorm) return u.nome;
    }
    // 2) Match por primeira palavra (Rodrigo → Rodrigo Falcão Vaz)
    for (const u of USERS) {
      const uPalavras = _agNormNome(u.nome).split(' ');
      if (uPalavras[0] && uPalavras[0] === rawPalavras[0]) return u.nome;
    }
    // 3) Match por sobrenome (Nogueira → Leandro Nogueira)
    for (const u of USERS) {
      const uPalavras = _agNormNome(u.nome).split(' ');
      // Se alguma palavra (≥4 chars) do raw bate com alguma palavra do user → match
      const intersecao = rawPalavras.find(p => p.length >= 4 && uPalavras.includes(p));
      if (intersecao) return u.nome;
    }
    return null;
  };

  for (const raw of nomesRaw) {
    const canonical = matchUsuario(raw) || raw;
    const chave = _agNormNome(canonical);
    if (!canonicos[chave]) canonicos[chave] = { nome: canonical, variacoes: new Set() };
    canonicos[chave].variacoes.add(raw);
    canonicos[chave].variacoes.add(canonical);
  }

  return Object.values(canonicos);
}

// ─── INTERCALAÇÃO ADM × JURÍDICO (4a-feira, quinzenal) ───
// Mesmo cálculo de paridade da PAUTA (08-pauta.js).
const _AG_WK_MS = 6048e5;
function _agParidade(d){
  const x = new Date(d);
  const dy = x.getDay() || 7;
  x.setDate(x.getDate() - dy + 1);
  x.setHours(0,0,0,0);
  return Math.floor(x.getTime() / _AG_WK_MS) % 2;
}
// Âncora FIXA: 4a-feira 17/06/2026 é Jurídico (combinado com o time).
// A partir dai alterna a cada 2 semanas. Anchor data fixa evita flip ao
// virar a semana (problema do anchor dinamico em new Date()).
const _PAR_JURIDICO = _agParidade(new Date(2026, 5, 17));  // mes 5 = junho (0-indexado)
const _PAR_ADM      = _PAR_JURIDICO ^ 1;

// Detecta categoria de uma reuniao de 4a.
// Ordem: tipo > titulo > nomes-chave em QUALQUER campo do evento.
// Retorna 'juridico', 'adm' ou null (= nao eh par intercalado, mostra sempre).
const _AG_NOMES_JUR = ['fernanda','edna','janaina','rebesco','araujo'];
const _AG_NOMES_ADM = ['vivian','nogueira','joao marcos','joao'];
function _agCategoria4a(ev){
  if (!ev) return null;
  // Concat lower de tipo e titulo (varias variacoes de nome de coluna)
  const tipo = String(ev.tipo||ev.Tipo||'').toLowerCase();
  const tit  = String(ev.titulo||ev.Titulo||ev['Título']||'').toLowerCase();
  // Só o TIPO explícito decide a intercalação ("Reunião Adm"/"Reunião
  // Jurídico"). NÃO usar título nem nome: o Telmo criou "Reunião | Bauler
  // Assessoria + Gerente Administrativo" (tipo Reunião) e sumia porque o
  // título tinha "Administrativo"; e reunião com a Vivian sumia pelo nome.
  if (/jur[ií]d/.test(tipo)) return 'juridico';
  if (/\badm\b|administrativ/.test(tipo)) return 'adm';
  // (antes) título e nomes-chave — removidos por esconder compromissos normais.
  // Um compromisso normal com
  //    Vivian/João/Fernanda etc. era detectado como adm/jurídico e SUMIA na
  //    semana errada da intercalação (bug do Telmo 17/09/2026: reunião com a
  //    Vivian numa quarta de semana jurídica não aparecia). A alternância
  //    adm×jurídico só vale pras reuniões FIXAS de pauta (tipo "Reunião Adm"/
  //    "Reunião Jurídico"), já cobertas pelos testes de tipo/título acima.
  return null;
}
// Para uma data e categoria, decide se o evento deve aparecer naquela 4a-feira.
function _agMostraNa4a(dateObj, categoria){
  if (!categoria) return true; // sem categoria reconhecida -> mostra sempre
  const par = _agParidade(dateObj);
  if (categoria === 'juridico') return par === _PAR_JURIDICO;
  if (categoria === 'adm')      return par === _PAR_ADM;
  return true;
}

function wkDays(off=0){return Array.from({length:5},(_,i)=>{const d=getMon(off);d.setDate(d.getDate()+i);return d;});}
function wkStr(off=0){const d=wkDays(off);return d[0].toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+' – '+d[4].toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});}
// Rótulo com referência relativa: deixa claro em que semana estamos.
function wkLabel(off=0){
  const range=wkStr(off);
  let rel;
  if(off===0) rel='Esta semana';
  else if(off===1) rel='Próxima semana';
  else if(off===-1) rel='Semana passada';
  else if(off>1) rel='Em '+off+' semanas';
  else rel='Há '+Math.abs(off)+' semanas';
  return rel+' · '+range;
}
function isToday(d){return d.toDateString()===new Date().toDateString();}
function chWk(d){wkO+=d;renderAg();}

// Normaliza qualquer formato de data ('2026-05-13', '2026-05-13T03:00:00Z',
// '13/05/2026', numero serial do Excel, Date object) para 'YYYY-MM-DD' local.
function _normDate(v){
  if(!v && v!==0) return '';
  // Se ja eh YYYY-MM-DD ou comeca com isso, pega os 10 primeiros
  const s = String(v);
  if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
  // dd/mm/yyyy ou dd-mm-yyyy
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if(m){
    const dd=m[1].padStart(2,'0'), mm=m[2].padStart(2,'0'), yyyy=m[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  // Tenta parsear via Date (cobre ISO strings, timestamps, serial numbers)
  try{
    const d = (typeof v === 'number') ? new Date((v-25569)*86400*1000) : new Date(s);
    if(!isNaN(d)){
      return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    }
  }catch(_){}
  return s.slice(0,10);
}

// ═══════════════════════════════════════════════════════════════
// AGENDA agora no Supabase (migrada do Apps Script em 11/09/2026).
// Resolve a lentidao/nao-grava de raiz — leitura ~0,2s vs 2-30s do GAS.
// As reunioes fixas (pautas) continuam vindo do codigo; so os EVENTOS
// (aba AGENDA) sairam da planilha pro banco.
// ═══════════════════════════════════════════════════════════════
async function _agLerEventos(){
  return await db.get('agenda_eventos', '?select=*&order=data.desc&limit=3000');
}
async function _agCriarEvento(ev){
  if(!ev.id) ev.id = Date.now();
  await db.post('agenda_eventos', ev);
  return {success:true, id:ev.id};
}
async function _agAtualizarEvento(id, ev){
  await db.patch('agenda_eventos', id, ev);
  return {success:true, id};
}
async function _agExcluirEvento(id){
  return await db.del('agenda_eventos', id);
}

// ═══ Duas agendas na mesma tabela (13/11/2026) ═══
// agenda_eventos.agenda = 'nsp' (esta, do portal) ou 'juridico' (Sistema Jurídico → Agenda).
// Cada agenda mostra só os seus compromissos; o Rodrigo vê as duas juntas (os do jurídico com a etiqueta ⚖️).
// Compromisso PESSOAL: o dono vê completo; os demais veem só "🔒 Ocupado · Nome" no horário (sem título/descrição).
const AG_DONO_DUAS_AGENDAS = 'rodrigo@novasaopaulo.com.br';
function _agVeDuasAgendas(){ return !!(typeof CUR!=='undefined' && CUR && String(CUR.email||'').trim().toLowerCase()===AG_DONO_DUAS_AGENDAS); }
function _agEhPessoal(e){ return String(e.tipo||e.Tipo||'').toLowerCase()==='pessoal'; }
function _agEhDono(e){
  const dono=_normLogin(e.responsavel||e.Responsavel||''), eu=_normLogin((typeof CUR!=='undefined' && CUR && CUR.nome)||'');
  return !!(eu && dono.includes(eu));
}
function _agParticipa(e){
  const eu=_normLogin((typeof CUR!=='undefined' && CUR && CUR.nome)||''), pn=eu.split(' ')[0];
  return !!eu && String(e.responsavel||'').split(/[,;]/).map(_normLogin).filter(Boolean)
    .some(p => p===eu || p===pn || (p.length>=4 && (eu.includes(p) || p.includes(eu))));
}
function _agDonoPrimeiroNome(e){ return String(e.responsavel||'').split(/[,;]/)[0].trim().split(' ')[0] || 'alguém'; }

// ═══ HOME OFFICE (13/11/2026) — tabela agenda_home_office (sql/2026-11-13-agenda-home-office.sql) ═══
// Cada pessoa marca o próprio dia: só aquele dia ('dia') ou toda semana naquele dia ('semanal');
// 'excecao' tira o semanal só numa data. Mesma lógica no portal (07-agenda.js) e no jurídico (19-agenda.js).
const HO_DIAS = ['', 'segunda', 'terça', 'quarta', 'quinta', 'sexta'];
const _hoD = r => String(r.data || '').slice(0, 10);
function hoEstado(rows, iso, dow, email) {
  const em = String(email || '').toLowerCase(), meus = (rows || []).filter(r => String(r.email).toLowerCase() === em);
  const dia = meus.find(r => r.tipo === 'dia' && _hoD(r) === iso);
  const sem = meus.find(r => r.tipo === 'semanal' && +r.dia_semana === dow && _hoD(r) <= iso);
  const exc = meus.find(r => r.tipo === 'excecao' && _hoD(r) === iso);
  const sems = meus.filter(r => r.tipo === 'semanal' && +r.dia_semana === dow);
  return { dia, sem, exc, sems, ho: !!(dia || (sem && !exc)) };
}
function hoNoDia(rows, iso, dow) {
  const pessoas = {};
  (rows || []).forEach(r => { const k = String(r.email).toLowerCase(); if (!pessoas[k]) pessoas[k] = r.nome; });
  return Object.keys(pessoas).map(em => Object.assign({ email: em, nome: pessoas[em] }, hoEstado(rows, iso, dow, em))).filter(p => p.ho);
}
// abre a escolha; acao(op) recebe 'dia' | 'semanal' | 'tirar-dia' | 'tirar-todas'
function hoEscolha(iso, dow, est, acao) {
  const dd = iso.split('-').reverse().slice(0, 2).join('/'), nd = HO_DIAS[dow] || '';
  const bt = (op, txt, pri) => `<button data-op="${op}" style="display:block;width:100%;margin-top:8px;padding:10px 12px;border-radius:8px;font-size:14px;cursor:pointer;text-align:left;${pri ? 'background:#0f766e;color:#fff;border:1px solid #0f766e' : 'background:#fff;color:#1e293b;border:1px solid #cbd5e1'}">${txt}</button>`;
  let corpo;
  if (!est.ho) corpo = `<div style="font-weight:800;font-size:16px">🏠 Home office · ${nd} ${dd}</div>` + bt('dia', `Só neste dia (${dd})`, true) + bt('semanal', `Toda ${nd}-feira, a partir de ${dd}`);
  else if (est.sem && !est.exc) corpo = `<div style="font-weight:800;font-size:16px">🏠 Você está em home office toda ${nd}-feira</div>` + bt('tirar-dia', `Vou ao escritório só neste dia (${dd})`, true) + bt('tirar-todas', `Tirar o home office de todas as ${nd}s`);
  else corpo = `<div style="font-weight:800;font-size:16px">🏠 Você está em home office em ${dd}</div>` + bt('tirar-dia', `Tirar o home office deste dia`, true) + (est.sem ? bt('tirar-todas', `Tirar também de todas as ${nd}s`) : '');
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9500;display:flex;align-items:center;justify-content:center;padding:16px';
  ov.innerHTML = `<div style="background:#fff;border-radius:12px;max-width:380px;width:100%;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.2);font-family:inherit">${corpo}${bt('', 'Cancelar')}</div>`;
  ov.onclick = async ev => {
    if (ev.target === ov) { ov.remove(); return; }
    const b = ev.target.closest('button[data-op]'); if (!b) return;
    const op = b.dataset.op; if (!op) { ov.remove(); return; }
    ov.querySelectorAll('button').forEach(x => x.disabled = true); b.textContent = 'Salvando…';
    try { await acao(op); } catch (e) { alert('Não consegui gravar o home office: ' + (e && e.message || e)); }
    ov.remove();
  };
  document.body.appendChild(ov);
}
// grava a escolha; ins(reg) e del(id) são do banco de cada sistema
async function hoAplicar(op, iso, dow, est, eu, ins, del) {
  const base = { email: eu.email, nome: eu.nome };
  if (op === 'dia') { if (est.sem && est.exc) await del(est.exc.id); else await ins(Object.assign({ tipo: 'dia', data: iso }, base)); }
  else if (op === 'semanal') { if (est.exc) await del(est.exc.id); if (!est.sem) await ins(Object.assign({ tipo: 'semanal', data: iso, dia_semana: dow }, base)); }
  else if (op === 'tirar-dia') { if (est.dia) await del(est.dia.id); if (est.sem && !est.exc) await ins(Object.assign({ tipo: 'excecao', data: iso }, base)); }
  else if (op === 'tirar-todas') { for (const r of est.sems) await del(r.id); if (est.dia) await del(est.dia.id); }
}

let _agHoRows = [];
function _agHoHTML(iso, dow){
  const lista = hoNoDia(_agHoRows, iso, dow);
  const eu = (typeof CUR!=='undefined' && CUR && String(CUR.email||'').toLowerCase()) || '';
  const souEu = lista.some(p => p.email === eu);
  const nomes = lista.map(p => String(p.nome||'').split(' ')[0]).join(', ');
  return `<div style="margin-top:4px;font-size:10.5px;line-height:1.3">
    ${lista.length ? `<div style="color:#0f766e;font-weight:600" title="Home office: ${lista.map(p=>p.nome).join(', ')}">🏠 ${nomes}</div>` : ''}
    <a href="#" onclick="event.preventDefault();agHomeOffice('${iso}',${dow})" style="color:${souEu?'#0f766e':'#94a3b8'};text-decoration:none">${souEu ? '✓ você em home office' : '+ home office'}</a></div>`;
}
function agHomeOffice(iso, dow){
  if (typeof CUR==='undefined' || !CUR || !CUR.email) return;
  const est = hoEstado(_agHoRows, iso, dow, CUR.email);
  hoEscolha(iso, dow, est, async op => {
    await hoAplicar(op, iso, dow, est, {email:String(CUR.email).toLowerCase(), nome:CUR.nome},
      r => db.post('agenda_home_office', r), async id => { if (!(await db.del('agenda_home_office', id))) throw new Error('não apagou'); });
    renderAg();
  });
}

async function renderAg(){
  document.getElementById('ag-lbl').textContent=wkLabel(wkO);
  const days=wkDays(wkO);
  let evs=[];
  let _agFalhouLeitura=false;
  try{
    // Cache de 60s (mesma otimizacao das pautas): navegar entre semanas
    // so re-filtra no cliente — nao precisa rebuscar no Apps Script.
    evs = await _agLerEventos();
    _evCache = evs; // cache para o editor de eventos achar por id rapido
    console.log('Agenda:',evs.length,'eventos');
    const ultimo = evs.reduce((a,b)=>(b.id||0)>(a.id||0)?b:a, {id:0});
    if(ultimo.id) console.log('Agenda — evento mais recente:', {id:ultimo.id, titulo:ultimo.titulo, data:ultimo.data, dataNorm:_normDate(ultimo.data)});
  }catch(e){
    // Leitura falhou (Apps Script travado). NAO zera a tela: reusa os
    // eventos ja carregados (_evCache) pra nao dar a impressao de que os
    // compromissos "sumiram" — foi o que levava a re-salvar e duplicar.
    console.warn('Agenda: leitura falhou, mantendo ultima carga.',e.message);
    evs = Array.isArray(_evCache) ? _evCache : [];
    _agFalhouLeitura = true;
  }
  if (_agFalhouLeitura && typeof toast==='function') {
    toast('⚠️ Servidor da agenda lento agora. Mostrando a última versão carregada — seus compromissos NÃO foram perdidos, estão salvos. Tente recarregar em instantes.','err');
  }

  // Popula o filtro de participantes — agora restrito aos usuarios elegiveis
  // do Calendar (lideres + gerentes/assistentes vendas + admin). Antes
  // listava qualquer nome que aparecesse em algum evento, poluindo a UI.
  const selFiltro = document.getElementById('ag-filtro-pessoa');
  if (selFiltro) {
    const elegiveis = (typeof usuariosCalendar==='function') ? usuariosCalendar() : (USERS||[]);
    const ordenados = elegiveis.slice().sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
    const valorAtual = selFiltro.value;
    selFiltro.innerHTML = '<option value="">Todos os participantes</option>' +
      ordenados.map(u => `<option value="${u.nome.replace(/"/g,'&quot;')}"${valorAtual===u.nome?' selected':''}>${u.nome}</option>`).join('');
  }
  const pessoaFiltro = selFiltro?.value || '';
  // Google Agenda da própria pessoa (07/12/2026): só aparece para ela, e só sem filtro ou com o filtro nela mesma
  const _agEuNoFiltro = !pessoaFiltro || (typeof CUR!=='undefined' && CUR && pessoaFiltro === CUR.nome);
  const _agGEvs = _agEuNoFiltro ? _agGoogleDaSemana(days) : [];
  try {
    const _d = wkDays(wkO), _i = x => x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
    _agHoRows = await db.get('agenda_home_office', `?or=(tipo.eq.semanal,and(data.gte.${_i(_d[0])},data.lte.${_i(_d[4])}))&select=*`) || [];
    if (!Array.isArray(_agHoRows)) _agHoRows = [];
  } catch(_) { _agHoRows = []; }   // tabela ainda não criada: agenda segue sem home office
  const ns=['Segunda','Terça','Quarta','Quinta','Sexta'];
  // ISO de cada dia da semana, em LOCAL time (evita bug de timezone)
  const isoLocal = day => day.getFullYear() + '-' + String(day.getMonth()+1).padStart(2,'0') + '-' + String(day.getDate()).padStart(2,'0');
  console.log('Agenda — dias da semana:', days.map(isoLocal));
  document.getElementById('ag-grid').style.gridTemplateColumns='repeat(5,1fr)';
  // Debug: paridade calculada
  console.log('[Agenda] Paridade FIXA:', {_PAR_JURIDICO, _PAR_ADM, ancora:'17/06/2026 = juridico'});
  document.getElementById('ag-grid').innerHTML=days.map((day,i)=>{
    const iso=isoLocal(day);
    const ehQuarta = day.getDay() === 3;
    const parDia = _agParidade(day);
    const tipoDa4a = ehQuarta ? (parDia===_PAR_JURIDICO ? 'juridico' : 'adm') : null;
    // Eventos do dia ordenados por hora_inicio (vazios ao final) + dedup
    const todosDoDia = evs.filter(e=>_normDate(e.data||e.Data||e.DATA)===iso);
    // Log detalhado das 4as
    if (ehQuarta && todosDoDia.length){
      console.log(`[Agenda] 4a ${iso} é da semana do ${tipoDa4a.toUpperCase()} (paridade ${parDia}). Eventos do dia:`,
        todosDoDia.map(e => ({
          titulo: e.titulo || e.Titulo,
          tipo: e.tipo,
          responsavel: e.responsavel,
          categoria_detectada: _agCategoria4a(e),
          sera_mostrada: _agMostraNa4a(day, _agCategoria4a(e))
        })));
    }
    const brutos = todosDoDia
      // Filtro por pessoa (dropdown no topo) — usa as variações do canônico
      .filter(e=>{
        if (!pessoaFiltro) return true;
        const respRaw = String(e.responsavel||e.Responsavel||'');
        // Quebra os participantes do evento e tenta casar cada um contra a pessoa selecionada
        const filtroNorm = _agNormNome(pessoaFiltro);
        const filtroPrimNome = filtroNorm.split(' ')[0];
        const respPalavras = respRaw.split(/[,;]/).map(s=>s.trim()).filter(Boolean);
        for (const part of respPalavras) {
          const pNorm = _agNormNome(part);
          if (!pNorm) continue;
          // Match: contém o filtro inteiro, OU primeira palavra igual, OU
          // alguma palavra grande em comum (>=4 chars)
          if (pNorm.includes(filtroNorm) || filtroNorm.includes(pNorm)) return true;
          const pPalavras = pNorm.split(' ');
          if (pPalavras[0] === filtroPrimNome) return true;
          const filtroPalavras = filtroNorm.split(' ');
          if (pPalavras.some(w => w.length >= 4 && filtroPalavras.includes(w))) return true;
        }
        return false;
      })
      // Filtra intercalacao adm/juridico nas 4as-feiras
      .filter(e=>{
        if (!ehQuarta) return true;
        return _agMostraNa4a(day, _agCategoria4a(e));
      })
      // Compromisso PESSOAL (tipo "Pessoal"): so aparece pro proprio dono
      // (identificado pelo nome no campo responsavel). Privacidade sem
      // depender de coluna nova na planilha.
      // 13/11/2026: o pessoal dos OUTROS aparece como horário ocupado (sem título); pessoal vale nas duas agendas
      // (é o tempo da pessoa). Compromisso da agenda do jurídico só aparece aqui para o Rodrigo.
      .filter(e=>{
        if (_agEhPessoal(e)) { e._ocupado = !_agEhDono(e); return true; }
        e._ocupado = false;
        if (e.origem_id) return _agParticipa(e) || (typeof CUR!=='undefined' && CUR && CUR.admin);   // café de parceria (site): só os participantes — 23/11/2026
        if ((e.agenda||'nsp') === 'nsp') return true;
        return _agVeDuasAgendas() && _agParticipa(e);   // do jurídico, só os dele
      })
      // Filtra reunioes legadas que ja foram substituidas por outras
      // pautas — includes em qualquer parte do titulo pra pegar todas as
      // variacoes possiveis. Ver todos os campos possiveis do evento
      // (titulo, Titulo, tipo, descricao, categoria).
      .filter(e=>{
        const camposTexto = [
          e.titulo, e.Titulo, e.tipo, e.Tipo,
          e.descricao, e.Descricao, e.categoria, e.Categoria
        ];
        const junto = camposTexto.filter(Boolean).join(' | ')
          .normalize('NFD').replace(/[̀-ͯ]/g,'')
          .toLowerCase().replace(/\s+/g,' ');
        const OCULTAS_TERMOS = ['reuniao terca', 'reuniao quarta'];
        for (const p of OCULTAS_TERMOS) {
          if (junto.includes(p)) {
            console.log('[agenda] ocultando reuniao legada. Titulo:', (e.titulo||e.Titulo||'?'), '| Match:', p, '| Junto:', junto.substring(0,120));
            return false;
          }
        }
        return true;
      })
      .sort((a,b)=>{
        const ha=(a.hora_inicio||'99:99'), hb=(b.hora_inicio||'99:99');
        return ha.localeCompare(hb);
      });
    // Dedup por (titulo|hora_inicio|hora_fim) — evita reuniao recorrente
    // ou import duplicado aparecer 2x no mesmo dia
    const _vistos = new Set();
    const evDia = [];
    for (const e of brutos){
      const titulo = String(e.titulo||e.Titulo||'').trim().toLowerCase();
      const hi = String(e.hora_inicio||'').slice(0,5);
      const hf = String(e.hora_fim||'').slice(0,5);
      const key = e._ocupado ? `oc|${e.id}` : `${titulo}|${hi}|${hf}`;
      if (_vistos.has(key)) continue;
      _vistos.add(key);
      evDia.push(e);
    }
    // Badge na quarta indicando o tipo da semana
    const badge4a = ehQuarta
      ? `<div style="display:inline-block;margin-top:4px;font-size:9px;font-weight:700;padding:2px 7px;border-radius:10px;letter-spacing:.5px;${tipoDa4a==='juridico'?'background:#fef3c7;color:#92400e':'background:#dbeafe;color:#1e40af'}">${tipoDa4a==='juridico'?'🟧 4ª JURÍDICO':'🟦 4ª ADM'}</div>`
      : '';

    // Marcadores de cancelamento semanal ([CANCELADA:tipo] ...) — saem
    // da lista de eventos e desligam o card virtual da reuniao fixa.
    const cancelDia = {};
    for (let k = evDia.length - 1; k >= 0; k--) {
      const mCanc = String(evDia[k].titulo || evDia[k].Titulo || '').match(/^\[CANCELADA:([a-z]+)\]/);
      if (mCanc) { cancelDia[mCanc[1]] = evDia[k]; evDia.splice(k, 1); }
    }
    const podeCancelarReuniao = (typeof CUR !== 'undefined' && CUR &&
      (CUR.admin || (typeof ehLiderGestao === 'function' && ehLiderGestao())));

    // Reuniões fixas da PAUTA (terça Mkt, quarta Adm/Jurídico, quinta 1:1s)
    // injetadas no topo com participantes visíveis.
    const reunioes = (typeof reunioesDoDia === 'function') ? reunioesDoDia(day) : [];
    const itensFixos = reunioes.map(r => {
      const canc = cancelDia[r.tipo];
      if (canc) {
        return { hora: r.hora || '99:99', html: `<div style="padding:6px 8px;border-radius:6px;font-size:11px;margin-bottom:4px;background:var(--bg);border-left:3px solid #cbd5e1;color:#94a3b8">
          <s>${r.hora} · ${r.label}</s> cancelada esta semana
          ${podeCancelarReuniao ? `<a href="#" onclick="event.preventDefault();desfazerCancelReuniao('${String(canc.id||'')}')" style="color:#3b82f6;font-size:10px;margin-left:4px">desfazer</a>` : ''}
        </div>` };
      }
      const partsFmt = r.participantes.map(p => p.split(' ')[0]).join(', ');
      const btnCanc = podeCancelarReuniao
        ? `<span onclick="event.stopPropagation();cancelarReuniaoFixa('${r.tipo}','${r.label}','${iso}')" title="Cancelar esta reunião só nesta semana" style="float:right;color:#94a3b8;font-weight:700;padding:0 3px;cursor:pointer">✕</span>`
        : '';
      return { hora: r.hora || '99:99', html: `<div onclick="goTo('pauta-${r.tipo}')" title="Abrir pauta desta reunião · Participantes: ${r.participantes.join(', ')}"
        style="padding:6px 8px;border-radius:6px;font-size:11.5px;margin-bottom:4px;background:${r.cor}15;border-left:3px solid ${r.cor};cursor:pointer">
        <div style="font-weight:700;color:${r.cor}">${btnCanc}<b>${r.hora}</b> · ${r.label} <span style="font-size:9px;background:${r.cor};color:#fff;padding:1px 5px;border-radius:8px;margin-left:3px">REUNIÃO</span></div>
        <div style="font-size:10px;color:#64748b;margin-top:2px">👥 ${partsFmt}</div>
      </div>` };
    });
    const itensEv = evDia.map(e=>{
      const hi=(e.hora_inicio||'').slice(0,5);
      const hf=(e.hora_fim||'').slice(0,5);
      const horario = hi ? (hf ? `${hi}–${hf}` : hi) : '';
      const resp = (e.responsavel||'').trim();
      const eid = String(e.id||'');
      const ehPessoal = _agEhPessoal(e);
      if (e._ocupado) {
        return { hora: hi || '99:99', html: `<div style="padding:5px 7px;border-radius:6px;font-size:11.5px;margin-bottom:4px;background:repeating-linear-gradient(135deg,#f1f5f9,#f1f5f9 6px,#e2e8f0 6px,#e2e8f0 12px);color:#475569;cursor:default" title="Horário ocupado (compromisso pessoal)">
          ${horario?`<b>${horario}</b> `:''}🔒 Ocupado · ${_agDonoPrimeiroNome(e)}</div>` };
      }
      const ehJur = (e.agenda||'nsp') === 'juridico';
      if (e.origem_id) {   // café de parceria marcado pelo site: só leitura, clique abre o detalhe/site
        return { hora: hi || '99:99', html: `<div style="padding:5px 7px;border-radius:6px;font-size:11.5px;margin-bottom:4px;background:#fdf6ec;border-left:3px solid #92400e;cursor:pointer" onclick="abrirEditarEv('${eid}')" title="Café de parceria — marcado pelo site (Área do Corretor → Parcerias)">
          ${horario?`<b>${horario}</b> `:''}${e.titulo||'☕ Café de parceria'}<div style="font-size:10px;color:#92400e;margin-top:2px">marcado pelo site</div></div>` };
      }
      const bgEv = ehPessoal ? '#f5f3ff' : (ehJur ? '#fff7ed' : 'var(--bg)');
      return { hora: hi || '99:99', html: `<div style="padding:5px 7px;border-radius:6px;font-size:11.5px;margin-bottom:4px;background:${bgEv};cursor:pointer${ehJur?';border-left:3px solid #d97706':''}" onclick="abrirEditarEv('${eid}')" title="${ehPessoal?'Compromisso pessoal (os outros veem só Ocupado)':(ehJur?'Agenda do jurídico (edite no Sistema Jurídico)':'Clique para editar')}">
        ${horario?`<b>${horario}</b> `:''}${ehPessoal?'🔒 ':''}${ehJur?'<span style="font-size:9px;background:#d97706;color:#fff;padding:1px 5px;border-radius:8px;margin-right:3px">⚖️ JURÍDICO</span>':''}${e.titulo||''}
        ${(!ehPessoal && resp)?`<div style="font-size:10px;color:#64748b;margin-top:2px">👤 ${resp.length>40?resp.slice(0,38)+'…':resp}</div>`:''}
      </div>` };
    });
    // Reuniões fixas + eventos ordenados JUNTOS por horário (antes as fixas ficavam num bloco no topo)
    const itensG = _agGEvs.filter(g => g.data === iso).map(g => {
      const horario = g.dia_todo ? 'dia todo' : (g.hora_fim ? `${g.hora_inicio}–${g.hora_fim}` : g.hora_inicio);
      return { hora: g.dia_todo ? '00:00' : g.hora_inicio, html: `<div style="padding:5px 7px;border-radius:6px;font-size:11.5px;margin-bottom:4px;background:#e8f0fe;border-left:3px solid #1a73e8;cursor:default" title="Do seu Google Agenda (só você vê; edite no Google)${g.local ? ' · ' + _agEsc(g.local) : ''}">
        <b>${horario}</b> <span style="font-size:9px;background:#1a73e8;color:#fff;padding:1px 5px;border-radius:8px;margin-right:3px">Google</span>${_agEsc(g.titulo)}
        ${g.local ? `<div style="font-size:10px;color:#64748b;margin-top:2px">📍 ${_agEsc(g.local.length > 40 ? g.local.slice(0, 38) + '…' : g.local)}</div>` : ''}</div>` };
    });
    const itensDia = [...itensFixos, ...itensEv, ...itensG]
      .sort((a,b)=> String(a.hora||'99:99').localeCompare(String(b.hora||'99:99')));
    return`<div class="card">
      <div style="padding:10px;text-align:center;background:var(--bg);border-bottom:1px solid var(--borda)">
        <div style="font-size:11px;font-weight:700;color:#94a3b8">${ns[i]}</div>
        <div style="font-size:20px;font-weight:800;${isToday(day)?'color:#2a4070':''}">${day.getDate()}</div>
        ${_agHoHTML(iso, day.getDay())}
      </div>
      <div style="padding:6px;min-height:60px">
        ${itensDia.map(x=>x.html).join('')}
        <button onclick="abrirNovoEv('${iso}')" style="width:100%;padding:4px;font-size:11px;color:#94a3b8;background:none;border:1px dashed var(--borda);border-radius:6px;cursor:pointer;margin-top:4px">+ add</button>
      </div>
    </div>`;
  }).join('');
}
// Eventos guardados em cache para o editor (preenchido pelo renderAg)
let _evCache = [];
let _editEvId = null;

// ─── CANCELAR REUNIÃO FIXA (só na semana) ────────────────────────
// Grava um marcador [CANCELADA:tipo] na planilha AGENDA — o card
// virtual da reuniao some pra todo mundo naquele dia, com desfazer.
async function cancelarReuniaoFixa(tipo, label, iso){
  if (!confirm(`Cancelar a reunião ${label} desta semana?\nEla some da agenda de todos (dá pra desfazer).`)) return;
  try {
    await _agCriarEvento({
      titulo: `[CANCELADA:${tipo}] Reunião ${label}`,
      data: iso,
      tipo: 'cancelamento',
      responsavel: (typeof CUR!=='undefined' && CUR && CUR.nome) || ''
    });
    toast(`Reunião ${label} cancelada nesta semana.`,'ok');
  } catch(e) { toast('Erro ao cancelar: '+e.message,'err'); }
  renderAg();
}
async function desfazerCancelReuniao(id){
  if (!id) { toast('Marcador sem id — recarregue a página.','err'); return; }
  try {
    await _agExcluirEvento(id);
    toast('Cancelamento desfeito — a reunião voltou.','ok');
  } catch(e) { toast('Erro: '+e.message,'err'); }
  renderAg();
}

// Abre modal pre-preenchido para criar reuniao de 4a do tipo certo.
// Usa GRUPOS de 02-manutencao.js quando disponivel.
function abrirNovaReuniao4a(iso, tipo){
  abrirNovoEv(iso);
  // Preenche titulo, tipo e participantes
  const tit = tipo==='juridico' ? 'Reunião 4ª Jurídico' : 'Reunião 4ª Adm';
  const tipoSel = tipo==='juridico' ? 'Reunião Jurídico' : 'Reunião Adm';
  const etEl = document.getElementById('et'); if (etEl) etEl.value = tit;
  const etyEl = document.getElementById('ety');
  if (etyEl) {
    for (let i=0; i<etyEl.options.length; i++){
      if (etyEl.options[i].text === tipoSel){ etyEl.selectedIndex = i; break; }
    }
  }
  // Hora padrao
  const eiEl = document.getElementById('ei'); if (eiEl && !eiEl.value) eiEl.value = '09:30';
  const efEl = document.getElementById('ef'); if (efEl && !efEl.value) efEl.value = '11:00';
  // Participantes do grupo
  try {
    if (typeof GRUPOS !== 'undefined' && GRUPOS[tipo]){
      _evParticipantes = GRUPOS[tipo].slice();
      const lista = document.getElementById('ev-partic-lista');
      if (lista){
        lista.innerHTML = '';
        _evParticipantes.forEach(nome => {
          const chip = document.createElement('span');
          chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;padding:4px 10px;background:#dbeafe;color:#1d4ed8;border-radius:99px;font-size:12px;font-weight:500';
          chip.innerHTML = `${nome} <button onclick="remParticipante('${nome.replace(/'/g,"\\'")}',this.parentElement)" style="background:none;border:none;cursor:pointer;color:#1d4ed8;font-size:13px;padding:0">×</button>`;
          lista.appendChild(chip);
        });
      }
    }
  } catch(_){}
}

// Abre modal para CRIAR novo evento (reseta estado de edicao)
// Preenche os selects de hora de 15 em 15 min (00:00 … 23:45).
function _popularHorasSelects(){
  ['ei','ef'].forEach(id=>{
    const sel=document.getElementById(id);
    if(!sel || sel.dataset.pop) return;
    let html='<option value="">--:--</option>';
    for(let h=6;h<24;h++) for(let m=0;m<60;m+=15){   // comeca as 06:00
      const v=String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
      html+=`<option value="${v}">${v}</option>`;
    }
    sel.innerHTML=html; sel.dataset.pop='1';
  });
}
// Seta o valor; se for um horario "quebrado" de evento antigo (ex 14:37),
// adiciona a opcao pra nao perder o dado ao editar.
function _setHoraSelect(id,val){
  const sel=document.getElementById(id); if(!sel) return;
  val=String(val||'').slice(0,5);
  if(val && !Array.from(sel.options).some(o=>o.value===val)){
    const o=document.createElement('option'); o.value=val; o.textContent=val+' (fora do padrão)'; sel.appendChild(o);
  }
  sel.value=val;
}
// Compromisso pessoal: esconde participantes (nao faz sentido convidar).
function _toggleEvPessoal(){
  const p=document.getElementById('ev-pessoal')?.checked;
  const wrap=document.getElementById('ev-partic-wrap');
  if(wrap) wrap.style.display = p ? 'none' : '';
}
// Repeticao: mostra o "ate" quando repete != nao; default = +3 meses.
function _toggleRepeteAte(){
  const rep=document.getElementById('ev-repete')?.value || 'nao';
  const wrap=document.getElementById('ev-repete-ate-wrap');
  if(wrap) wrap.style.display = (rep==='nao') ? 'none' : '';
  const ate=document.getElementById('ev-repete-ate');
  if(ate && !ate.value && rep!=='nao'){
    const d=new Date(); d.setMonth(d.getMonth()+3);
    ate.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  }
}
// Gera as datas (ISO) de uma serie a partir de isoInicial ate isoAte.
// Limite de seguranca: 200 ocorrencias.
function _gerarDatasRepeticao(isoInicial, freq, isoAte){
  const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const [y,m,d0]=isoInicial.split('-').map(Number);
  let cur=new Date(y,m-1,d0);
  let ate;
  if(isoAte){ const [ay,am,ad]=isoAte.split('-').map(Number); ate=new Date(ay,am-1,ad); }
  else { ate=new Date(y,m-1,d0); ate.setMonth(ate.getMonth()+3); }
  const datas=[]; let guard=0;
  while(cur<=ate && guard<200){
    guard++;
    const dow=cur.getDay();
    if(freq==='diaria'){ if(dow>=1&&dow<=5) datas.push(iso(cur)); cur.setDate(cur.getDate()+1); }
    else if(freq==='semanal'){ datas.push(iso(cur)); cur.setDate(cur.getDate()+7); }
    else if(freq==='quinzenal'){ datas.push(iso(cur)); cur.setDate(cur.getDate()+14); }
    else if(freq==='mensal'){ datas.push(iso(cur)); cur.setMonth(cur.getMonth()+1); }
    else break;
  }
  return datas;
}

function abrirNovoEv(iso){
  _editEvId = null;
  _popularHorasSelects();
  // Limpa campos
  ['et','ei','ef','edesc'].forEach(id => { const el=document.getElementById(id); if(el) el.value=''; });
  const tipoEl = document.getElementById('ety'); if(tipoEl) tipoEl.selectedIndex = 0;
  const pes=document.getElementById('ev-pessoal'); if(pes) pes.checked=false;
  _toggleEvPessoal();
  // Repeticao disponivel so na criacao
  const rep=document.getElementById('ev-repete'); if(rep){ rep.value='nao'; rep.closest('.frow').style.display=''; }
  const ateW=document.getElementById('ev-repete-ate-wrap'); if(ateW) ateW.style.display='none';
  const ate=document.getElementById('ev-repete-ate'); if(ate) ate.value='';
  document.getElementById('ed').value = iso || '';
  _evParticipantes = [];
  const lista=document.getElementById('ev-partic-lista'); if(lista) lista.innerHTML='';
  // Restaura titulo padrao do modal e remove botao excluir se existir
  const titleEl = document.querySelector('#m-ev .mt');
  if(titleEl) titleEl.textContent = '📅 Novo Compromisso';
  const btnDel = document.getElementById('btn-excluir-ev');
  if(btnDel) btnDel.remove();
  openM('m-ev');
}

async function abrirEditarEv(id){
  if(!id) return;
  // Busca o evento pelo id
  let ev = _evCache.find(x => String(x.id) === String(id));
  if(!ev){
    // Refetch caso o cache esteja desatualizado
    try{
      const evs = await _agLerEventos();
      ev = evs.find(x => String(x.id) === String(id));
      _evCache = evs;
    }catch(e){}
  }
  if(!ev){ toast('Evento nao encontrado.','err'); return; }
  if(_agEhPessoal(ev) && !_agEhDono(ev)){ toast('Horário ocupado: compromisso pessoal de '+_agDonoPrimeiroNome(ev)+'.',''); return; }
  if((ev.agenda||'nsp')==='juridico'){ toast('Este compromisso é da agenda do jurídico — abra e edite no Sistema Jurídico (Agenda).',''); return; }
  if(ev.origem_id){   // café de parceria: a fonte é o site
    const abrirSite = confirm((ev.titulo||'Café de parceria')+'\n'+String(ev.data||'').slice(0,10).split('-').reverse().join('/')+' · '+(ev.hora_inicio||'')+(ev.hora_fim?'–'+ev.hora_fim:'')+'\n\n'+(ev.descricao||'')+'\n\nParticipantes: '+(ev.responsavel||'—')+'\n\nPara remarcar ou cancelar, use o site (Área do Corretor → Parcerias).\n\nAbrir o site agora?');
    if(abrirSite && ev.link) window.open(ev.link,'_blank');
    return;
  }
  _editEvId = id;
  _popularHorasSelects();
  // Preenche o modal
  document.getElementById('et').value   = ev.titulo || '';
  document.getElementById('ed').value   = _normDate(ev.data || ev.Data) || '';
  _setHoraSelect('ei', ev.hora_inicio);
  _setHoraSelect('ef', ev.hora_fim);
  const ehPessoal = String(ev.tipo||'').toLowerCase()==='pessoal';
  const pes=document.getElementById('ev-pessoal'); if(pes) pes.checked=ehPessoal;
  _toggleEvPessoal();
  // Repeticao so aparece ao CRIAR — ao editar, esconde a linha inteira
  const repEl=document.getElementById('ev-repete');
  if(repEl){ repEl.value='nao'; const fr=repEl.closest('.frow'); if(fr) fr.style.display='none'; }
  const tipoEl = document.getElementById('ety'); if(tipoEl) tipoEl.value = ev.tipo || '';
  const descEl = document.getElementById('edesc'); if(descEl) descEl.value = ev.descricao || '';
  // Limpa participantes anteriores e adiciona os atuais
  _evParticipantes = String(ev.responsavel||'').split(',').map(s=>s.trim()).filter(Boolean);
  const lista = document.getElementById('ev-partic-lista');
  if(lista){
    lista.innerHTML = '';
    _evParticipantes.forEach(nome => {
      const chip = document.createElement('span');
      chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;padding:4px 10px;background:#dbeafe;color:#1d4ed8;border-radius:99px;font-size:12px;font-weight:500';
      chip.innerHTML = `${nome} <button onclick="remParticipante('${nome.replace(/'/g,"\\'")}',this.parentElement)" style="background:none;border:none;cursor:pointer;color:#1d4ed8;font-size:13px;padding:0">×</button>`;
      lista.appendChild(chip);
    });
  }
  // Adiciona botao Excluir no modal se ainda nao existir
  const footer = document.querySelector('#m-ev .mf');
  if (footer && !document.getElementById('btn-excluir-ev')){
    const btn = document.createElement('button');
    btn.id = 'btn-excluir-ev';
    btn.className = 'btn btn-o';
    btn.style.cssText = 'color:var(--danger);margin-right:auto';
    btn.textContent = '🗑️ Excluir';
    btn.onclick = excluirEv;
    footer.insertBefore(btn, footer.firstChild);
  }
  // Altera titulo do modal
  const titleEl = document.querySelector('#m-ev .mt');
  if(titleEl) titleEl.textContent = '✏️ Editar Compromisso';
  openM('m-ev');
}

async function excluirEv(){
  if(!_editEvId){ closeM('m-ev'); return; }
  // Faz parte de uma serie repetida? Oferece excluir so este ou todos.
  const ev = (_evCache||[]).find(x => String(x.id)===String(_editEvId));
  const grupo = ev && ev.repete_grupo;
  try{
    if (grupo){
      const todos = confirm('Este compromisso se repete.\n\nOK = excluir TODA a série (todas as ocorrências).\nCancelar = excluir SÓ este dia.');
      if (todos){
        // apaga a serie inteira de uma vez (delete where repete_grupo)
        await fetch(SBU+'/rest/v1/agenda_eventos?repete_grupo=eq.'+grupo, {method:'DELETE', headers:hdr()});
        toast('🗑️ Série inteira excluída.','ok');
      } else {
        await _agExcluirEvento(_editEvId);
        toast('🗑️ Ocorrência excluída.','ok');
      }
    } else {
      if(!confirm('Excluir este compromisso? Esta acao nao pode ser desfeita.')) return;
      await _agExcluirEvento(_editEvId);
      toast('🗑️ Compromisso excluído.','ok');
    }
    closeM('m-ev');
    _editEvId = null;
    renderAg();
  }catch(e){
    console.error('[excluirEv]',e);
    toast('Erro ao excluir: '+e.message,'err');
  }
}

let _saveEvBusy = false;
let _saveEvSafetyTimer = null;
async function saveEv(){
  if(_saveEvBusy){
    console.log('[saveEv] ja em andamento — ignorando duplo clique');
    return;
  }
  _saveEvBusy = true;
  clearTimeout(_saveEvSafetyTimer);
  _saveEvSafetyTimer = setTimeout(()=>{
    console.warn('[saveEv] safety timeout — liberando _saveEvBusy');
    _saveEvBusy = false;
  }, 50000);   // > timeout de escrita (45s) pra nao liberar duplo-clique antes da resposta
  console.log('[saveEv] iniciando', _editEvId ? '(EDIT id='+_editEvId+')' : '(CREATE)');
  // Sessão válida ANTES de gravar: o token vence em 1h; sem renovar, a escrita
  // cai pra chave anônima e o RLS bloqueia — era a causa de "não salva de novo".
  if (typeof renovarSessaoSupabase === 'function') {
    const okSess = await renovarSessaoSupabase();
    if (!okSess) {
      toast('Sua sessão expirou. Recarregue a página (F5) e entre de novo para salvar.','err');
      _saveEvBusy = false; clearTimeout(_saveEvSafetyTimer); return;
    }
  }
  const ti=document.getElementById('et')?.value?.trim();
  const dataVal=document.getElementById('ed')?.value;
  console.log('[saveEv] titulo:', ti, 'data:', dataVal);
  if(!ti){toast('Informe o título.','err'); _saveEvBusy=false; return;}
  if(!dataVal){toast('Informe a data.','err'); _saveEvBusy=false; return;}
  // Compromisso pessoal: dono = usuario atual, tipo "Pessoal" (marca que
  // a renderizacao usa pra so mostrar pro dono). Nao tem participantes.
  const ehPessoal = !!document.getElementById('ev-pessoal')?.checked;
  const partArr = (typeof _evParticipantes !== 'undefined' && _evParticipantes) ? _evParticipantes : [];
  const participantes = ehPessoal
    ? (CUR?.nome || '')
    : (partArr.length ? partArr.join(', ') : (CUR?.nome || ''));
  const payload = {
    titulo:ti,
    data:dataVal,
    hora_inicio:document.getElementById('ei')?.value || '',
    hora_fim:document.getElementById('ef')?.value || '',
    tipo: ehPessoal ? 'Pessoal' : (document.getElementById('ety')?.value || ''),
    descricao:document.getElementById('edesc')?.value || '',
    responsavel:participantes
  };
  // CREATE precisa de id novo; UPDATE usa o id existente
  if (!_editEvId) payload.id = Date.now();
  console.log('[saveEv] payload final:', JSON.stringify(payload));

  // Repeticao (so na criacao): materializa uma ocorrencia por data.
  const repFreq = !_editEvId ? (document.getElementById('ev-repete')?.value || 'nao') : 'nao';
  try{
    let resp;
    if (repFreq !== 'nao'){
      const ate = document.getElementById('ev-repete-ate')?.value || '';
      const datas = _gerarDatasRepeticao(dataVal, repFreq, ate);
      if (!datas.length){ toast('Nenhuma data gerada — confira o período.','err'); _saveEvBusy=false; clearTimeout(_saveEvSafetyTimer); return; }
      const grupo = Date.now();
      const base = grupo;
      for (let k=0; k<datas.length; k++){
        await _agCriarEvento({ ...payload, id: base + k, data: datas[k], repete_grupo: grupo });
      }
      resp = {success:true, id:base, serie:datas.length};
    } else if (_editEvId){
      // Grava no Supabase (era Apps Script). Instantaneo e confiavel.
      resp = await _agAtualizarEvento(_editEvId, payload);
    } else {
      resp = await _agCriarEvento(payload);   // payload.id ja = Date.now()
    }
    console.log('[saveEv] resposta:', resp);
    if (!resp || resp.success === false) {
      throw new Error(resp?.error || resp?.erro || 'falha ao gravar');
    }
    if (!_editEvId && !resp.id) throw new Error('nao retornou id no create');

    if (typeof _evParticipantes !== 'undefined') _evParticipantes=[];
    const acao = resp.serie ? `criado — ${resp.serie} ocorrências` : (_editEvId ? 'atualizado' : 'adicionado');
    _editEvId = null;
    closeM('m-ev');
    // Restaura titulo padrao do modal e remove botao excluir
    const titleEl = document.querySelector('#m-ev .mt');
    if(titleEl) titleEl.textContent = '📅 Novo Compromisso';
    const btnDel = document.getElementById('btn-excluir-ev');
    if(btnDel) btnDel.remove();
    toast(`✅ Compromisso ${acao}!`,'ok');
    renderAg();
  }catch(e){
    console.error('[saveEv] erro final:', e);
    toast('Erro ao salvar: '+(e.message||e),'err');
  }finally{
    _saveEvBusy = false;
    clearTimeout(_saveEvSafetyTimer);
  }
}


// Cinto-e-suspensorio: popula os selects de hora assim que a pagina
// carrega, pra nunca ficarem vazios (qualquer caminho de abertura do
// modal funciona, mesmo se nao passar por abrirNovoEv).
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => { try { _popularHorasSelects(); } catch(_){} });
}

// ─── AGENDA NO CELULAR (23/10/2026) ─────────────────────────────────
// Link pessoal de assinatura (.ics): o calendário do iPhone/Google mostra os compromissos da pessoa
// (os dela, os pessoais e as reuniões fixas de que participa). Só leitura. Monta: função agenda-ics
// no site do jurídico; token: RPC agenda_feed_token (sql/2026-10-23-agenda-celular.sql).
async function abrirAgendaCelular(renovar){
  let tok;
  try {
    const r = await fetch(SBU + '/rest/v1/rpc/agenda_feed_token', { method:'POST', headers: hdr(), body: JSON.stringify({ renovar: !!renovar }) });
    if (!r.ok) throw new Error((await r.json().catch(()=>({}))).message || ('HTTP ' + r.status));
    tok = await r.json();
  } catch(e) { toast('Não consegui gerar o link: ' + e.message, 'err'); return; }
  const https = `${JURIDICO_ORIGIN}/.netlify/functions/agenda-ics?t=${tok}`;
  const webcal = https.replace(/^https:/, 'webcal:');
  let m = document.getElementById('m-ag-cel');
  if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-ag-cel'; document.body.appendChild(m); m.addEventListener('click', e => { if (e.target === m) m.classList.remove('open'); }); }
  m.innerHTML = `<div class="modal" style="width:620px">
    <div class="mh"><div class="mt">📱 Agenda no celular</div><button class="mc" onclick="closeM('m-ag-cel')">×</button></div>
    <div class="mb" style="font-size:13px">
      <div style="color:var(--muted);margin-bottom:12px">Seus compromissos do portal aparecem no calendário do celular, junto com os seus: os eventos em que você participa, os pessoais 🔒 e as reuniões fixas da pauta. Atualiza sozinho (no iPhone, a cada 15 min a 1 h; no Google, algumas horas). É só leitura: o que você criar no celular não vai para o portal.</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
        <div id="ag-cel-qr" style="width:170px;height:170px;border:1px solid var(--borda);border-radius:10px;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px">gerando QR…</div>
        <div style="flex:1;min-width:240px">
          <div style="font-weight:700;margin-bottom:4px">iPhone</div>
          <div>Aponte a câmera para o QR code e toque em <b>Assinar</b>. Ou: Ajustes → Calendário → Contas → Adicionar Conta → Outra → <b>Adicionar Calendário Assinado</b> e cole o link.</div>
          <div style="font-weight:700;margin:10px 0 4px">Android / Google Agenda</div>
          <div>No computador, abra <b>calendar.google.com</b> → “Outras agendas” <b>+</b> → <b>Do URL</b> → cole o link. Ela aparece sozinha no app Google Agenda do celular.</div>
        </div>
      </div>
      <div class="fg" style="margin-top:14px"><label>Seu link (pessoal — não compartilhe)</label>
        <div style="display:flex;gap:6px"><input id="ag-cel-link" readonly value="${https}" style="flex:1;font-size:12px;padding:8px;border:1.5px solid var(--borda);border-radius:8px">
        <button class="btn btn-o" onclick="navigator.clipboard.writeText(document.getElementById('ag-cel-link').value).then(()=>toast('Link copiado.','ok'))">Copiar</button></div></div>
      <div style="font-size:12px;color:var(--muted)">Se o link vazar, gere um novo: o antigo para de funcionar e é preciso assinar de novo no celular.</div>
    </div>
    <div class="mf"><button class="btn btn-o" style="margin-right:auto" onclick="if(confirm('Gerar um link novo? O atual para de funcionar no celular.')) abrirAgendaCelular(true)">Gerar novo link</button>
      <a class="btn btn-o" href="${webcal}" style="text-decoration:none">Assinar neste aparelho</a>
      <button class="btn btn-p" onclick="closeM('m-ag-cel')">Fechar</button></div>
  </div>`;
  m.classList.add('open');
  try {
    if (typeof qrcode !== 'function') await new Promise((ok, falha) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'; s.onload = ok; s.onerror = falha; document.head.appendChild(s); });
    const q = qrcode(0, 'M'); q.addData(webcal); q.make();
    document.getElementById('ag-cel-qr').innerHTML = q.createSvgTag({ cellSize: 3, margin: 2 });
  } catch(_) { const el = document.getElementById('ag-cel-qr'); if (el) el.textContent = 'QR indisponível — use o link'; }
  if (renovar) toast('Link novo gerado. Assine de novo no celular.', 'ok');
}

// ── Google Agenda dentro da Agenda do portal (07/12/2026) ──
// Só leitura, só para a própria pessoa. A pessoa cola o "Endereço secreto no formato iCal" do Google;
// a função agenda-google (site do jurídico) guarda o link e devolve só os eventos da semana.
const AG_GOOGLE_FN = `${JURIDICO_ORIGIN}/.netlify/functions/agenda-google`;
const _agG = { conectado: null, cache: {}, pend: {}, erro: '' };
const _agEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function _agGoogleChamar(body) {
  const r = await fetch(AG_GOOGLE_FN, { method: 'POST', headers: { Authorization: hdr().Authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || ('HTTP ' + r.status));
  return j;
}
// Devolve o que já está em cache e, se faltar, busca e redesenha a agenda quando chegar (não trava a tela).
function _agGoogleDaSemana(days) {
  if (_agG.conectado === false) return [];
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const de = iso(days[0]), ate = iso(days[days.length - 1]), k = de + '|' + ate, c = _agG.cache[k];
  if ((!c || Date.now() - c.t > 5 * 60e3) && !_agG.pend[k]) {
    _agG.pend[k] = true; const semana = wkO;
    _agGoogleChamar({ acao: 'eventos', de, ate }).then(j => {
      _agG.conectado = j.conectado !== false; _agG.erro = j.ok === false ? (j.erro || '') : '';
      const antes = c ? JSON.stringify(c.eventos) : '[]';
      _agG.cache[k] = { t: Date.now(), eventos: Array.isArray(j.eventos) ? j.eventos : [] };
      if (_agG.erro && typeof toast === 'function' && !c) toast('Google Agenda: ' + _agG.erro, 'err');
      if (semana === wkO && JSON.stringify(_agG.cache[k].eventos) !== antes && document.getElementById('p-agenda')?.classList.contains('active')) renderAg();
    }).catch(e => console.warn('[agenda] Google:', e.message)).finally(() => { delete _agG.pend[k]; });
  }
  return c ? c.eventos : [];
}
async function abrirGoogleAgenda() {
  let m = document.getElementById('m-ag-google');
  if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-ag-google'; document.body.appendChild(m); m.addEventListener('click', e => { if (e.target === m) m.classList.remove('open'); }); }
  m.innerHTML = `<div class="modal" style="width:620px"><div class="mh"><div class="mt">🗓️ Google Agenda no portal</div><button class="mc" onclick="closeM('m-ag-google')">×</button></div>
    <div class="mb" style="font-size:13px" id="ag-g-corpo">Carregando…</div></div>`;
  m.classList.add('open');
  let st = {}; try { st = await _agGoogleChamar({ acao: 'status' }); } catch (e) { st = { erroStatus: e.message }; }
  const dt = v => v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  document.getElementById('ag-g-corpo').innerHTML = `
    ${st.erroStatus ? `<div style="color:#b91c1c;margin-bottom:10px">Não consegui consultar: ${_agEsc(st.erroStatus)}</div>` : ''}
    ${st.conectado ? `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:10px;margin-bottom:12px">✅ <b>Conectado</b> desde ${dt(st.salvo_em)} · última leitura ${dt(st.ultimo_ok)}
      ${st.ultimo_erro ? `<div style="color:#b91c1c;margin-top:4px">Último erro: ${_agEsc(st.ultimo_erro)}</div>` : ''}</div>` : ''}
    <div style="color:var(--muted);margin-bottom:10px">Os eventos do <b>seu</b> Google Agenda aparecem na sua Agenda do portal, em azul com a etiqueta <b>Google</b>. Só você vê. É só leitura: para mudar um evento, mude no Google — o portal atualiza em até 5 minutos.</div>
    <div style="font-weight:700;margin-bottom:4px">Como pegar o endereço</div>
    <ol style="margin:0 0 12px 18px;padding:0;line-height:1.6">
      <li>Abra <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener">as configurações do Google Agenda</a> (no computador).</li>
      <li>À esquerda, em <b>Configurações das minhas agendas</b>, clique na sua agenda.</li>
      <li>Desça até <b>Integrar agenda</b> e copie o <b>Endereço secreto no formato iCal</b> (o último da seção, termina em <code>.ics</code>).</li>
      <li>Cole aqui embaixo e clique em <b>Conectar</b>.</li>
    </ol>
    <div class="fg"><label>${st.conectado ? 'Trocar o endereço' : 'Endereço secreto no formato iCal'}</label>
      <input id="ag-g-url" type="password" autocomplete="off" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" style="width:100%;font-size:12px;padding:8px;border:1.5px solid var(--borda);border-radius:8px"></div>
    <div style="font-size:12px;color:var(--muted)">O endereço é guardado no servidor e não volta mais para a tela. Se ele vazar, o Google tem a opção <b>Redefinir</b> ao lado dele — depois é só colar o novo aqui.</div>
    <div id="ag-g-msg" style="margin-top:8px;font-size:12px"></div>
    <div class="mf" style="padding:14px 0 0">
      ${st.conectado ? `<button class="btn btn-o" style="margin-right:auto;color:#b91c1c" onclick="desconectarGoogleAgenda()">Desconectar</button>` : ''}
      <button class="btn btn-o" onclick="closeM('m-ag-google')">Fechar</button>
      <button class="btn btn-p" id="ag-g-btn" onclick="salvarGoogleAgenda()">Conectar</button></div>`;
}
async function salvarGoogleAgenda() {
  const url = (document.getElementById('ag-g-url')?.value || '').trim(), msg = document.getElementById('ag-g-msg'), btn = document.getElementById('ag-g-btn');
  if (!url) { msg.innerHTML = '<span style="color:#b91c1c">Cole o endereço primeiro.</span>'; return; }
  btn.disabled = true; msg.textContent = 'Lendo sua agenda no Google…';
  try {
    const j = await _agGoogleChamar({ acao: 'salvar', url });
    if (!j.ok) throw new Error(j.erro || 'não deu');
    _agG.conectado = true; _agG.cache = {};
    closeM('m-ag-google'); toast(`Google Agenda conectado — ${j.proximos} compromisso(s) nas próximas 4 semanas.`, 'ok'); renderAg();
  } catch (e) { msg.innerHTML = '<span style="color:#b91c1c">' + _agEsc(e.message) + '</span>'; btn.disabled = false; }
}
async function desconectarGoogleAgenda() {
  if (!confirm('Desconectar o Google Agenda? Os eventos do Google somem da sua Agenda do portal.')) return;
  try { await _agGoogleChamar({ acao: 'remover' }); _agG.conectado = false; _agG.cache = {}; closeM('m-ag-google'); toast('Google Agenda desconectado.', 'ok'); renderAg(); }
  catch (e) { toast('Não consegui desconectar: ' + e.message, 'err'); }
}
