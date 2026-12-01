-- 01/12/2026 — aviso de segurança do Supabase de 28/11 ("Table publicly accessible", rls_disabled_in_public), projeto falcaovaz-juridico.
-- aval_zona_param: parâmetros de zoneamento (CA, gabarito). Só é lida pela função aval_geo (security definer, dona = postgres),
-- então ligar o RLS sem política não muda nada para o portal; só fecha a tabela para a API pública.
alter table public.aval_zona_param enable row level security;
revoke all on public.aval_zona_param from anon, authenticated;

-- spatial_ref_sys (tabela do PostGIS) NÃO dá para corrigir por aqui: a dona é supabase_admin e o usuário postgres não pode
-- mudar o RLS nem retirar as permissões. É tabela pública de sistemas de coordenadas (EPSG), sem dado da empresa.
-- Se o aviso continuar, a correção é pedir ao suporte do Supabase (ou mover o PostGIS para o schema extensions).
