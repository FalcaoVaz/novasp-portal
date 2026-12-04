// NOTAS FISCAIS DOS LOCADORES (03/12/2026) — peças comuns das funções nf-*.js. Não é função para chamar direto (handler 404).
// A NovaSP emite a NFS-e de locação EM NOME do locador (procuração eletrônica da Receita, serviço NFS-e) com o e-CNPJ A1 dela.
// O certificado fica no banco CIFRADO (AES-256-GCM, chave NF_CERT_KEY só no Netlify). A senha do .pfx nunca sai do navegador:
// o portal abre o .pfx lá (node-forge) e manda só certificado + chave privada, que a função cifra na hora.
// Variáveis: SUPABASE_URL, SUPABASE_KEY, SUPABASE_ANON_KEY, NF_CERT_KEY (64 hex).
const crypto = require('crypto');

const ORIGENS = ['https://novasp.netlify.app'];
const cors = o => ({ 'Access-Control-Allow-Origin': ORIGENS.includes(o) || /^https:\/\/[a-z0-9-]+--novasp\.netlify\.app$/.test(o || '') ? o : ORIGENS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' });

// abre a requisição: CORS, JSON, Supabase (service) e quem é o usuário; `rpc` = função do banco que diz se pode (ex.: financeiro_lote_pode)
async function abrir(event, rpc) {
  const Hc = cors((event.headers || {}).origin);
  const resp = (s, o) => ({ statusCode: s, headers: { ...Hc, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  if (event.httpMethod === 'OPTIONS') return { fim: { statusCode: 204, headers: Hc, body: '' } };
  if (event.httpMethod !== 'POST') return { fim: resp(405, { ok: false }) };
  const sb = process.env.SUPABASE_URL || 'https://mqcduyvpuxdweqesgwrq.supabase.co', key = process.env.SUPABASE_KEY, anon = process.env.SUPABASE_ANON_KEY;
  if (!key || !anon) return { fim: resp(503, { ok: false, erro: 'configuração' }) };
  const auth = (event.headers || {}).authorization || '';
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return { fim: resp(401, { ok: false, erro: 'login' }) };
  const r = await fetch(`${sb}/rest/v1/rpc/${rpc}`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok || (await r.json()) !== true) return { fim: resp(403, { ok: false, erro: 'sem acesso' }) };
  const u = await fetch(`${sb}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } }).then(x => x.json()).catch(() => ({}));
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) { return { fim: resp(400, { ok: false, erro: 'json' }) }; }
  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rest = (p, o) => fetch(`${sb}/rest/v1/${p}`, { ...o, headers: { ...H, ...((o || {}).headers || {}) } });
  return { resp, rest, body, quem: (u && u.email) || '' };
}

// ── cofre do certificado ──
const chaveCofre = () => { const k = process.env.NF_CERT_KEY || ''; if (!/^[0-9a-f]{64}$/i.test(k)) throw new Error('NF_CERT_KEY não configurada no Netlify'); return Buffer.from(k, 'hex'); };
function cifrar(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chaveCofre(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function decifrar(b64) {
  const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', chaveCofre(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}
// confere o par certificado/chave e tira CNPJ, titular e validade (e-CNPJ ICP-Brasil: CN = "RAZÃO SOCIAL:CNPJ")
function lerCertificado(certPem, keyPem) {
  const pems = String(certPem || '').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  if (!pems.length) throw new Error('certificado ausente');
  const key = crypto.createPrivateKey(keyPem);
  const x = pems.map(p => new crypto.X509Certificate(p)).find(c => c.checkPrivateKey(key));
  if (!x) throw new Error('a chave privada não corresponde ao certificado');
  const cn = (String(x.subject).match(/CN=([^\n]+)/) || [])[1] || '';
  const cnpj = (cn.match(/:(\d{14})\s*$/) || [])[1] || '';
  return { x509: x, cnpj, titular: cn.replace(/:\d{14}\s*$/, '').trim(), validade: new Date(x.validTo).toISOString(), certPem: x.toString(), cadeia: pems };
}
async function carregarCertificado(rest) {
  const [c] = await rest('nf_certificado?select=cnpj,validade,pacote&id=eq.1').then(r => r.json());
  if (!c) throw new Error('certificado da NovaSP ainda não foi instalado');
  if (c.validade && new Date(c.validade) < new Date()) throw new Error('certificado da NovaSP vencido em ' + String(c.validade).slice(0, 10));
  const p = decifrar(c.pacote);
  return { cnpj: c.cnpj, certPem: p.certPem, keyPem: p.keyPem, cadeia: p.cadeia || [p.certPem] };
}

const digitos = s => String(s || '').replace(/\D/g, '');

// ── DPS (leiaute NFS-e Nacional 1.01 — ESPEC-DPS-LOCACAO.md em ~/Downloads/nota-fiscal-locadores) ──
// O XML é gerado JÁ CANÔNICO (C14N): sem espaços entre tags, sem elementos vazios, texto escapado como o C14N escapa.
// Assim o digest do infDPS pode ser calculado sobre a própria string (com o xmlns herdado declarado no infDPS).
const NS = 'http://www.sped.fazenda.gov.br/nfse', DS = 'http://www.w3.org/2000/09/xmldsig#';
const txt = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const limpa = (v, max) => String(v == null ? '' : v).normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
// t('a', 'x') → <a>x</a> ; t('a', [filhos]) → <a>…</a> ; vazio/nulo some
function t(nome, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.filter(Boolean).length)) return '';
  return `<${nome}>${Array.isArray(v) ? v.filter(Boolean).join('') : txt(v)}</${nome}>`;
}
const dec2 = v => (Math.round(Number(v) * 100) / 100).toFixed(2);
const pad = (v, n) => String(v).padStart(n, '0');
function dhAgoraSP(segAntes = 60) {   // AAAA-MM-DDThh:mm:ss-03:00, alguns segundos antes (E0008)
  const d = new Date(Date.now() - segAntes * 1000 - 3 * 3600e3), i = d.toISOString();
  return i.slice(0, 19) + '-03:00';
}
// Leiaute da produção restrita de 24/11/2026 (ESPEC-DPS-LOCACAO.md §8): cTribNac 990301 + IBSCBS/imovel/gLocacao + gUnidImob.
// d = { tpAmb, serie, nDPS, dCompet, cLocEmi, prest:{CNPJ, IM, opSimpNac, regApTribSN}, toma:{doc, nome, email},
//       imovel:{cLocPrestacao, inscImobFisc, CEP, xLgr, nro, xCpl, xBairro}, residencial, descricao, cIntContrib,
//       vTotOper (aluguel TOTAL do imóvel no mês), pCopropriedade (% do locador), dVencOrig, cst, cClassTrib, ajustes:[{tp, v}] }
// vServ = pCopropriedade × vTotOper (E0433, arredondamento half-even, tolerância R$ 0,01)
const halfEven2 = x => { const y = x * 100, f = Math.floor(y), r = y - f; const n = Math.abs(r - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(y); return n / 100; };
function montarDPS(d) {
  const tpInsc = d.prest.CNPJ ? '2' : '1', insc = pad(d.prest.CNPJ || d.prest.CPF, 14);
  const Id = 'DPS' + d.cLocEmi + tpInsc + insc + pad(d.serie, 5) + pad(d.nDPS, 15);
  if (!/^DPS\d{42}$/.test(Id)) throw new Error('Id da DPS inválido: ' + Id);
  const tdoc = digitos(d.toma.doc);
  const pCop = Math.round(Number(d.pCopropriedade || 100) * 100) / 100, vTot = halfEven2(Number(d.vTotOper));
  const vServ = halfEven2(pCop * vTot / 100);
  const ajustes = (d.ajustes || []).filter(x => x && Number(x.v) > 0);
  const inf = `<infDPS xmlns="${NS}" Id="${Id}">` + [
    t('tpAmb', d.tpAmb), t('dhEmi', dhAgoraSP()), t('verAplic', 'NSP-NFSe-1.0'), t('serie', String(Number(d.serie))), t('nDPS', String(d.nDPS)),
    t('dCompet', d.dCompet), t('tpEmit', '1'), t('finNFSe', '0'), t('cLocEmi', d.cLocEmi),
    t('prest', [d.prest.CNPJ ? t('CNPJ', d.prest.CNPJ) : t('CPF', d.prest.CPF), t('IM', d.prest.IM),
      t('regTrib', [t('opSimpNac', d.prest.opSimpNac || 1), Number(d.prest.opSimpNac) === 3 ? t('regApTribSN', d.prest.regApTribSN || 1) : '', t('regEspTrib', '0')])]),
    t('toma', [tdoc.length === 14 ? t('CNPJ', tdoc) : t('CPF', tdoc), t('xNome', limpa(d.toma.nome, 150)), t('email', limpa(d.toma.email, 80))]),
    t('indDest', '0'),
    t('serv', [t('locPrest', [t('cLocPrestacao', d.imovel.cLocPrestacao)]),
      t('cServ', [t('cTribNac', '990301'), t('cNBS', d.residencial ? '110021000' : '110022000'), t('cIntContrib', String(d.cIntContrib || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)), t('xDescServ', limpa(d.descricao, 1000))])]),
    t('valores', [t('vServPrest', [t('vServ', dec2(vServ))]),
      t('trib', [t('tribMun', [t('tribISSQN', '4'), t('tpRetISSQN', '1')]),
        t('totTrib', [Number(d.prest.opSimpNac) === 3 ? t('pTotTribSN', '0.00') : t('pTotTrib', [t('pTotTribFed', '0.00'), t('pTotTribEst', '0.00'), t('pTotTribMun', '0.00')])])])]),
    t('IBSCBS', [t('cIndOp', '020101'),
      t('imovel', [t('cMun', d.imovel.cLocPrestacao),
        t('gLocacao', [t('pCopropriedade', dec2(pCop)), t('vTotOper', dec2(vTot)), t('dVencOrig', d.dVencOrig)]),
        t('gUnidImob', [t('inscImobFisc', limpa(d.imovel.inscImobFisc, 30)),
          t('end', [t('CEP', digitos(d.imovel.CEP)), t('xLgr', limpa(d.imovel.xLgr, 255)), t('nro', limpa(d.imovel.nro || 'S/N', 60)), t('xCpl', limpa(d.imovel.xCpl, 156)), t('xBairro', limpa(d.imovel.xBairro, 60))]),
          ...ajustes.map(x => t('gAjusteBCLocImoveis', [t('tpAjusteBCLocImoveis', x.tp), t('vAjusteBCLocImoveis', dec2(x.v))]))])]),
      t('valores', [t('trib', [t('CST', d.cst), t('cClassTrib', d.cClassTrib)])])]),
  ].join('') + '</infDPS>';
  return { Id, inf, vServ };
}
// assinatura XMLDSig enveloped, C14N, sem prefixo (E1228); alg 'sha1' | 'sha256'
function assinar(raiz, versao, Id, inf, certPem, keyPem, alg = 'sha1') {
  const A = alg === 'sha256' ? { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', dig: 'http://www.w3.org/2001/04/xmlenc#sha256', h: 'sha256', s: 'RSA-SHA256' }
                             : { sig: DS + 'rsa-sha1', dig: DS + 'sha1', h: 'sha1', s: 'RSA-SHA1' };
  const digest = crypto.createHash(A.h).update(inf, 'utf8').digest('base64');
  const si = `<SignedInfo xmlns="${DS}"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod><SignatureMethod Algorithm="${A.sig}"></SignatureMethod>`
    + `<Reference URI="#${Id}"><Transforms><Transform Algorithm="${DS}enveloped-signature"></Transform><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms>`
    + `<DigestMethod Algorithm="${A.dig}"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const sv = crypto.createSign(A.s).update(si, 'utf8').sign(keyPem, 'base64');
  const b64 = String(certPem).match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/)[1].replace(/\s+/g, '');
  // no documento final o infDPS herda o xmlns da raiz e o SignedInfo herda o da Signature (canonicamente idênticos)
  const infDoc = inf.replace(` xmlns="${NS}"`, ''), siDoc = si.replace(` xmlns="${DS}"`, '');
  return `<?xml version="1.0" encoding="UTF-8"?><${raiz} xmlns="${NS}" versao="${versao}">${infDoc}<Signature xmlns="${DS}">${siDoc}<SignatureValue>${sv}</SignatureValue><KeyInfo><X509Data><X509Certificate>${b64}</X509Certificate></X509Data></KeyInfo></Signature></${raiz}>`;
}
// pedido de cancelamento (evento e101101) — autor = CNPJ do LOCADOR (o procurador não é autor)
function montarCancelamento({ tpAmb, chave, cnpjAutor, cMotivo = 1, xMotivo }) {
  const Id = 'PRE' + chave + '101101';
  const inf = `<infPedReg xmlns="${NS}" Id="${Id}">` + [t('tpAmb', tpAmb), t('verAplic', 'NSP-NFSe-1.0'), t('dhEvento', dhAgoraSP()), t('CNPJAutor', cnpjAutor), t('chNFSe', chave),
    t('e101101', [t('xDesc', 'Cancelamento de NFS-e'), t('cMotivo', cMotivo), t('xMotivo', limpa(xMotivo, 255))])].join('') + '</infPedReg>';
  return { Id, inf };
}

// ── API (Sefin Nacional) com mTLS = e-CNPJ da NovaSP ──
const https = require('https'), zlib = require('zlib');
const BASE = { restrita: 'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional', producao: 'https://sefin.nfse.gov.br/SefinNacional' };
const BASE_ADN = { restrita: 'https://adn.producaorestrita.nfse.gov.br', producao: 'https://adn.nfse.gov.br' };
function chamar(url, { method = 'GET', body, cert, timeout = 25000 } = {}) {
  return new Promise((ok, nok) => {
    const u = new URL(url), dados = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, cert: cert.cadeia.join('\n'), key: cert.keyPem, timeout,
      headers: { Accept: 'application/json', ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}) } }, res => {
      const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => {
        const raw = Buffer.concat(ch), s = raw.toString('utf8'); let json = null; try { json = JSON.parse(s); } catch (e) { /* */ }
        ok({ status: res.statusCode, json, texto: s.slice(0, 2000), raw, tipo: res.headers['content-type'] || '' });
      });
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado na Receita')));
    req.on('error', nok);
    if (dados) req.write(dados); req.end();
  });
}
const gzB64 = xml => zlib.gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
const unGzB64 = b64 => zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
const errosTxt = j => { const L = (j && (j.erros || j.Erros || j.errors)) || []; return Array.isArray(L) && L.length ? L.map(e => `${e.codigo || e.Codigo || ''} ${e.descricao || e.Descricao || ''}${e.complemento ? ' (' + e.complemento + ')' : ''}`.trim()).join(' · ') : ''; };

module.exports = { abrir, cifrar, decifrar, lerCertificado, carregarCertificado, digitos, montarDPS, assinar, montarCancelamento, chamar, gzB64, unGzB64, errosTxt, BASE, BASE_ADN };
module.exports.handler = async () => ({ statusCode: 404 });
