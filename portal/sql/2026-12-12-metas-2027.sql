-- =====================================================================
-- Metas 2027 (12/12/2026) — tela Gestão › 🎯 Metas 2027 (js/36-metas-2027.js + função metas-2027 do site do jurídico)
-- Fonte: ~/Downloads/planejamento-2027/acompanhamento-metas/dados/metas-2027.json e marcos-2027.json (sessão
-- "Questionário de planejamento 2027" fecha todo dia 2) → carregados aqui por carregar-portal.mjs (mesma pasta).
-- SEM acesso direto do navegador (RLS ligado e nenhuma política): só a função metas-2027 lê, com a chave de serviço,
-- e entrega a cada um só o que é dele (diretoria vê tudo; cada líder, as linhas com a sua chave).
-- Rodar inteiro no SQL Editor. Pode rodar de novo.
-- =====================================================================

create table if not exists public.metas_2027 (
  id            text primary key,
  ordem         integer default 0,
  area          text,
  lider         text,                       -- como no JSON ("Felippe", "Gerentes + Marketing", "Diretoria"…)
  chaves        text[] not null default '{}',  -- quem vê: chaves de metas_2027_lideres (vazio = só a diretoria)
  indicador     text not null,
  unidade       text,
  meta          numeric,
  sentido       text default 'max',         -- max = maior é melhor; min = menor é melhor
  base_2026     numeric,
  fonte         text,
  obs           text,
  realizado     jsonb not null default '{}',  -- {"jan": 3.1, "fev": null, …}
  atualizado_em timestamptz default now()
);
create table if not exists public.marcos_2027 (
  id            text primary key,
  ordem         integer default 0,
  marco         text not null,
  responsavel   text,
  chaves        text[] not null default '{}',
  prazo         text,                       -- AAAA-MM
  status        text,                       -- a fazer | em andamento | feito | atrasado
  obs           text,
  atualizado_em timestamptz default now()
);
-- chave (nome curto do líder no JSON, ou 'diretoria' = vê tudo) → usuário do portal
create table if not exists public.metas_2027_lideres (
  chave      text not null,
  usuario_id uuid not null references public.usuarios(id),
  equipes    text[] not null default '{}',  -- equipes de venda do Intelligence (hist.v_negocios.equipe) que esse líder vê
  primary key (chave, usuario_id)
);
alter table public.metas_2027 enable row level security;
alter table public.marcos_2027 enable row level security;
alter table public.metas_2027_lideres enable row level security;

insert into public.metas_2027_lideres (chave, usuario_id, equipes)
select v.chave, u.id, v.equipes from (values
  ('felippe',    'Felippe',          array['Equipe Felippe']),
  ('christiane', 'Christiane',       array['Equipe Christiane']),
  ('emilia',     'Emilia',           array['Equipe Emília Vitória']),
  ('renata',     'Renata Navarro',   array['Equipe Águia','Equipe Fenix']),
  ('vivian',     'Vivian',           array[]::text[]),
  ('joao',       'João Marcos',      array[]::text[]),
  ('nogueira',   'Leandro Nogueira', array[]::text[]),
  ('anderson',   'Anderson',         array[]::text[]),
  ('thais',      'Thais',            array[]::text[]),
  ('camille',    'Camille',          array[]::text[]),
  ('edna',       'Edna Rebesco',     array[]::text[])
) v(chave, nome, equipes) join public.usuarios u on u.nome = v.nome
on conflict (chave, usuario_id) do update set equipes = excluded.equipes;
-- diretoria (vê tudo): Rodrigo e Durval
insert into public.metas_2027_lideres (chave, usuario_id)
select 'diretoria', u.id from public.usuarios u
 where lower(u.email) = 'rodrigo@novasaopaulo.com.br' or u.nome = 'Durval Falcão Vaz'
on conflict (chave, usuario_id) do nothing;

select 'ok — metas 2027: ' || (select count(*) from metas_2027_lideres) || ' ligações (esperado 13: 11 líderes + Rodrigo e Durval); carregar os dados com carregar-portal.mjs' as status;
