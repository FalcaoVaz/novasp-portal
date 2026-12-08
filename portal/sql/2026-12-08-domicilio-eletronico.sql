-- DOMICÍLIO JUDICIAL ELETRÔNICO (CNJ) — intimações e citações da NovaSP no Sistema Jurídico (08/12/2026)
-- A credencial da API (client + secret, gerada pelo titular do e-CNPJ no site do Domicílio) e o CPF que vai no
-- cabeçalho On-behalf-Of ficam CIFRADOS em dje_config (mesmo cofre do certificado: NF_CERT_KEY no Netlify).
-- Funções: falcaovaz/netlify/functions/dje.js (tela) e dje-sync.js (agendada). Tela: Sistema Jurídico → Intimações (js/23-intimacoes.js).
-- REGRA DO CNJ: listar NÃO dá ciência; abrir o inteiro teor (PUT …/comunicacoes/{id}) REGISTRA A CIÊNCIA e começa o prazo.
-- Rodar no SQL Editor do Supabase (portal). Pode rodar de novo sem erro.

create table if not exists public.dje_config (
  id           int primary key default 1 check (id = 1),
  pacote       text not null,              -- {clientId, clientSecret, cpf} cifrado (AES-256-GCM)
  cpf_final    text,                       -- só os 3 últimos dígitos, para a tela
  tenant_id    uuid,
  tenant_nome  text,
  enviado_por  text,
  enviado_em   timestamptz,
  ultimo_sync  timestamptz,
  ultimo_erro  text
);
alter table public.dje_config enable row level security;     -- sem política: só as funções (chave de serviço)
revoke all on public.dje_config from anon, authenticated;

create table if not exists public.dje_comunicacoes (
  numero_comunicacao  text primary key,
  numero_processo     text,
  tipo                text,      -- CITACAO, INTIMACAO, NOTIFICACAO, VISTA, IPTA
  tipo_intimacao      text,      -- SENTENCA, DECISAO, DESPACHO, LIMINAR…
  tribunal            text,
  vara                text,
  orgao               text,
  uf                  text,
  instancia           text,
  classe              text,
  assunto             text,
  autores             text,
  reus                text,
  parte_interessada   text,
  data_comunicacao    timestamptz,
  data_final_ciencia  timestamptz,
  prazo               int,
  tipo_prazo          text,
  urgente             text,
  audiencia           jsonb,
  segredo             boolean,
  motivo              text,
  status              text,      -- EM_CURSO, INTEIRO_TEOR_OBTIDO, CIENTE, CIENCIA_AUTOMATICA, CANCELADA
  ciente              boolean,
  data_ciente         timestamptz,
  quem_ciente         text,
  ciencia_automatica  boolean,
  dados               jsonb,     -- resposta do CNJ SEM os links do inteiro teor
  inteiro_teor        jsonb,     -- links, só depois de abrir (registra ciência)
  aberto_por          text,
  aberto_em           timestamptz,
  tratada             boolean not null default false,
  tratada_por         text,
  tratada_em          timestamptz,
  obs                 text,
  visto_em            timestamptz not null default now(),
  atualizado_em       timestamptz not null default now()
);
create index if not exists dje_com_data on public.dje_comunicacoes (data_comunicacao desc);
alter table public.dje_comunicacoes enable row level security;
drop policy if exists "juridico le" on public.dje_comunicacoes;
create policy "juridico le" on public.dje_comunicacoes for select to authenticated using (eh_juridico());
drop policy if exists "juridico anota" on public.dje_comunicacoes;
create policy "juridico anota" on public.dje_comunicacoes for update to authenticated using (eh_juridico()) with check (eh_juridico());
revoke all on public.dje_comunicacoes from anon, authenticated;
grant select, update (tratada, tratada_por, tratada_em, obs) on public.dje_comunicacoes to authenticated;

-- quem configura a credencial: admin + Nogueira (os mesmos do certificado) e o jurídico
create or replace function public.dje_config_pode() returns boolean
language sql stable security definer set search_path = public as $$ select financeiro_lote_pode() or eh_juridico() $$;
revoke all on function public.dje_config_pode() from public, anon;
grant execute on function public.dje_config_pode() to authenticated;

-- situação para as telas (sem segredo nenhum)
create or replace function public.dje_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (financeiro_lote_pode() or eh_juridico()) then null else
    coalesce((select jsonb_build_object('configurado', true, 'cpf_final', cpf_final, 'tenant_nome', tenant_nome, 'enviado_por', enviado_por,
            'enviado_em', enviado_em, 'ultimo_sync', ultimo_sync, 'ultimo_erro', ultimo_erro) from dje_config where id = 1),
             '{"configurado": false}'::jsonb) end
$$;
revoke all on function public.dje_status() from public, anon;
grant execute on function public.dje_status() to authenticated;
