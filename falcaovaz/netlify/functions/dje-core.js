// DOMICÍLIO JUDICIAL ELETRÔNICO (CNJ) — peças comuns de dje.js (tela) e dje-sync.js (agendada). 08/12/2026.
// Não é função para chamar direto. Swagger: https://gateway.cloud.pje.jus.br/domicilio-eletronico/swagger-ui/index.html
// Autenticação: OAuth client_credentials no SSO do PJe (credencial gerada no site do Domicílio pelo titular do e-CNPJ)
// + cabeçalho On-behalf-Of (CPF de quem consulta) + tenantId (da NovaSP, vem de GET /api/v1/eu).
// REGRA DO CNJ: GET /api/v1/comunicacoes só lista (não dá ciência). O PUT do inteiro teor REGISTRA A CIÊNCIA — só pela tela, com confirmação.
const N = require('./nf-core.js');   // cofre (cifrar/decifrar com NF_CERT_KEY) e abrir()

const API = 'https://gateway.cloud.pje.jus.br/domicilio-eletronico';
const SSO = 'https://sso.cloud.pje.jus.br/auth/realms/pje/protocol/openid-connect/token';
const CNPJ_NOVASP = '62407218000112';

function restServico() {
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY;
  if (!key) throw new Error('SUPABASE_KEY não configurada');
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  return (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
}

async function token({ clientId, clientSecret }) {
  const r = await fetch(SSO, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }) })
    .catch(e => { throw new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'o login do CNJ (SSO) não respondeu em 8 s' : 'não alcançou o login do CNJ: ' + e.message); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(r.status === 401 || /invalid_client/.test(j.error || '') ? 'credencial recusada pelo CNJ (client ou secret errado)' : `login no CNJ falhou (${r.status}${j.error_description ? ': ' + j.error_description : ''})`);
  return j.access_token;
}

async function chamar(ctx, metodo, caminho, { tenant = true } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(API + caminho, { method: metodo, signal: ctl.signal, headers: { Authorization: 'Bearer ' + ctx.token, 'On-behalf-Of': ctx.cpf, Accept: 'application/json',
      ...(tenant ? { tenantId: ctx.tenantId } : {}), ...(metodo === 'PUT' ? { 'Content-Type': 'application/json' } : {}) }, body: metodo === 'PUT' ? '{}' : undefined });
    const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch (e) { /* */ }
    if (!r.ok) {
      // 400 do CNJ = {mensagem, erros:[{campo: texto}]} — os detalhes estão em "erros" (09/12/2026)
      const det = json && Array.isArray(json.erros) ? json.erros.map(e => e && typeof e === 'object' ? Object.entries(e).map(([k, v]) => k + ': ' + v).join(', ') : String(e)).join('; ') : '';
      const msg = json && [json.message || json.mensagem || json.erro || (Array.isArray(json.errors) && json.errors.map(e => e.message || e).join('; ')), det].filter(Boolean).join(' — ');
      throw new Error(`CNJ respondeu ${r.status}${msg ? ': ' + String(msg).slice(0, 280) : ''}`);
    }
    return json;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'o CNJ demorou demais para responder' : e.message); }
  finally { clearTimeout(t); }
}

// tenant da NovaSP a partir do /eu (perfil cujo documento é o CNPJ da NovaSP; senão o primeiro)
async function descobrirTenant(ctx) {
  const eu = await chamar(ctx, 'GET', '/api/v1/eu', { tenant: false });
  const perfis = (eu && eu.perfis) || [];
  const p = perfis.find(x => String(x.documento || '').replace(/\D/g, '') === CNPJ_NOVASP) || perfis.find(x => x.tenantId);
  if (!p || !p.tenantId) throw new Error('o CNJ não devolveu a empresa (tenant) para este CPF — confira se o CPF está cadastrado como usuário da NovaSP no Domicílio');
  return { tenantId: p.tenantId, tenantNome: p.tenantName || (eu.pessoa && eu.pessoa.nome) || '' };
}

// abre o cofre e faz o login; devolve ctx pronto para chamar()
async function contexto(rest) {
  const [c] = await rest('dje_config?select=pacote,tenant_id&id=eq.1').then(r => r.json());
  if (!c) throw new Error('credencial do Domicílio ainda não foi cadastrada');
  const seg = N.decifrar(c.pacote);
  const ctx = { cpf: seg.cpf, token: await token(seg), tenantId: c.tenant_id };
  if (!ctx.tenantId) { const t = await descobrirTenant(ctx); ctx.tenantId = t.tenantId; }
  return ctx;
}

