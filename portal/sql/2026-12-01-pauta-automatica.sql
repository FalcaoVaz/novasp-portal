-- 01/12/2026 — PAUTA AUTOMÁTICA das reuniões do Rodrigo (gerentes de vendas, locação c/ Vivian, jurídico, administração).
-- A função falcaovaz pauta-gerar (toda segunda cedo e no botão "Atualizar") monta, para a próxima ocorrência de cada reunião:
--   • pauta_retratos  — o "retrato do mês até hoje" (números com meta e ritmo; só informação, sempre visível)
--   • pauta_sugestoes — o que está fora da meta (tipo 'dado') e a notícia da quinzena (tipo 'noticia'); o Rodrigo APROVA ou RECUSA
--                       antes de entrar na pauta (aprovada → vira item de calendar_pauta e slide da apresentação)
--   • pauta_noticias  — a notícia de mercado mais forte da quinzena por área (pesquisa com o Claude a cada 15 dias)
--   • metas           — metas editáveis pelo Rodrigo (indicador sem meta compara com a média dos 3 meses anteriores)
-- Nova reunião: PAUTA_LOCACAO (follow-up semanal de locação com a Vivian, toda sexta, só números).

-- quem pode decidir (aprovar/recusar e editar metas): admin do portal
create or replace function pauta_eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios u where u.admin and coalesce(u.ativo, true) and lower(u.email) = lower(coalesce(auth.jwt()->>'email', '')));
$$;
revoke all on function pauta_eh_admin() from public, anon;
grant execute on function pauta_eh_admin() to authenticated;

-- ── metas ──────────────────────────────────────────────────────────
create table if not exists metas (
  id             bigserial primary key,
  setor          text not null,                         -- vendas | locacao | juridico | adm
  indicador      text not null,                         -- chave usada pela função (ex.: vgv_mes, captacoes_mes)
  escopo         text not null default 'geral',         -- geral | equipe | corretor
  alvo           text not null default '',              -- '' = todos daquele escopo; ou o nome da equipe/corretor
  valor          numeric not null,
  unidade        text not null default '',
  sentido        text not null default 'min' check (sentido in ('min', 'max')),   -- min = tem que chegar; max = não pode passar
  descricao      text not null default '',
  ativo          boolean not null default true,
  atualizado_por text not null default '',
  atualizado_em  timestamptz not null default now(),
  unique (setor, indicador, escopo, alvo)
);
insert into metas (setor, indicador, escopo, valor, unidade, sentido, descricao, atualizado_por) values
  ('vendas',   'vgv_mes',                 'equipe',   3500000, 'R$',         'min', 'VGV por equipe por mês',                                                  'Rodrigo (01/12/2026)'),
  ('vendas',   'captacoes_mes',           'corretor', 5,       'captações',  'min', 'Captações por corretor por mês na área de atuação (Saúde + Moema)',        'Rodrigo (01/12/2026)'),
  ('adm',      'manut_primeira_resposta', 'geral',    24,      'horas',      'max', 'Manutenção: primeira resposta em até 24 h (Regras)',                      'Regras'),
  ('adm',      'manut_responsabilidade',  'geral',    48,      'horas',      'max', 'Manutenção: responsabilidade definida em até 48 h (Regras)',              'Regras'),
  ('adm',      'manut_aberto_dias',       'geral',    30,      'dias',       'max', 'Chamado de manutenção aberto há mais de N dias',                          'sugestão inicial'),
  ('locacao',  'renovacao_antecedencia',  'geral',    60,      'dias',       'min', 'Contrato vencendo sem renovação: alerta com N dias de antecedência',      'sugestão inicial'),
  ('locacao',  'cobranca_parada_dias',    'geral',    30,      'dias',       'max', 'Cobrança em atraso sem andamento há mais de N dias',                      'sugestão inicial'),
  ('juridico', 'prazo_alerta_dias',       'geral',    7,       'dias',       'max', 'Prazos vencendo nos próximos N dias',                                     'sugestão inicial'),
  ('juridico', 'processo_parado_dias',    'geral',    90,      'dias',       'max', 'Processo ativo sem andamento há mais de N dias',                          'sugestão inicial'),
  ('geral',    'queda_vs_media_pct',      'geral',    20,      '%',          'max', 'Sem meta: sugere quando cai mais de N% contra a média dos 3 meses',       'sugestão inicial')
on conflict (setor, indicador, escopo, alvo) do nothing;

