-- 01/12/2026 — ÁREA DO FINANCEIRO: PENDÊNCIAS GUESS × IMOVIEW (pedido do Rodrigo; dados da sessão da migração).
-- A cada backup do Guess, a sessão da migração gera um JSON (eventos não achados no Imoview, contratos do Guess sem contrato
-- no Imoview, eventos sem contrato, repasses sem conta). ~/Downloads/guess-financeiro/trabalho/fase4/carregar_pendencias.py
-- carrega aqui: insere os novos, mantém o que o financeiro já marcou e dá como resolvido (automático) o que sumiu da conferência.
-- Tela: Financeiro → Pendências Guess × Imoview (portal/js/31-financeiro.js). Acesso: financeiro_pode(); marcar = financeiro_pode().

create table if not exists fin_pendencias_guess (
  id               bigserial primary key,
  chave            text not null unique,             -- tipo|seq_guess (eventos) · tipo|contrato_guess · tipo|contrato_imoview
  tipo             text not null,                    -- evento_nao_achado | contrato_sem_imoview | evento_sem_contrato | repasse_sem_conta
  situacao         text not null default 'pendente' check (situacao in ('pendente', 'resolvido', 'nao_precisa')),
  automatico       boolean not null default false,   -- true = resolvido pela carga (o item saiu da conferência)
  comentario       text not null default '',
  decidido_por     text not null default '',
  decidido_em      timestamptz,
  contrato_guess   integer,
  contrato_imoview integer,
  vencimento       date,
  valor            numeric(14,2),
  motivo           text not null default '',          -- explicação da sessão da migração
  dados            jsonb not null default '{}',        -- o item completo do JSON
  primeira_carga   date,
  ultima_carga     date,
  atualizado_em    timestamptz not null default now()
);
create index if not exists fin_pendencias_guess_sit on fin_pendencias_guess (situacao, tipo);

create table if not exists fin_pendencias_guess_carga (
  id           integer primary key default 1 check (id = 1),
  gerado_em    date,
  fonte        text not null default '',
  carregado_em timestamptz not null default now(),
  resumo       jsonb not null default '{}'
);

alter table fin_pendencias_guess       enable row level security;
alter table fin_pendencias_guess_carga enable row level security;
drop policy if exists "financeiro le" on fin_pendencias_guess;
create policy "financeiro le" on fin_pendencias_guess for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro marca" on fin_pendencias_guess;
create policy "financeiro marca" on fin_pendencias_guess for update to authenticated using (financeiro_pode()) with check (financeiro_pode());
drop policy if exists "financeiro le" on fin_pendencias_guess_carga;
create policy "financeiro le" on fin_pendencias_guess_carga for select to authenticated using (financeiro_pode());

notify pgrst, 'reload schema';
