-- 30/11/2026 — ÁREA DO FINANCEIRO, fase 4: conferência GUESS × IMOVIEW.
-- Base do Guess (export do Fabio, posição de 11/11/2026): boletos jan/2026–mar/2027 com eventos e repasse por proprietário,
-- e um resumo por contrato (cadastro de 29/09 + próximo boleto + proprietários do último repasse).
-- Carregada por ~/Downloads/guess-financeiro/trabalho/fase4/carregar.py (que roda este arquivo antes). Recarregar a cada backup novo do Guess.
-- A comparação roda na atualização do Imoview (financeiro-sync-background) e vira pontos do assunto "Guess × Imoview" em fin_alertas.

create table if not exists guess_fin_carga (
  id           integer primary key default 1 check (id = 1),
  dados_ate    date not null,
  carregado_em timestamptz not null default now(),
  resumo       jsonb not null default '{}'
);
create table if not exists guess_fin_contratos (
  contrato           integer primary key,               -- nº do Guess (= código auxiliar no Imoview)
  situacao           text not null default '',          -- cadastro do Guess (A = ativo)
  aluguel            numeric(12,2),                     -- valor do próximo boleto (dez/2026 em diante)
  bonificacao        numeric(12,2),
  proximo_vencimento date,
  dia_vencimento     integer,
  taxa_adm           numeric(8,3),
  taxa_intermediacao numeric(8,3),
  vigencia_ate       date,
  prox_reajuste      date,                              -- data-base do Guess (o portal rola para o próximo aniversário)
  indice             text not null default '',
  proprietarios      jsonb not null default '[]',       -- [{codigo, nome, pct}] do último repasse
  ultimo_pagamento   date,
  no_cadastro_set    boolean not null default false     -- false = contrato criado depois do export de 29/09
);
create table if not exists guess_fin_boletos (
  documento         text primary key,
  contrato          integer,
  competencia       text not null,                      -- AAAA-MM do vencimento
  vencimento        date not null,
  status            text not null default '',           -- P pago · A em aberto/previsto · E emitido · R
  pagamento         date,
  aluguel           numeric(12,2),
  bonificacao       numeric(12,2),
  acrescimo         numeric(12,2),
  desconto          numeric(12,2),
  iptu              numeric(12,2),
  irrf              numeric(12,2),
  total_pago        numeric(12,2),
  situacao_contrato text not null default '',
  eventos           jsonb not null default '[]',        -- [{evento, nome, valor, status, tipo, obs}] (status D = desconto/débito)
  repasses          jsonb not null default '[]'         -- [{divisor, proprietario, nome, pct, valor, pago_em, status}]
);
create index if not exists guess_fin_boletos_ctr on guess_fin_boletos (contrato, competencia);

alter table fin_alertas add column if not exists guess integer;   -- nº do Guess (pontos Guess × Imoview; contrato = 0 quando não há contrato ativo no Imoview)

alter table guess_fin_carga     enable row level security;
alter table guess_fin_contratos enable row level security;
alter table guess_fin_boletos   enable row level security;
drop policy if exists "financeiro le" on guess_fin_carga;
create policy "financeiro le" on guess_fin_carga     for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro le" on guess_fin_contratos;
create policy "financeiro le" on guess_fin_contratos for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro le" on guess_fin_boletos;
create policy "financeiro le" on guess_fin_boletos   for select to authenticated using (financeiro_pode());

notify pgrst, 'reload schema';
