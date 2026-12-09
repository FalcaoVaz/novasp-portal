// DOMICÍLIO JUDICIAL ELETRÔNICO — ações das telas (08/12/2026). Peças comuns em dje-core.js.
//   POST {acao:'credencial', clientId, clientSecret, cpf}  → testa (login no CNJ + /eu) e guarda cifrado. Quem: dje_config_pode (admin, Nogueira, jurídico)
//   POST {acao:'sincronizar'}                               → busca agora (últimos 14 dias). Quem: jurídico
//   POST {acao:'inteiro-teor', numero}                      → REGISTRA A CIÊNCIA no CNJ e devolve os links. Quem: jurídico
const D = require('./dje-core.js');
const soDig = s => String(s || '').replace(/\D/g, '');

exports.handler = async (event) => {
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) { /* abrir() responde */ }
  const a = await D.N.abrir(event, body.acao === 'credencial' ? 'dje_config_pode' : 'eh_juridico'); if (a.fim) return a.fim;
  const { resp, rest, quem } = a;
  try {
    if (body.acao === 'credencial') {
      const clientId = String(body.clientId || '').trim(), clientSecret = String(body.clientSecret || '').trim(), cpf = soDig(body.cpf);
      if (!clientId || !clientSecret) return resp(400, { ok: false, erro: 'cole o client e o secret' });
      if (cpf.length !== 11) return resp(400, { ok: false, erro: 'CPF com 11 números' });
      const ctx = { cpf, token: await D.token({ clientId, clientSecret }) };
      const t = await D.descobrirTenant(ctx);
      const r = await rest('dje_config?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ id: 1, pacote: D.N.cifrar({ clientId, clientSecret, cpf }), cpf_final: cpf.slice(-3), tenant_id: t.tenantId, tenant_nome: t.tenantNome,
          enviado_por: quem, enviado_em: new Date().toISOString(), ultimo_erro: null }) });
      if (!r.ok) return resp(500, { ok: false, erro: 'não gravou (' + r.status + ')' });
      let n = null, erroSync = null;
      try { n = await D.sincronizar(rest, { ...ctx, tenantId: t.tenantId }, { dias: 14 }); }
      catch (e) { erroSync = e.message; await rest('dje_config?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ultimo_erro: String(e.message).slice(0, 300) }) }).catch(() => {}); }   // 09/12: o erro fica na tela
      return resp(200, { ok: true, empresa: t.tenantNome, comunicacoes: n, erroSync });
    }
    if (body.acao === 'sincronizar') {
      const ctx = await D.contexto(rest);
      try { return resp(200, { ok: true, comunicacoes: await D.sincronizar(rest, ctx, { dias: 14 }) }); }
      catch (e) { await rest('dje_config?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ultimo_erro: String(e.message).slice(0, 300) }) }); throw e; }
    }
    if (body.acao === 'inteiro-teor') {
      const numero = String(body.numero || '');
      const [c] = await rest(`dje_comunicacoes?select=numero_comunicacao,numero_processo,inteiro_teor&numero_comunicacao=eq.${encodeURIComponent(numero)}`).then(r => r.json());
      if (!c) return resp(404, { ok: false, erro: 'comunicação não encontrada' });
      if (c.inteiro_teor) return resp(200, { ok: true, inteiro_teor: c.inteiro_teor, jaAberta: true });
      const ctx = await D.contexto(rest);
      const j = await D.chamar(ctx, 'PUT', `/api/v1/processos/${encodeURIComponent(c.numero_processo)}/comunicacoes/${encodeURIComponent(c.numero_comunicacao)}`);
      const it = { linksDocumentos: (j && j.linksDocumentos) || [], linksDocumentosAdicionais: (j && j.linksDocumentosAdicionais) || [] };
      await rest(`dje_comunicacoes?numero_comunicacao=eq.${encodeURIComponent(numero)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ inteiro_teor: it, aberto_por: quem, aberto_em: new Date().toISOString(), status: 'INTEIRO_TEOR_OBTIDO', atualizado_em: new Date().toISOString() }) });
      // atualiza a situação oficial (ciente / data) logo em seguida, sem travar a resposta se o CNJ demorar
      try { await D.gravar(rest, (await D.chamar(ctx, 'GET', '/api/v1/comunicacoes?' + new URLSearchParams({ statusCiente: 'A', numeroProcesso: c.numero_processo, size: '100' }))).data || []); } catch (e) { /* fica para a próxima busca */ }
      return resp(200, { ok: true, inteiro_teor: it });
    }
    return resp(400, { ok: false, erro: 'ação' });
  } catch (e) { return resp(200, { ok: false, erro: String(e.message).slice(0, 300) }); }
};
