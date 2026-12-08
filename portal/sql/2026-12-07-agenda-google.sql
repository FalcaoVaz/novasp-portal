-- GOOGLE AGENDA NA AGENDA DO PORTAL (07/12/2026) — só leitura, cada pessoa vê só a dela.
-- A pessoa cola o "Endereço secreto no formato iCal" do Google; a função falcaovaz/netlify/functions/agenda-google.js
-- guarda o link aqui e devolve só os eventos (o link nunca volta ao navegador).
-- Rodar no SQL Editor do Supabase (portal). Pode rodar de novo sem erro.
create table if not exists public.agenda_google (
  email       text primary key,
  url         text not null,
  salvo_em    timestamptz not null default now(),
  ultimo_ok   timestamptz,
  ultimo_erro text
);
alter table public.agenda_google enable row level security;   -- sem política: só a função (chave de serviço) lê e grava
revoke all on public.agenda_google from anon, authenticated;

-- quem pode usar: qualquer pessoa logada no portal
create or replace function public.agenda_google_pode() returns boolean
language sql stable security definer set search_path = public as $$ select auth.uid() is not null $$;
revoke all on function public.agenda_google_pode() from public, anon;
grant execute on function public.agenda_google_pode() to authenticated;
