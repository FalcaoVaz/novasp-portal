// PROCESSOS ADMINISTRATIVOS (02/12/2026): lê a reclamação (PDF, foto ou print do Procon, Reclame Aqui, CRECI…) com o Claude e
// devolve os campos do formulário em ia_jobs (job 'job-padm-…'); a tela do jurídico consulta o job e preenche (a pessoa confere
// e salva). Função de FUNDO: só aceita quem é do jurídico (rpc eh_juridico com o token da pessoa). O arquivo já está no bucket
// privado 'processos-adm' (a tela sobe antes); aqui ele é baixado com a chave de serviço.
// POST {job_id, caminho?, mime?, texto?}   Variáveis: SUPABASE_URL, SUPABASE_KEY, SUPABASE_ANON_KEY, ANTHROPIC_API_KEY.
const ORGAOS = ['procon', 'reclame_aqui', 'creci', 'consumidor_gov', 'outro'];
const SCHEMA = { type: 'object', additionalProperties: false,
  required: ['orgao', 'orgao_nome', 'numero', 'link', 'reclamante', 'papel', 'area', 'contrato', 'imovel', 'corretor', 'assunto', 'descricao', 'data_abertura', 'data_ciencia', 'prazo_resposta', 'valor_pedido', 'observacao'],
  properties: {
    orgao: { type: 'string', enum: ORGAOS },
    orgao_nome: { type: 'string', description: 'detalhe do órgão (ex.: Procon-SP, Procon de Diadema, CRECI-SP 2ª Região) ou o nome quando orgao=outro' },
    numero: { type: 'string', description: 'nº do protocolo, da reclamação, da FA ou do processo; vazio se não houver' },
    link: { type: 'string', description: 'URL da reclamação, se aparecer; senão vazio' },
    reclamante: { type: 'string' },
    papel: { type: 'string', enum: ['', 'inquilino', 'proprietario', 'comprador', 'vendedor', 'candidato', 'terceiro'] },
    area: { type: 'string', enum: ['', 'locacao', 'vendas', 'administracao', 'outra'] },
    contrato: { type: 'string', description: 'nº de contrato citado, se houver' },
    imovel: { type: 'string', description: 'endereço ou referência do imóvel citado, se houver' },
    corretor: { type: 'string', description: 'corretor ou funcionário citado, se houver' },
    assunto: { type: 'string', description: 'uma linha, até 80 caracteres' },
    descricao: { type: 'string', description: 'resumo objetivo em 3 a 6 linhas: o que o reclamante alega e o que pede' },
    data_abertura: { type: 'string', description: 'AAAA-MM-DD da reclamação; vazio se não houver' },
    data_ciencia: { type: 'string', description: 'AAAA-MM-DD da notificação/recebimento pela imobiliária; vazio se não houver' },
    prazo_resposta: { type: 'string', description: 'AAAA-MM-DD do prazo para responder, se o documento indicar (data ou "N dias" contados da notificação); vazio se não houver' },
    valor_pedido: { type: 'string', description: 'valor pedido em reais, só números com ponto decimal (ex.: 3500.00); vazio se não houver' },
    observacao: { type: 'string', description: 'o que a pessoa do jurídico deve conferir (data incerta, prazo não informado etc.); vazio se nada' },
  } };
const SISTEMA = `Você recebe uma reclamação ou notificação de um órgão administrativo (Procon, Reclame Aqui, CRECI, Consumidor.gov ou outro) contra a
Nova São Paulo, imobiliária de São Paulo que vende, aluga e administra imóveis. Extraia os dados para o cadastro do jurídico.
Use só o que está no documento: não invente nomes, números ou datas. Campo sem informação fica vazio. Datas no formato AAAA-MM-DD.
Se o prazo vier em dias (ex.: "10 dias a contar do recebimento"), calcule a data a partir da data de ciência/notificação e diga em observacao que foi calculado.`;

exports.handler = async (event) => {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY, ak = process.env.ANTHROPIC_API_KEY;
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) { return { statusCode: 400 }; }
  const job = String(b.job_id || '');
  if (!/^job-padm-[A-Za-z0-9-]{8,60}$/.test(job) || !key || !anon || !ak) return { statusCode: 400 };
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const salvar = (o) => fetch(`${sb}/rest/v1/ia_jobs?on_conflict=job_id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ job_id: job, status: o.erro ? 'erro' : 'pronto', resultado: o.resultado || null, erro: o.erro || null, tokens: o.tokens || 0, modelo: o.modelo || null }) });
  try {
    // só o jurídico
    const auth = (event.headers || {}).authorization || '';
    const ok = /^Bearer [\w.-]{20,}$/.test(auth) && await fetch(`${sb}/rest/v1/rpc/eh_juridico`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' }).then(r => r.ok ? r.json() : false).catch(() => false);
    if (ok !== true) { await salvar({ erro: 'sem acesso (só o jurídico)' }); return { statusCode: 403 }; }
    const conteudo = [];
    const caminho = String(b.caminho || '');
    if (caminho) {
      if (!/^[\w\-./]{5,300}$/.test(caminho) || caminho.includes('..')) throw new Error('caminho do arquivo inválido');
      const r = await fetch(`${sb}/storage/v1/object/processos-adm/${caminho}`, { headers: { apikey: key, Authorization: 'Bearer ' + key } });
      if (!r.ok) throw new Error('não consegui ler o arquivo (' + r.status + ')');
      const mime = String(b.mime || r.headers.get('content-type') || '').split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 20 * 1048576) throw new Error('arquivo maior que 20 MB');
      const data = buf.toString('base64');
      if (mime === 'application/pdf') conteudo.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) conteudo.push({ type: 'image', source: { type: 'base64', media_type: mime, data } });
      else throw new Error('tipo de arquivo não aceito (' + mime + '): use PDF ou imagem');
    }
    const texto = String(b.texto || '').slice(0, 60000).trim();
    if (texto) conteudo.push({ type: 'text', text: 'Texto colado pela equipe (pode conter o link da reclamação):\n' + texto });
    if (!conteudo.length) throw new Error('nada para ler');
    conteudo.push({ type: 'text', text: `Hoje é ${new Date().toISOString().slice(0, 10)}. Extraia os dados desta reclamação.` });
    const resp = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'x-api-key': ak, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 4000, fallbacks: 'default', system: SISTEMA,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } }, messages: [{ role: 'user', content: conteudo }] }) });
    const j = await resp.json();
    if (!resp.ok) throw new Error('IA ' + resp.status + ': ' + JSON.stringify(j.error || j).slice(0, 200));
    if (j.stop_reason === 'refusal') throw new Error('a IA não leu este documento');
    const txt = (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    const dados = JSON.parse(txt);   // structured outputs garante JSON no schema
    await salvar({ resultado: JSON.stringify(dados), tokens: (j.usage || {}).output_tokens || 0, modelo: j.model });
    return { statusCode: 200 };
  } catch (e) {
    console.error('[padm-extrair]', e.message);
    await salvar({ erro: String(e.message).slice(0, 300) });
    return { statusCode: 500 };
  }
};
