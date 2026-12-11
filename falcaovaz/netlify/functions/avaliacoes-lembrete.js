// Lembrete das avaliações trimestrais (11/12/2026 — reunião de líderes; pedido do Anderson). Agendada todo dia às 9h de SP (netlify.toml);
// só age em 2 dias de cada trimestre:
//  · 15 dias antes do fim do trimestre ('aviso15'): e-mail a cada líder com quem da equipe ainda não tem avaliação finalizada
//    (e, para os líderes que ainda montam a equipe, o lembrete de cadastrar);
//  · na véspera do fim ('vespera'): o mesmo aos líderes com pendência + resumo de todos os líderes para o Rodrigo.
// Começa no 1º trimestre de 2027 (INICIO). Cada envio fica em gestao_lembretes (não repete se a função rodar de novo).
// Variáveis: SUPABASE_URL, SUPABASE_KEY, RESEND_API_KEY. Teste local: event.teste = { data: 'AAAA-MM-DD' } não envia, só devolve o plano.
const INICIO = '2027-Q1';
const ESPERADOS = ['Anderson', 'Camille'];   // ainda montam a equipe no portal (até janeiro/2027)
const DIRETORIA = ['rodrigo@novasaopaulo.com.br'];
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const html = corpo => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1e293b;max-width:560px">${corpo}
<p style="margin-top:18px"><a href="https://novasp.netlify.app">Abrir o portal → Gestão → Avaliações</a></p>
<p style="font-size:12px;color:#64748b">Aviso automático do portal NovaSP. A avaliação pode ser a curta (metas + 3 perguntas), uma conversa registrada (texto ou anexo) ou a completa.</p></div>`;

exports.handler = async (event) => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, rk = process.env.RESEND_API_KEY;
  const teste = event && event.teste;
  const hoje = teste ? new Date(teste.data + 'T12:00:00Z') : new Date(Date.now() - 3 * 3600e3);   // data de SP
  const ano = hoje.getUTCFullYear(), q = Math.floor(hoje.getUTCMonth() / 3) + 1;
  const periodo = `${ano}-Q${q}`;
  const fim = new Date(Date.UTC(ano, q * 3, 0));                                                    // último dia do trimestre
  const dias = Math.round((fim - Date.UTC(ano, hoje.getUTCMonth(), hoje.getUTCDate())) / 864e5);
  const tipo = dias === 15 ? 'aviso15' : dias === 1 ? 'vespera' : null;
  if (!tipo || periodo < INICIO) return { statusCode: 204 };
  if (!key || (!rk && !teste)) return { statusCode: 503 };
  const H = { apikey: key, Authorization: 'Bearer ' + key };
  const get = qs => fetch(`${sb}/rest/v1/${qs}`, { headers: H }).then(r => { if (!r.ok) throw new Error(qs.split('?')[0] + ' ' + r.status); return r.json(); });
  if (!teste && (await get(`gestao_lembretes?select=id&periodo=eq.${periodo}&tipo=eq.${tipo}`)).length) return { statusCode: 200, body: 'já enviado' };

  const [vinc, avals, usuarios] = await Promise.all([
    get('gestao_liderados?ativo=eq.true&select=lider_id,colaborador_id&limit=5000'),
    get(`gestao_avaliacoes?periodo=eq.${periodo}&status=eq.finalizada&select=colaborador_id&limit=5000`),
    get('usuarios?select=id,nome,email,ativo&limit=5000'),
  ]);
  const U = {}; usuarios.forEach(u => U[u.id] = u);
  const feitas = new Set(avals.map(a => a.colaborador_id));
  const L = {}; vinc.forEach(v => (L[v.lider_id] = L[v.lider_id] || []).push(v.colaborador_id));
  const fimBr = fim.toISOString().slice(0, 10).split('-').reverse().join('/');
  const nomeTri = `${q}º trimestre de ${ano}`;
  const envios = [], resumo = [];

  for (const [lid, eq] of Object.entries(L)) {
    const lider = U[lid]; if (!lider || lider.ativo === false) continue;
    const pend = eq.filter(c => !feitas.has(c)).map(c => U[c]?.nome || '—').sort((a, b) => a.localeCompare(b));
    resumo.push({ nome: lider.nome, total: eq.length, pend });
    if (!pend.length || !lider.email) continue;
    envios.push({ to: [lider.email],
      subject: `${tipo === 'vespera' ? '⏰ Amanhã' : '📝 Faltam 15 dias'}: ${pend.length} avaliação(ões) do ${nomeTri}`,
      html: html(`<p>Olá, ${esc(String(lider.nome).split(' ')[0])}!</p>
        <p>${tipo === 'vespera' ? `<b>Amanhã (${fimBr})</b> fecha o ${nomeTri}` : `O ${nomeTri} fecha em <b>${fimBr}</b>`} e ainda falta avaliar <b>${pend.length}</b> de ${eq.length} pessoa(s) da sua equipe:</p>
        <ul>${pend.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
        <p>Pode ser rápido: a <b>curta</b> leva uns 5 minutos (as metas da pessoa + 3 perguntas). Se você já conversou do seu jeito, é só <b>registrar a conversa</b> com um resumo ou anexar suas anotações.</p>
        <p>A avaliação chega pronta à reunião trimestral de resultados; o que ficar pendente é cobrado na reunião quinzenal.</p>`) });
  }
  for (const nome of ESPERADOS) {
    const u = usuarios.find(x => x.nome === nome && x.ativo !== false);
    if (!u || L[u.id] || !u.email) continue;
    resumo.push({ nome, total: 0, pend: [] });
    envios.push({ to: [u.email], subject: '👥 Cadastre sua equipe no portal para as avaliações',
      html: html(`<p>Olá, ${esc(nome)}!</p><p>Sua equipe ainda não está cadastrada no portal. Leva um minuto: <b>Gestão → Meus Liderados → 👥 Montar minha equipe</b>, marque quem responde a você e salve.</p>
        <p>Depois, cadastre 1 ou 2 metas por pessoa (botão 🎯 Metas). O ${nomeTri} fecha em <b>${fimBr}</b>.</p>`) });
  }
  if (tipo === 'vespera') {
    const tot = resumo.reduce((s, r) => s + r.total, 0), falta = resumo.reduce((s, r) => s + r.pend.length, 0);
    envios.push({ to: DIRETORIA, subject: `📋 Avaliações do ${nomeTri}: ${tot - falta} de ${tot} feitas (fecha amanhã)`,
      html: html(`<p>Resumo por líder na véspera do fechamento (${fimBr}):</p><ul>${resumo.sort((a, b) => b.pend.length - a.pend.length || a.nome.localeCompare(b.nome)).map(r =>
        `<li><b>${esc(r.nome)}</b>: ${!r.total ? 'equipe não cadastrada' : r.pend.length ? `faltam ${r.pend.length} de ${r.total} (${r.pend.map(esc).join(', ')})` : `✅ ${r.total} de ${r.total}`}</li>`).join('')}</ul>
        <p>O detalhe fica em Gestão → Pendências das avaliações.</p>`) });
  }
  if (teste) return { statusCode: 200, body: JSON.stringify({ periodo, tipo, envios: envios.map(e => ({ to: e.to, subject: e.subject })) }) };

  let ok = 0;
  for (const e of envios) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Portal Nova São Paulo <avisos@novasaopaulo.com.br>', reply_to: DIRETORIA, ...e }) });
    if (r.ok) ok++; else console.error('[avaliacoes-lembrete]', r.status, (await r.text()).slice(0, 200));
  }
  await fetch(`${sb}/rest/v1/gestao_lembretes`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ periodo, tipo, enviados: ok, detalhe: resumo }) }).catch(() => {});
  console.log('[avaliacoes-lembrete]', periodo, tipo, envios.length, 'e-mails,', ok, 'enviados');
  return { statusCode: 200 };
};
