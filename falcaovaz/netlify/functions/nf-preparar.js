// Prepara as notas do mês dos locadores que emitem (03/12/2026). Financeiro (rpc financeiro_pode).
//   POST {competencia:'AAAA-MM'} → cria em nf_notas uma nota 'pronta' por cobrança PAGA do mês (vencimento no mês) × locador emissor,
//   com o aluguel da parte dele (linhas "Aluguel" + bonificação/desconto do repasse). Não mexe em nota já existente.
//   Também completa CPF/CNPJ do emissor a partir de fin_contratos.locadores.
// Base da nota = só aluguel (sem condomínio/IPTU/seguro repassados) — A CONFIRMAR COM O CONTADOR.
const C = require('./nf-core.js');
const brl = v => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
exports.handler = async (event) => {
  const a = await C.abrir(event, 'financeiro_pode'); if (a.fim) return a.fim;
  const { resp, rest, body } = a;
  const comp = String(body.competencia || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(comp)) return resp(400, { ok: false, erro: 'competência AAAA-MM' });
  const todas = async p => { const out = []; for (let i = 0; i < 100000; i += 1000) { const j = await rest(p, { headers: { Range: `${i}-${i + 999}` } }).then(r => r.json()); if (!Array.isArray(j)) throw new Error(JSON.stringify(j).slice(0, 160)); out.push(...j); if (j.length < 1000) break; } return out; };
  try {
    const [cfg] = await rest('nf_config?select=valor&chave=eq.ambiente').then(r => r.json());
    const ambiente = (cfg && cfg.valor) || 'restrita';
    const emis = await todas('nf_emissores?select=locador_codigo,doc,situacao');
    const quem = new Map(emis.filter(e => e.situacao === 'emite').map(e => [e.locador_codigo, e]));
    if (!quem.size) return resp(200, { ok: true, criadas: 0, aviso: 'nenhum locador marcado como "emite"' });
    const [y, m] = comp.split('-').map(Number), fim = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const movs = await todas(`fin_movimentos?select=codigo,contrato,vencimento,pagamento,repasses&tipo_cliente=eq.Locatário&vencimento=gte.${comp}-01&vencimento=lte.${fim}&pagamento=not.is.null`);
    const ctrs = new Map((await todas('fin_contratos?select=codigo,endereco,locatario_nome,locatario_doc,locadores')).map(c => [c.codigo, c]));
    const ja = new Set((await todas(`nf_notas?select=movimento,locador_codigo&competencia=eq.${comp}&ambiente=eq.${ambiente}`)).map(n => n.movimento + '|' + n.locador_codigo));
    const novas = [], docs = new Map(), semTomador = [];
    for (const mv of movs) {
      const ct = ctrs.get(mv.contrato) || {};
      for (const r of mv.repasses || []) {
        if (!quem.has(r.cliente) || ja.has(mv.codigo + '|' + r.cliente)) continue;
        const ls = (r.detalhes || []).filter(d => /^aluguel|bonifica|desconto/i.test(d.nome || ''));
        const valor = Math.round(-ls.reduce((s, d) => s + Number(d.valor || 0), 0) * 100) / 100;
        if (!(valor > 0)) continue;
        const loc = (ct.locadores || []).find(l => l.codigo === r.cliente) || {};
        if (loc.doc) docs.set(r.cliente, loc.doc);
        if (!ct.locatario_doc) semTomador.push(mv.contrato);
        const per = (ls.find(d => /^aluguel/i.test(d.nome || '')) || {}).descricao || '';
        novas.push({ competencia: comp, movimento: mv.codigo, contrato: mv.contrato, locador_codigo: r.cliente, percentual: loc.percentual || 100, valor,
          tomador_doc: ct.locatario_doc || '', tomador_nome: ct.locatario_nome || '', imovel: ct.endereco || '',
          descricao: `Locação do imóvel ${ct.endereco || ''} — ${per || 'aluguel ' + comp.split('-').reverse().join('/')} — R$ ${brl(valor)}`.slice(0, 1000),
          vencimento: mv.vencimento, pagamento: mv.pagamento, situacao: 'pronta', ambiente });
      }
    }
    for (let i = 0; i < novas.length; i += 500) {
      const r = await rest('nf_notas?on_conflict=movimento,locador_codigo,ambiente', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(novas.slice(i, i + 500)) });
      if (!r.ok) throw new Error('gravar notas ' + r.status + ' ' + (await r.text()).slice(0, 160));
    }
    for (const [cod, doc] of docs) {
      const e = quem.get(cod); if (e.doc === doc) continue;
      await rest(`nf_emissores?locador_codigo=eq.${cod}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ doc, tipo: doc.length === 14 ? 'PJ' : 'PF', atualizado_em: new Date().toISOString() }) });
    }
    return resp(200, { ok: true, criadas: novas.length, ambiente, sem_doc_inquilino: [...new Set(semTomador)].length });
  } catch (e) { return resp(500, { ok: false, erro: String(e.message).slice(0, 200) }); }
};
