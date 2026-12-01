-- 02/12/2026 — JURÍDICO: PROCESSOS ADMINISTRATIVOS (Procon, Reclame Aqui, CRECI, Consumidor.gov e outros órgãos).
-- Tela "Processos administrativos" do sistema jurídico (falcaovaz/public/js/22-processos-adm.js).
-- O prazo de resposta vira um prazo do Controle de Prazos (tabela prazos, módulo 'administrativo', chave_automatica 'padm-<id>'),
-- concluído sozinho quando o processo é marcado como respondido ou encerrado. Acesso: só o jurídico (eh_juridico()).

create table if not exists processos_adm (
  id              bigserial primary key,
  orgao           text not null check (orgao in ('procon', 'reclame_aqui', 'creci', 'consumidor_gov', 'outro')),
  orgao_nome      text not null default '',        -- quando 'outro' (ex.: Prefeitura, Defensoria, Secovi) ou detalhe (Procon-SP, Procon municipal)
  numero          text not null default '',        -- protocolo / nº da reclamação / nº do processo no CRECI
  link            text not null default '',        -- endereço da reclamação (Reclame Aqui, Consumidor.gov)
  reclamante      text not null default '',
  papel           text not null default '',        -- inquilino | proprietario | comprador | vendedor | candidato | terceiro
  area            text not null default '',        -- locacao | vendas | administracao | outra
  contrato        text not null default '',        -- contrato do Imoview / Guess, se houver
  imovel          text not null default '',
  corretor        text not null default '',        -- corretor ou colaborador envolvido (CRECI, reclamação de atendimento)
  assunto         text not null default '',
  descricao       text not null default '',
  data_abertura   date,                            -- data da reclamação no órgão
  data_ciencia    date,                            -- quando a imobiliária foi notificada
  prazo_resposta  date,
  status          text not null default 'aberto' check (status in ('aberto', 'respondido', 'aguardando', 'audiencia', 'encerrado')),
  resultado       text not null default '',        -- resolvido | nao_resolvido | acordo | arquivado | multa | improcedente | outro
  valor_pedido    numeric(14,2),
  valor_acordo    numeric(14,2),
  avaliacao       text not null default '',        -- nota/avaliação final (Reclame Aqui) ou decisão do órgão
  responsavel_id  uuid references usuarios(id),
  criado_por      uuid,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
create index if not exists processos_adm_status on processos_adm (status, orgao);

create table if not exists processos_adm_andamentos (
  id               bigserial primary key,
  processo_adm_id  bigint not null references processos_adm(id) on delete cascade,
  data             date not null default current_date,
  descricao        text not null,
  autor            text not null default '',
  criado_em        timestamptz not null default now()
);
create index if not exists processos_adm_andamentos_proc on processos_adm_andamentos (processo_adm_id, data);

alter table processos_adm            enable row level security;
alter table processos_adm_andamentos enable row level security;
drop policy if exists "juridico" on processos_adm;
create policy "juridico" on processos_adm for all to authenticated using (eh_juridico()) with check (eh_juridico());
drop policy if exists "juridico" on processos_adm_andamentos;
create policy "juridico" on processos_adm_andamentos for all to authenticated using (eh_juridico()) with check (eh_juridico());

notify pgrst, 'reload schema';
