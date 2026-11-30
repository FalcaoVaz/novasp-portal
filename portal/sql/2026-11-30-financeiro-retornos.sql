-- 30/11/2026 — ÁREA DO FINANCEIRO: RETORNO DO BANCO (subir os relatórios do Guess todo dia → conferência → baixa em lote no Imoview).
-- O financeiro sobe o PDF "Processamento do arquivo de retorno bancário" (boletos) e o "Retorno de pagamento eletrônico" (repasses).
-- O portal lê o PDF no próprio navegador (pdf.js), confere que a soma das linhas bate com o total impresso e guarda as linhas aqui.
-- Boletos liquidados viram um lote "baixa_boleto" (fin_lotes) executado pelo executor na aba do Imoview, como as outras correções.
-- Repasses: por enquanto só registro/consulta (o relatório traz 1 TED por proprietário somando contratos; falta o detalhe por contrato).

create table if not exists fin_retornos (
  id          bigserial primary key,
  tipo        text not null check (tipo in ('cobranca', 'repasse')),
  numero      text not null,                         -- nº do arquivo de retorno (cobrança) | PG-<data>-<total> (repasse)
  data        date,                                  -- processamento (cobrança) | pagamento (repasse)
  arquivo     text not null default '',              -- nome do PDF que subiram
  enviado_por text not null default '',
  enviado_em  timestamptz not null default now(),
  total       jsonb not null default '{}',           -- totais impressos no relatório (a leitura confere com eles)
  linhas      jsonb not null default '[]',           -- linhas lidas (repasse: sem agência/conta — não guardamos dado bancário)
  unique (tipo, numero)
);

alter table fin_retornos enable row level security;
drop policy if exists "financeiro le" on fin_retornos;
create policy "financeiro le" on fin_retornos for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro sobe" on fin_retornos;
create policy "financeiro sobe" on fin_retornos for insert to authenticated with check (financeiro_pode());
drop policy if exists "lote apaga retorno" on fin_retornos;
create policy "lote apaga retorno" on fin_retornos for delete to authenticated using (financeiro_lote_pode());

-- lote de baixa nasce de um retorno; um contrato pode ter 2 boletos no mesmo retorno → a chave do item passa a incluir depois->>'chave'
alter table fin_lotes add column if not exists retorno_id bigint references fin_retornos(id) on delete set null;
alter table fin_lote_itens drop constraint if exists fin_lote_itens_lote_id_contrato_key;
create unique index if not exists fin_lote_itens_lote_ctr_chave on fin_lote_itens (lote_id, contrato, (coalesce(depois->>'chave', '')));

notify pgrst, 'reload schema';