-- ── retrato do mês e sugestões ────────────────────────────────────
create table if not exists pauta_retratos (
  reuniao       text not null,                          -- PAUTA_FELIPPE, PAUTA_LOCACAO…
  data_reuniao  text not null,                          -- AAAA-MM-DD da próxima ocorrência
  gerado_em     timestamptz not null default now(),
  dados         jsonb not null default '{}',            -- {titulo, blocos:[{titulo, itens:[{rotulo, valor, meta, ritmo, cor, nota}]}]}
  primary key (reuniao, data_reuniao)
);
create table if not exists pauta_noticias (
  id          bigserial primary key,
  area        text not null,                            -- vendas | juridico | adm
  quinzena    text not null,                            -- AAAA-MM-1 | AAAA-MM-2
  titulo      text not null,
  resumo      text not null default '',
  fonte       text not null default '',
  link        text not null default '',
  publicada_em date,
  criado_em   timestamptz not null default now(),
  unique (area, quinzena)
);
create table if not exists pauta_sugestoes (
  id            bigserial primary key,
  reuniao       text not null,
  data_reuniao  text not null,
  tipo          text not null default 'dado' check (tipo in ('dado', 'noticia')),
  chave         text not null,                          -- identifica o assunto (ex.: vgv_mes|Equipe Felippe) — recusada não volta se não piorar
  titulo        text not null,
  detalhe       text not null default '',
  dados         jsonb not null default '{}',            -- números do slide: {valor, meta, comparacao, serie:[…]}
  fonte         text not null default '',
  link          text not null default '',
  gravidade     integer not null default 2,             -- 3 alta · 2 média · 1 info
  status        text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  decidido_por  text not null default '',
  decidido_em   timestamptz,
  pauta_id      bigint,                                 -- item criado em calendar_pauta ao aprovar
  ordem         integer not null default 0,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (reuniao, data_reuniao, chave)
);
create index if not exists pauta_sugestoes_reuniao on pauta_sugestoes (reuniao, data_reuniao, status);

-- e-mail aos participantes (registro do envio)
create table if not exists pauta_envios (
  id            bigserial primary key,
  reuniao       text not null,
  data_reuniao  text not null,
  momento       text not null default 'antes',           -- antes | depois
  para          jsonb not null default '[]',
  enviado_por   text not null default '',
  enviado_em    timestamptz not null default now(),
  resultado     text not null default ''
);

-- leitura: equipe do portal (não corretor do site), como a pauta. Decisão e metas: só admin. Geração: a função (chave de serviço).
alter table metas           enable row level security;
alter table pauta_retratos  enable row level security;
alter table pauta_noticias  enable row level security;
alter table pauta_sugestoes enable row level security;
alter table pauta_envios    enable row level security;
drop policy if exists "equipe le" on metas;           create policy "equipe le" on metas           for select to authenticated using (not eh_corretor_site());
drop policy if exists "admin edita" on metas;         create policy "admin edita" on metas         for all    to authenticated using (pauta_eh_admin()) with check (pauta_eh_admin());
drop policy if exists "equipe le" on pauta_retratos;  create policy "equipe le" on pauta_retratos  for select to authenticated using (not eh_corretor_site());
drop policy if exists "equipe le" on pauta_noticias;  create policy "equipe le" on pauta_noticias  for select to authenticated using (not eh_corretor_site());
drop policy if exists "equipe le" on pauta_sugestoes; create policy "equipe le" on pauta_sugestoes for select to authenticated using (not eh_corretor_site());
drop policy if exists "admin decide" on pauta_sugestoes;
create policy "admin decide" on pauta_sugestoes for update to authenticated using (pauta_eh_admin()) with check (pauta_eh_admin());
drop policy if exists "equipe le" on pauta_envios;    create policy "equipe le" on pauta_envios    for select to authenticated using (not eh_corretor_site());

-- nova reunião na pauta: follow-up de locação (sexta)
alter table calendar_pauta drop constraint if exists calendar_pauta_reuniao_check;
alter table calendar_pauta add constraint calendar_pauta_reuniao_check check (reuniao in ('PAUTA_TERCA', 'PAUTA_QUARTA', 'PAUTA_JURIDICO', 'PAUTA_FELIPPE',
  'PAUTA_EMILIA', 'PAUTA_RENATA', 'PAUTA_CHRISTIANE', 'PAUTA_LOCACAO'));

notify pgrst, 'reload schema';
