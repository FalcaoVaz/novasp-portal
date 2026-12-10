// Emissão da NFS-e de locação EM NOME do locador (03/12/2026). Só admin e Nogueira (rpc financeiro_lote_pode).
//   POST {acao:'diagnostico'}           → testa o certificado na API (mTLS) e o convênio do município de São Paulo
//   POST {ids:[…]} (até 10)             → emite as notas 'pronta'/'erro' (DPS assinada com o e-CNPJ da NovaSP, procuradora)
//   POST {acao:'cancelar', id, motivo}  → evento e101101 (autor = CNPJ do locador)
// Ambiente em nf_config.ambiente ('restrita' = testes da Receita; 'producao'). Leiaute: ~/Downloads/nota-fiscal-locadores/ESPEC-DPS-LOCACAO.md
// Leiaute: produção restrita 24/11/2026 + esquemas 1.02 de 08/12/2026 (chave da NFS-e com série e letras) (cTribNac 990301, gLocacao/gUnidImob) — ESPEC §8. CST/cClassTrib em nf_config (200/200027 = redução 70%).
// PENDENTE DO CONTADOR: 200027 × 221001, redutor social, dCompet (hoje = vencimento), base (só aluguel).
const C = require('./nf-core.js');

const pick = (o, ...ks) => { for (const k of ks) { const v = o && o[k]; if (v != null && String(v).trim() !== '') return String(v).trim(); } return ''; };
// campos do imóvel como vêm do Imoview (fin_contratos.imovel — nomes ainda a conferir no 1º sync)
function imovelDe(ct) {
  const im = ct.imovel || {};
  const cidade = pick(im, 'cidade', 'nomecidade', 'municipio');
  return { CEP: C.digitos(pick(im, 'cep')), xLgr: pick(im, 'logradouro', 'rua', 'endereco') || String(ct.endereco || '').split(',')[0],
    nro: pick(im, 'numero', 'numeroimovel'), xCpl: pick(im, 'complemento'), xBairro: pick(im, 'bairro', 'nomebairro'),
    inscImobFisc: pick(im, 'inscricaoiptu', 'numeroiptu', 'iptu', 'inscricaomunicipal', 'numerocontribuinte'),
    cLocPrestacao: pick(im, 'codigoibge', 'ibge', 'codigomunicipio') || (!cidade || /s[aã]o paulo/i.test(cidade) ? '3550308' : ''), cidade };
}
const hojeSP = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

