// Instala o e-CNPJ A1 da NovaSP para a emissão das notas dos locadores (03/12/2026). Admin e Nogueira (rpc financeiro_lote_pode — 04/12: quem cuida é o Nogueira).
// O portal abre o .pfx no navegador com a senha (que não é enviada) e manda {certPem, keyPem, cadeia}. Aqui: confere o par,
// exige que seja e-CNPJ da NovaSP (raiz 62.407.218), cifra e grava em nf_certificado (sem leitura pelo portal).
const C = require('./nf-core.js');
const RAIZ_NOVASP = '62407218';
exports.handler = async (event) => {
  const a = await C.abrir(event, 'financeiro_lote_pode'); if (a.fim) return a.fim;
  const { resp, rest, body, quem } = a;
  try {
    const { certPem, keyPem } = body;
    if (!certPem || !keyPem || String(keyPem).length > 20000 || String(certPem).length > 40000) return resp(400, { ok: false, erro: 'arquivo inválido' });
    const c = C.lerCertificado(certPem, keyPem);
    if (!c.cnpj || !c.cnpj.startsWith(RAIZ_NOVASP)) return resp(400, { ok: false, erro: `este certificado não é da NovaSP (${c.titular || 'titular desconhecido'})` });
    if (new Date(c.validade) < new Date()) return resp(400, { ok: false, erro: 'certificado vencido em ' + c.validade.slice(0, 10) });
    const pacote = C.cifrar({ certPem: c.certPem, keyPem: String(keyPem), cadeia: c.cadeia });
    const r = await rest('nf_certificado?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 1, cnpj: c.cnpj, titular: c.titular, validade: c.validade, pacote, enviado_por: quem, enviado_em: new Date().toISOString() }) });
    if (!r.ok) return resp(500, { ok: false, erro: 'não gravou (' + r.status + ')' });
    return resp(200, { ok: true, cnpj: c.cnpj, titular: c.titular, validade: c.validade });
  } catch (e) { return resp(400, { ok: false, erro: String(e.message).slice(0, 200) }); }
};
