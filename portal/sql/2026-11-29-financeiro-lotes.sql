-- 29/11/2026 — ÁREA DO FINANCEIRO, fase 3: CORREÇÃO EM LOTE no Imoview com aprovação.
-- Fluxo: Rodrigo ou Nogueira montam o lote no portal (antes → depois por contrato) → aprovam → o portal mostra um CÓDIGO do lote
-- (vale 12 h) → quem aprovou abre o Imoview logado, clica no favorito "Executar lote NSP" e cola o código → o executor grava item a item
-- pela própria tela do Imoview (sessão de quem aprovou) e devolve o resultado (função falcaovaz financeiro-lote, com o código).
-- Só financeiro_lote_pode() (admin + Nogueira) cria, aprova e cancela; o time do financeiro só consulta.
-- O código nunca é guardado: só o hash (sha256).

create table if not exists fin_lotes (
  id            bigserial primary key,
  tipo          text not null,                                  -- reajuste_data | (próximos: bonificacao, taxa_adm, repasse_ted, linha_dup)
  titulo        text not null default '',
  situacao      text not null default 'rascunho' check (situacao in ('rascunho', 'aprovado', 'executando', 'concluido', 'cancelado')),
  criado_por    text not null default '', criado_em  timestamptz not null default now(),
  aprovado_por  text not null default '', aprovado_em timestamptz,
  token_hash    text, token_expira timestamptz,
  executado_por text not null default '', inicio timestamptz, fim timestamptz,
  resumo        jsonb not null default '{}'
);
create table if not exists fin_lote_itens (
  id            bigserial primary key,
  lote_id       bigint not null references fin_lotes(id) on delete cascade,
  contrato      integer not null,
  antes         jsonb not null default '{}',                    -- o que o portal viu no Imoview (o executor confere antes de gravar)
  depois        jsonb not null default '{}',                    -- o que vai ser gravado
  motivo        text not null default '',                       -- vai no campo "motivo" do Imoview quando a tela pede
  situacao      text not null default 'pendente' check (situacao in ('pendente', 'ok', 'erro', 'pulado')),
  mensagem      text not null default '',
  executado_em  timestamptz,
  unique (lote_id, contrato)
);
create index if not exists fin_lote_itens_lote on fin_lote_itens (lote_id, situacao);

alter table fin_lotes      enable row level security;
alter table fin_lote_itens enable row level security;
drop policy if exists "financeiro le" on fin_lotes;
create policy "financeiro le" on fin_lotes for select to authenticated using (financeiro_pode());
drop policy if exists "lote cria" on fin_lotes;
create policy "lote cria" on fin_lotes for insert to authenticated with check (financeiro_lote_pode() and situacao = 'rascunho' and token_hash is null);
drop policy if exists "lote edita rascunho" on fin_lotes;
create policy "lote edita rascunho" on fin_lotes for update to authenticated using (financeiro_lote_pode() and situacao = 'rascunho')
  with check (financeiro_lote_pode() and situacao in ('rascunho', 'cancelado') and token_hash is null);
drop policy if exists "lote apaga rascunho" on fin_lotes;
create policy "lote apaga rascunho" on fin_lotes for delete to authenticated using (financeiro_lote_pode() and situacao = 'rascunho');

drop policy if exists "financeiro le" on fin_lote_itens;
create policy "financeiro le" on fin_lote_itens for select to authenticated using (financeiro_pode());
drop policy if exists "itens do rascunho" on fin_lote_itens;
create policy "itens do rascunho" on fin_lote_itens for all to authenticated
  using (financeiro_lote_pode() and exists (select 1 from fin_lotes l where l.id = lote_id and l.situacao = 'rascunho'))
  with check (financeiro_lote_pode() and situacao = 'pendente' and exists (select 1 from fin_lotes l where l.id = lote_id and l.situacao = 'rascunho'));

-- aprovar: gera o código (devolvido UMA vez), guarda só o hash, vale 12 h. Também serve para gerar um código novo
-- para um lote aprovado/em execução (ex.: o código venceu ou foi perdido) — o anterior deixa de valer.
create or replace function financeiro_lote_aprovar(p_lote bigint) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_token text; v_nome text; v_sit text; v_n int;
begin
  if not financeiro_lote_pode() then raise exception 'sem permissão para aprovar lote'; end if;
  select situacao into v_sit from fin_lotes where id = p_lote for update;
  if v_sit is null then raise exception 'lote não encontrado'; end if;
  if v_sit not in ('rascunho', 'aprovado', 'executando') then raise exception 'lote %: situação % não permite', p_lote, v_sit; end if;
  select count(*) into v_n from fin_lote_itens where lote_id = p_lote and situacao = 'pendente';
  if v_n = 0 then raise exception 'lote sem itens pendentes'; end if;
  select coalesce(nullif(u.nome, ''), u.email) into v_nome from usuarios u where lower(u.email) = lower(coalesce(auth.jwt()->>'email', '')) limit 1;
  v_token := encode(gen_random_bytes(18), 'hex');
  update fin_lotes set situacao = case when situacao = 'rascunho' then 'aprovado' else situacao end,
         aprovado_por = case when situacao = 'rascunho' then coalesce(v_nome, '') else aprovado_por end,
         aprovado_em  = case when situacao = 'rascunho' then now() else aprovado_em end,
         token_hash = encode(digest(v_token, 'sha256'), 'hex'), token_expira = now() + interval '12 hours'
   where id = p_lote;
  return v_token;
end $$;
-- cancelar: lote aprovado que não vai mais rodar (o código deixa de valer; itens já gravados continuam gravados)
create or replace function financeiro_lote_cancelar(p_lote bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not financeiro_lote_pode() then raise exception 'sem permissão'; end if;
  update fin_lotes set situacao = 'cancelado', token_hash = null, token_expira = null where id = p_lote and situacao in ('rascunho', 'aprovado', 'executando');
end $$;
revoke all on function financeiro_lote_aprovar(bigint) from public, anon;
revoke all on function financeiro_lote_cancelar(bigint) from public, anon;
grant execute on function financeiro_lote_aprovar(bigint) to authenticated;
grant execute on function financeiro_lote_cancelar(bigint) to authenticated;

notify pgrst, 'reload schema';
