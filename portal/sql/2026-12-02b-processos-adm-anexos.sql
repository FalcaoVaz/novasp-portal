-- 02/12/2026 — PROCESSOS ADMINISTRATIVOS: arquivo da reclamação + leitura automática com IA.
-- O jurídico sobe o PDF/foto/print (Procon, Reclame Aqui, CRECI…) no bucket privado 'processos-adm'; a função falcaovaz
-- padm-extrair-background lê o arquivo com o Claude e devolve os campos em ia_jobs (job 'job-padm-…') para preencher o formulário.
-- Os arquivos ficam listados em processos_adm.anexos [{nome, caminho, tipo, em}]. Acesso: só o jurídico.

alter table processos_adm add column if not exists anexos jsonb not null default '[]';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('processos-adm', 'processos-adm', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists processos_adm_ler on storage.objects;
create policy processos_adm_ler on storage.objects for select to authenticated using (bucket_id = 'processos-adm' and public.eh_juridico());
drop policy if exists processos_adm_enviar on storage.objects;
create policy processos_adm_enviar on storage.objects for insert to authenticated with check (bucket_id = 'processos-adm' and public.eh_juridico());
drop policy if exists processos_adm_apagar on storage.objects;
create policy processos_adm_apagar on storage.objects for delete to authenticated using (bucket_id = 'processos-adm' and public.eh_juridico());

notify pgrst, 'reload schema';