exports.handler = async (event) => {
  const a = await C.abrir(event, 'financeiro_lote_pode'); if (a.fim) return a.fim;
  const { resp, rest, body, quem } = a;
  try {
    const cfgL = await rest('nf_config?select=chave,valor').then(r => r.json());
    const cfg = Object.fromEntries((cfgL || []).map(c => [c.chave, c.valor]));
    // leiaute 1.02 (esquemas de 08/12/2026, testes e produção; 1.01 recusada). Se a Receita voltar atrás: nf_config versao_leiaute = '1.01'
    const VER = cfg.versao_leiaute || '1.02';
    const amb = cfg.ambiente === 'producao' ? 'producao' : 'restrita', tpAmb = amb === 'producao' ? 1 : 2, base = C.BASE[amb];
    const cert = await C.carregarCertificado(rest);

    if (body.acao === 'diagnostico') {   // 07/12: o convênio fica no ADN (parametrização), não na Sefin — testa os caminhos e resume cada um
      const adn = C.BASE_ADN[amb], falsa = '3'.repeat(50);
      const testes = [
        ['Convênio de São Paulo (ADN)', `${adn}/parametrizacao/parametros_municipais/3550308/convenio`],
        ['Convênio de São Paulo (ADN, sem prefixo)', `${adn}/parametrizacao/3550308/convenio`],
        ['Sefin — consulta de nota inexistente', `${base}/nfse/${falsa}`],
      ];
      const resultados = await Promise.all(testes.map(async ([nome, url]) => {
        const r = await C.chamar(url, { cert, timeout: 15000 }).catch(e => ({ status: 0, texto: e.message }));
        const html = /^\s*</.test(r.texto || '') && !r.json;
        return { nome, caminho: new URL(url).host + new URL(url).pathname, status: r.status,
          resposta: r.json || (html ? '(página de erro do servidor — caminho não existe)' : String(r.texto || '').slice(0, 400)) };
      }));
      return resp(200, { ok: true, ambiente: amb, resultados });
    }

    if (body.acao === 'cancelar') {
      const [n] = await rest(`nf_notas?select=*&id=eq.${Number(body.id)}`).then(r => r.json());
      if (!n || n.situacao !== 'emitida' || !n.chave) return resp(400, { ok: false, erro: 'só nota emitida pode ser cancelada' });
      const [e] = await rest(`nf_emissores?select=*&locador_codigo=eq.${n.locador_codigo}`).then(r => r.json());
      const cnpj = e.tipo === 'PJ' ? e.doc : e.cnpj_emissor;
      const motivo = String(body.motivo || '').trim(); if (motivo.length < 15) return resp(400, { ok: false, erro: 'motivo com pelo menos 15 letras' });
      const { Id, inf } = C.montarCancelamento({ tpAmb, chave: n.chave, cnpjAutor: cnpj, cMotivo: 1, xMotivo: motivo });
      const xml = C.assinar('pedRegEvento', VER, Id, inf, cert.certPem, cert.keyPem, cfg.assinatura || 'sha1');
      const r = await C.chamar(`${base}/nfse/${n.chave}/eventos`, { method: 'POST', body: { pedidoRegistroEventoXmlGZipB64: C.gzB64(xml) }, cert });
      if (r.status >= 200 && r.status < 300) {
        await rest(`nf_notas?id=eq.${n.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ situacao: 'cancelada', erro: 'cancelada: ' + motivo, atualizado_em: new Date().toISOString() }) });
        return resp(200, { ok: true });
      }
      return resp(200, { ok: false, erro: C.errosTxt(r.json) || `Receita respondeu ${r.status}: ${r.texto.slice(0, 200)}` });
    }

    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger).slice(0, 10);
    if (!ids.length) return resp(400, { ok: false, erro: 'nenhuma nota' });
    const notas = await rest(`nf_notas?select=*&id=in.(${ids.join(',')})&situacao=in.(pronta,erro)&ambiente=eq.${amb}`).then(r => r.json());
    const emis = new Map((await rest(`nf_emissores?select=*&locador_codigo=in.(${[...new Set(notas.map(n => n.locador_codigo))].join(',') || 0})`).then(r => r.json())).map(e => [e.locador_codigo, e]));
    const ctrs = new Map((await rest(`fin_contratos?select=codigo,endereco,destinacao,locatario_nome,locatario_doc,imovel&codigo=in.(${[...new Set(notas.map(n => n.contrato))].join(',') || 0})`).then(r => r.json())).map(c => [c.codigo, c]));
    let emitidas = 0, erros = 0;
    const marca = (id, o) => rest(`nf_notas?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...o, atualizado_em: new Date().toISOString() }) });
    const falha = async (n, msg) => { erros++; await marca(n.id, { situacao: 'erro', erro: String(msg).slice(0, 900), tentativas: (n.tentativas || 0) + 1 }); };
    const sucesso = async (n, j, chave) => {
      let xml = '', num = '';
      try { xml = j && j.nfseXmlGZipB64 ? C.unGzB64(j.nfseXmlGZipB64) : ''; num = (xml.match(/<nNFSe>(\d+)<\/nNFSe>/) || [])[1] || ''; } catch (e) { /* */ }
      emitidas++;
      await marca(n.id, { situacao: 'emitida', chave: chave || (j && j.chaveAcesso) || '', numero_nfse: num, xml_nfse: xml, erro: (j && j.alertas && j.alertas.length) ? 'alertas: ' + C.errosTxt({ erros: j.alertas }) : '', emitida_em: new Date().toISOString(), emitida_por: quem });
    };

    for (const n of notas) {
      try {
        const e = emis.get(n.locador_codigo), ct = ctrs.get(n.contrato) || {};
        if (!e || e.situacao !== 'emite') { await falha(n, 'locador não está marcado como "emite"'); continue; }
        if (amb === 'producao' && e.procuracao !== 'ativa') { await falha(n, 'procuração do locador não está ativa'); continue; }
        const cnpj = e.tipo === 'PJ' ? C.digitos(e.doc) : C.digitos(e.cnpj_emissor);
        if (cnpj.length !== 14) { await falha(n, e.tipo === 'PJ' ? 'CNPJ do locador ausente (vem do Imoview no sync)' : 'falta o CNPJ de IBS/CBS do locador pessoa física (aba Emissores)'); continue; }
        const tdoc = C.digitos(n.tomador_doc || ct.locatario_doc);
        if (![11, 14].includes(tdoc.length)) { await falha(n, 'CPF/CNPJ do inquilino ausente'); continue; }
        if (tdoc === cnpj) { await falha(n, 'inquilino e locador com o mesmo CNPJ'); continue; }
        const residencial = !/comerc|n[aã]o resid/i.test(ct.destinacao || '');
        // testes: sem definição do contador usa 200/200027 (Anexo VIII: locação, redução de 70%); produção exige a configuração
        const trib = cfg[residencial ? 'ibscbs_residencial' : 'ibscbs_comercial'] || (amb === 'restrita' ? { cst: '200', cClassTrib: '200027' } : null);
        if (!trib || !/^\d{3}$/.test(trib.cst || '') || !/^\d{6}$/.test(trib.cClassTrib || '')) { await falha(n, `falta definir CST/cClassTrib da locação ${residencial ? 'residencial' : 'comercial'} (contador)`); continue; }
        const im = imovelDe(ct), falta = [!/^\d{8}$/.test(im.CEP) && 'CEP', !im.xLgr && 'rua', !im.xBairro && 'bairro', !/^\d{7}$/.test(im.cLocPrestacao) && 'município (IBGE)'].filter(Boolean);
        if (falta.length) { await falha(n, 'endereço do imóvel incompleto no Imoview: falta ' + falta.join(', ')); continue; }

        // DPS já enviada antes (resposta perdida)? recupera em vez de reenviar
        if (n.id_dps) {
          const g = await C.chamar(`${base}/dps/${n.id_dps}`, { cert }).catch(() => null);
          const ch = g && g.status === 200 && g.json && (g.json.chaveAcesso || g.json.ChaveAcesso);
          if (ch) { const x = await C.chamar(`${base}/nfse/${ch}`, { cert }).catch(() => null); await sucesso(n, x && x.json, ch); continue; }
        }
        const nDPS = n.ndps || await rest('rpc/nf_proximo_ndps', { method: 'POST', body: JSON.stringify({ p_locador: e.locador_codigo }) }).then(r => r.json());
        if (!Number(nDPS)) throw new Error('não consegui numerar a DPS');
        const dCompet = [String(n.vencimento || '').slice(0, 10), hojeSP()].filter(Boolean).sort()[0];
        const { Id, inf } = C.montarDPS({ tpAmb, serie: cfg.serie || '1', nDPS, dCompet, cLocEmi: e.cod_mun || '3550308',
          prest: { CNPJ: cnpj, IM: e.im || '', opSimpNac: e.op_simp_nac || 1, regApTribSN: e.reg_ap_trib_sn },
          toma: { doc: tdoc, nome: n.tomador_nome || ct.locatario_nome || '' }, imovel: im, residencial, descricao: n.descricao || `Locação do imóvel ${n.imovel}`,
          cIntContrib: `C${n.contrato}M${n.movimento}`, cst: trib.cst, cClassTrib: trib.cClassTrib,
          // leiaute 24/11/2026: vTotOper = aluguel TOTAL do imóvel; vServ = pCopropriedade × vTotOper (a nota de cada coproprietário)
          pCopropriedade: Number(n.percentual) || 100, vTotOper: Math.round(Number(n.valor) * 10000 / (Number(n.percentual) || 100)) / 100,
          dVencOrig: String(n.vencimento || '').slice(0, 10) || undefined, ajustes: [] });   // redutor social (tp 04) etc.: só depois do contador
        const xml = C.assinar('DPS', VER, Id, inf, cert.certPem, cert.keyPem, cfg.assinatura || 'sha1');
        await marca(n.id, { situacao: 'emitindo', ndps: nDPS, id_dps: Id, tentativas: (n.tentativas || 0) + 1 });
        let r;
        try { r = await C.chamar(`${base}/nfse`, { method: 'POST', body: { dpsXmlGZipB64: C.gzB64(xml) }, cert }); }
        catch (err) { await falha(n, 'sem resposta da Receita (' + err.message + '). Tentar de novo: o portal confere se a nota chegou a ser gerada antes de reenviar.'); continue; }
        if (r.status >= 200 && r.status < 300 && r.json && (r.json.chaveAcesso || r.json.nfseXmlGZipB64)) { await sucesso(n, r.json); continue; }
        await falha(n, C.errosTxt(r.json) || `Receita respondeu ${r.status}: ${r.texto.slice(0, 300)}`);
      } catch (err) { await falha(n, err.message); }
    }
    return resp(200, { ok: true, ambiente: amb, emitidas, erros });
  } catch (e) { return resp(500, { ok: false, erro: String(e.message).slice(0, 200) }); }
};
