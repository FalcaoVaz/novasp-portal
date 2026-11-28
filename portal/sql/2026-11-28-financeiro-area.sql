-- 28/11/2026 — ÁREA DO FINANCEIRO no portal (Fase 1: só leitura do Imoview + conferência + tratativas).
-- Acesso: admin, Nogueira e quem está abaixo dele na Gestão (gestao_liderados ativo) → financeiro_pode().
-- Correção em lote (fase 3): só admin e Nogueira → financeiro_lote_pode().
-- Dados: função falcaovaz financeiro-sync-background (usuário de integração do Imoview), 4x por dia e no botão "Atualizar agora":
--   fin_contratos   = contratos ativos com os campos financeiros (valor, taxas, reajuste, locadores c/ percentual e forma de repasse, garantias)
--   fin_movimentos  = cobranças e repasses (linhas do boleto e repasse por proprietário), 12 meses para trás até 3 meses à frente
--   fin_alertas     = conferência: o que parece errado antes de virar boleto/repasse (regerado a cada sincronização)
--   fin_tratativas  = o que o financeiro marcou (ignorar com motivo / corrigido), por alerta
-- Tabelas separadas de imoview_contratos (que toda a equipe lê) porque aqui há valores e repasse.

-- ── permissões ─────────────────────────────────────────────────
-- Nogueira = usuarios.id 464e6ac3-92aa-4142-937d-a8836fc43f1d (líder do financeiro na Gestão)
create or replace function financeiro_lote_pode() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios u where coalesce(u.ativo, true) and lower(u.email) = lower(coalesce(auth.jwt()->>'email', ''))
     and (u.admin or u.id = '464e6ac3-92aa-4142-937d-a8836fc43f1d'));
$$;
create or replace function financeiro_pode() returns boolean
language sql stable security definer set search_path = public as $$
  select financeiro_lote_pode() or exists (
    select 1 from usuarios u join gestao_liderados g on g.colaborador_id = u.id and g.ativo
     where coalesce(u.ativo, true) and lower(u.email) = lower(coalesce(auth.jwt()->>'email', ''))
       and g.lider_id = '464e6ac3-92aa-4142-937d-a8836fc43f1d');
$$;
revoke all on function financeiro_pode() from public, anon;
revoke all on function financeiro_lote_pode() from public, anon;
grant execute on function financeiro_pode() to authenticated;
grant execute on function financeiro_lote_pode() to authenticated;

-- ── cópia financeira do Imoview ────────────────────────────────
create table if not exists fin_contratos (
  codigo                  integer primary key,
  codigo_auxiliar         text not null default '',       -- nº do Guess
  situacao                text not null default '',
  status                  text not null default '',       -- Saudável | Atrasado (Imoview)
  endereco                text not null default '',
  locatario_codigo        integer,
  locatario_nome          text not null default '',
  locatario_pj            boolean not null default false,
  valor_aluguel           numeric(12,2),
  taxa_adm                numeric(8,2), tipo_taxa_adm text not null default '',
  taxa_intermediacao      numeric(8,2), tipo_taxa_intermediacao text not null default '',
  data_inicio date, data_fim date, data_proximo_reajuste date, data_proximo_aluguel date,
  indice_reajuste         text not null default '',
  dia_vencimento          integer,
  garantia                text not null default '',
  garantido               text not null default '',
  destinacao              text not null default '',
  locadores               jsonb not null default '[]',    -- [{codigo, nome, percentual, forma_repasse, pj}]  (sem CPF)
  seguro_incendio         jsonb not null default '{}',    -- {seguradora, inicio, fim, valor}
  garantia_locaticia      jsonb not null default '{}',    -- {forma, tipo, seguradora, inicio, fim, valor}
  guess_prox_reajuste     date,                           -- do acervo do Guess (guess_contratos), para comparar
  atualizado_em           timestamptz not null default now()
);
create index if not exists fin_contratos_aux on fin_contratos (codigo_auxiliar);

create table if not exists fin_movimentos (
  codigo          integer primary key,                    -- código do movimento no Imoview
  contrato        integer not null,
  tipo_cliente    text not null default '',               -- Locatário | Fornecedor ...
  vencimento      date,
  pagamento       date,
  saldo           numeric(12,2) not null default 0,
  historico       text not null default '',
  tem_boleto      boolean not null default false,
  detalhes        jsonb not null default '[]',            -- [{plano, nome, descricao, valor}]
  repasses        jsonb not null default '[]',            -- [{cliente, nome, vencimento, pagamento, saldo, bloqueado, detalhes:[...]}]
  quitacoes       jsonb not null default '[]',            -- [{forma, situacao, data, valor}]
  atualizado_em   timestamptz not null default now()
);
create index if not exists fin_movimentos_contrato on fin_movimentos (contrato, vencimento);
create index if not exists fin_movimentos_venc on fin_movimentos (vencimento);
create index if not exists fin_movimentos_atu on fin_movimentos (atualizado_em);

-- ── conferência ────────────────────────────────────────────────
create table if not exists fin_alertas (
  chave         text primary key,                         -- tipo|contrato|competência (estável entre sincronizações)
  contrato      integer not null,
  grupo         text not null,                            -- boleto | repasse | cadastro | garantia
  tipo          text not null,
  gravidade     smallint not null default 2,              -- 3 alta · 2 média · 1 informativo
  competencia   text not null default '',                 -- AAAA-MM do vencimento (quando o alerta é de um boleto)
  titulo        text not null,
  detalhe       text not null default '',
  como_corrigir text not null default '',
  valor         numeric(12,2),
  movimento     integer,
  atualizado_em timestamptz not null default now()
);
create index if not exists fin_alertas_contrato on fin_alertas (contrato);

create table if not exists fin_tratativas (
  chave      text primary key,
  situacao   text not null check (situacao in ('ignorado', 'corrigido')),
  motivo     text not null default '',
  por        text not null default '',
  em         timestamptz not null default now()
);

create table if not exists fin_sync (
  id                 integer primary key default 1 check (id = 1),
  inicio timestamptz, fim timestamptz,
  situacao           text not null default '',
  resumo             jsonb not null default '{}',
  historico_desde    date,                                -- até onde o histórico de movimentos já foi carregado (vai recuando)
  ultimo_incremental timestamptz
);
insert into fin_sync (id) values (1) on conflict do nothing;

-- ── RLS ────────────────────────────────────────────────────────
alter table fin_contratos  enable row level security;
alter table fin_movimentos enable row level security;
alter table fin_alertas    enable row level security;
alter table fin_tratativas enable row level security;
alter table fin_sync       enable row level security;
drop policy if exists "financeiro le" on fin_contratos;
create policy "financeiro le" on fin_contratos  for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro le" on fin_movimentos;
create policy "financeiro le" on fin_movimentos for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro le" on fin_alertas;
create policy "financeiro le" on fin_alertas    for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro le" on fin_sync;
create policy "financeiro le" on fin_sync       for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro trata" on fin_tratativas;
create policy "financeiro trata" on fin_tratativas for all to authenticated using (financeiro_pode()) with check (financeiro_pode());

notify pgrst, 'reload schema';
