-- RECRUTAMENTO — complemento pedido pela Thais (04/12/2026). Usa o módulo que já existe (Gestão → Recrutamento, rh_candidatos).
--   • Thais passa a ter acesso
--   • leads da campanha de recrutamento do Meta (formulário instantâneo) entram sozinhos como "A contatar":
--     falcaovaz/netlify/functions/meta-leadgen.js grava aqui; meta_lead_id impede duplicar
-- Rodar no SQL Editor do Supabase (portal). Pode rodar de novo sem erro.
insert into rh_acesso (email) values ('thais.barbosa@novasaopaulo.com.br') on conflict do nothing;

alter table rh_candidatos add column if not exists meta_lead_id text;
create unique index if not exists rh_candidatos_meta_lead on rh_candidatos (meta_lead_id);   -- NULL não conflita (candidatos digitados)