const juntaNomes = L => (Array.isArray(L) ? L : []).map(p => p && p.nome).filter(Boolean).join(', ').slice(0, 500) || null;
function linha(c) {
  const dados = { ...c }; delete dados.linksDocumentos; delete dados.linksDocumentosAdicionais;   // links só depois da ciência
  return {
    numero_comunicacao: String(c.numeroComunicacao), numero_processo: c.numeroProcesso || null, tipo: c.tipoComunicacao || null, tipo_intimacao: c.tipoIntimacao || null,
    tribunal: c.tribunalOrigem || null, vara: c.varaJudicial || null, orgao: c.orgaoLegal || null, uf: c.uf || null, instancia: c.instancia || null,
    classe: c.classe || null, assunto: c.assuntoComunicacao || c.assunto || null, autores: juntaNomes(c.autoresReclamantes), reus: juntaNomes(c.reus),
    parte_interessada: c.parteInteressada || null, data_comunicacao: c.dataComunicacao || null, data_final_ciencia: c.dataFinalCiencia || null,
    prazo: Number.isInteger(c.prazo) ? c.prazo : null, tipo_prazo: c.tipoPrazo || null, urgente: c.urgente || null, audiencia: c.audiencia || null,
    segredo: typeof c.segredoJustica === 'boolean' ? c.segredoJustica : null, motivo: c.motivoIntimacao || null, status: c.status || null,
    ciente: !!c.ciente, data_ciente: c.dataCiente || null, quem_ciente: c.nomeUsuarioCiente || c.usuarioCiente || null, ciencia_automatica: !!c.foiCienciaAutomatica,
    dados, atualizado_em: new Date().toISOString(),
  };
}

async function gravar(rest, lista) {
  if (!lista.length) return 0;
  const r = await rest('dje_comunicacoes?on_conflict=numero_comunicacao', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(lista.map(linha)) });
  if (!r.ok) throw new Error('não gravou as comunicações (' + r.status + ': ' + (await r.text()).slice(0, 150) + ')');
  return lista.length;
}

const isoDia = d => d.toISOString();   // ISO 8601 completo, com milissegundos e fuso (Z): sem o fuso o CNJ devolvia 400 (09/12/2026)
async function listar(ctx, params) {
  const out = [];
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ statusCiente: 'A', size: '100', page: String(page), ...params });
    const j = await chamar(ctx, 'GET', '/api/v1/comunicacoes?' + q);
    const d = (j && j.data) || []; out.push(...d);
    const tp = j && j.page && j.page.totalPages; if (!d.length || (tp != null && page + 1 >= tp)) break;
  }
  return out;
}

// sincroniza: janelas de 7 dias (limite do CNJ) para trás e reconsulta pelo processo as ainda em curso mais antigas
async function sincronizar(rest, ctx, { dias = 14 } = {}) {
  let total = 0; const fim = new Date();
  for (let ate = fim, feito = 0; feito < dias; feito += 7) {
    const de = new Date(ate.getTime() - 7 * 864e5 + 1000);
    total += await gravar(rest, await listar(ctx, { dataInicio: isoDia(de), dataFim: isoDia(ate) }));
    ate = de;
  }
  const limite = new Date(Date.now() - dias * 864e5).toISOString();
  const velhas = await rest(`dje_comunicacoes?select=numero_processo&status=eq.EM_CURSO&data_comunicacao=lt.${limite}&limit=20`).then(r => r.json()).catch(() => []);
  for (const p of [...new Set((velhas || []).map(v => v.numero_processo).filter(Boolean))]) total += await gravar(rest, await listar(ctx, { numeroProcesso: p }));
  await rest('dje_config?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ultimo_sync: new Date().toISOString(), ultimo_erro: null, tenant_id: ctx.tenantId }) });
  return total;
}

Object.assign(exports, { N, API, restServico, token, chamar, descobrirTenant, contexto, sincronizar, gravar, linha, CNPJ_NOVASP });
exports.handler = async () => ({ statusCode: 404, body: '' });
