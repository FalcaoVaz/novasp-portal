-- =====================================================================
-- Avaliações 2027 (reunião de líderes 11/12/2026) — js/35-gestao-2027.js
--  · gestao_metas: 1 ou 2 metas por colaborador (descrição, número/alvo, como medir).
--      colaborador_id nulo = SUGESTÃO da área (o líder aplica à pessoa com um clique).
--  · gestao_avaliacoes ganha o formato: 'curta' (metas + 3 perguntas), 'livre' (conversa
--      registrada com texto e/ou anexo) ou 'completa' (formulário antigo, padrão das já feitas).
--  · bucket privado gestao-avaliacoes (anexo da conversa: PDF, Word ou foto).
--  · gestao_lembretes: registro dos e-mails de lembrete (função avaliacoes-lembrete do site do jurídico).
--  · pré-cadastro das metas que os líderes mandaram (handover 11/12).
-- Rodar inteiro no SQL Editor. Pode rodar de novo (não duplica).
-- =====================================================================

create table if not exists public.gestao_metas (
  id            bigserial primary key,
  colaborador_id uuid references public.usuarios(id),
  lider_id      uuid references public.usuarios(id),
  area          text,
  funcao        text,
  descricao     text not null,
  alvo          text,
  como_medir    text,
  ordem         integer default 0,
  ativa         boolean default true,
  criado_por    uuid,
  criado_em     timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists gestao_metas_colab on public.gestao_metas (colaborador_id) where ativa;
alter table public.gestao_metas enable row level security;
drop policy if exists "acesso autenticado" on public.gestao_metas;
create policy "acesso autenticado" on public.gestao_metas for all to authenticated
  using (not eh_corretor_site()) with check (not eh_corretor_site());

alter table public.gestao_avaliacoes add column if not exists formato text default 'completa';
alter table public.gestao_avaliacoes add column if not exists metas jsonb;
alter table public.gestao_avaliacoes add column if not exists anexo_path text;
alter table public.gestao_avaliacoes add column if not exists anexo_nome text;
alter table public.gestao_avaliacoes add column if not exists data_conversa date;

create table if not exists public.gestao_lembretes (
  id           bigserial primary key,
  periodo      text not null,
  tipo         text not null,          -- 'aviso15' (15 dias antes do fim do trimestre) | 'vespera'
  enviado_em   timestamptz default now(),
  enviados     integer default 0,
  detalhe      jsonb,
  unique (periodo, tipo)
);
alter table public.gestao_lembretes enable row level security;
drop policy if exists "acesso autenticado" on public.gestao_lembretes;
create policy "acesso autenticado" on public.gestao_lembretes for select to authenticated using (not eh_corretor_site());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gestao-avaliacoes', 'gestao-avaliacoes', false, 15728640,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/heic','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 15728640, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists gestao_aval_storage_ler on storage.objects;
drop policy if exists gestao_aval_storage_enviar on storage.objects;
drop policy if exists gestao_aval_storage_apagar on storage.objects;
create policy gestao_aval_storage_ler on storage.objects for select to authenticated using (bucket_id = 'gestao-avaliacoes' and not public.eh_corretor_site());
create policy gestao_aval_storage_enviar on storage.objects for insert to authenticated with check (bucket_id = 'gestao-avaliacoes' and not public.eh_corretor_site());
create policy gestao_aval_storage_apagar on storage.objects for delete to authenticated using (bucket_id = 'gestao-avaliacoes' and not public.eh_corretor_site());

-- ── Pré-cadastro (só se ainda não houver metas pré-cadastradas) ─────────────────────────────
do $$
declare
  vivian uuid := (select id from usuarios where nome = 'Vivian' limit 1);
  joao   uuid := (select id from usuarios where nome = 'João Marcos' limit 1);
  nog    uuid := (select id from usuarios where nome = 'Leandro Nogueira' limit 1);
  ander  uuid := (select id from usuarios where nome = 'Anderson' limit 1);
  cami   uuid := (select id from usuarios where nome = 'Camille' limit 1);
begin
  if exists (select 1 from gestao_metas where criado_por is null) then return; end if;

  -- metas já da pessoa (identificada no cadastro)
  insert into gestao_metas (colaborador_id, lider_id, area, funcao, descricao, alvo, como_medir, ordem) values
    ((select id from usuarios where nome = 'Nathallyn Santos' limit 1), vivian, 'Locação', 'Cadastro de imóveis',
       'Cadastros de imóveis passivos', '12 por mês', 'Relatório do Imoview', 1),
    ((select id from usuarios where nome = 'Mikaeli' limit 1), joao, 'Administração', 'Manutenção',
       'Receita de manutenção', '10% sobre o valor do serviço', 'Relatório mensal', 1),
    ((select id from usuarios where nome = 'Vanderleia' limit 1), joao, 'Administração', 'Entrega de chaves',
       'Imóvel devolvido de volta para locação', 'Em até 5 dias', 'Sistema da NovaSP (Entrega de Chaves)', 1),
    ((select id from usuarios where nome = 'RICHARD' limit 1), joao, 'Administração', 'Encargos',
       'Transferências regularizadas', 'Em até 2 dias', 'Relatório semanal', 1),
    ((select id from usuarios where nome = 'Thais' limit 1), ander, 'Marketing', 'Marketing',
       'Produção de conteúdo', '10 criativos e 5 posts por semana', 'Inserção e foto', 1),
    ((select id from usuarios where nome = 'Thais' limit 1), ander, 'Marketing', 'Marketing',
       'Vitrine de Moema atualizada', 'Todo mês', 'Foto da vitrine', 2);

  -- sugestões da área (o líder aplica a cada pessoa com um clique)
  insert into gestao_metas (colaborador_id, lider_id, area, funcao, descricao, alvo, como_medir, ordem) values
    (null, vivian, 'Locação', 'Vistoriador', 'Vistorias realizadas', '7 por semana', 'Relatório do Imoview', 1),
    (null, vivian, 'Locação', 'Corretor de locação', 'Taxa de administração gerada', 'R$ 800 por mês', 'Relatório do Imoview', 2),
    (null, vivian, 'Locação', 'Corretor de locação', 'Captações', '5 por mês', 'Relatório do Imoview', 3),
    (null, vivian, 'Locação', 'Motorista', 'Locações', '12 (confirmar com a Vivian)', 'Relatório do Imoview', 4),
    (null, joao,   'Administração', 'Renovação', 'Renovações de contrato', '15 por mês', 'Relatório mensal', 5),
    (null, nog,    'Financeiro', 'Assistente', 'Avaliação no Google', 'número a definir até janeiro', 'Avaliações do Google', 1),
    (null, nog,    'Financeiro', 'Assistente', 'Pontualidade', 'número a definir até janeiro', 'Relatório de ponto', 2),
    (null, nog,    'Financeiro', 'Assistente', 'Número de atendimentos', 'número a definir até janeiro', 'Relatório do Imoview', 3),
    (null, cami,   'Assistentes de vendas', 'Assistente', 'Fichas aprovadas', 'Em até 24 h', 'Data de cadastro × data de aprovação', 1),
    (null, cami,   'Assistentes de vendas', 'Assistente', 'Baixas', 'No mesmo dia', 'Imoview', 2),
    (null, cami,   'Assistentes de vendas', 'Assistente', 'Erros nos anúncios', 'Menos erros a cada trimestre', 'Planilha de erros e Ouvidoria', 3);
end $$;

select 'ok — avaliações 2027: metas (' || (select count(*) from gestao_metas) || '), formato da avaliação, anexos e lembretes' as status;
