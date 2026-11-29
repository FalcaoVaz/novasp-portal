-- 29/11/2026 — ÁREA DO FINANCEIRO, fase 2: data em que cada ponto de atenção apareceu (para o resumo diário por e-mail mostrar só os NOVOS).
-- A sincronização não manda esta coluna no upsert, então ela fica com a data da primeira vez que o ponto apareceu.
alter table fin_alertas add column if not exists criado_em timestamptz not null default now();
notify pgrst, 'reload schema';
-- os pontos que já existem hoje não contam como "novos" no primeiro resumo
update fin_alertas set criado_em = '2026-11-01' where criado_em >= now() - interval '1 minute';
