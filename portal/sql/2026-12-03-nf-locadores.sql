-- NOTAS FISCAIS DOS LOCADORES (03/12/2026)
-- NFS-e de locação de imóvel (IBS/CBS, reforma tributária) emitida pela NovaSP como PROCURADORA do locador
-- (procuração eletrônica da Receita, serviço NFS-e) com o e-CNPJ A1 da NovaSP, pela API da NFS-e Nacional.
-- Quem emite: locador PJ (sem limite) e PF com > R$ 240 mil de aluguel no ano anterior E > 3 imóveis (Decreto 12.955/2026).
-- Telas: portal js/34-nf-locadores.js · funções: falcaovaz nf-certificado.js, nf-preparar.js, nf-emitir.js
-- Rodar no SQL Editor do Supabase (portal). Idempotente.

-- documentos (CPF/CNPJ) que a nota exige: o sync do financeiro passa a guardar (financeiro-sync-background.js)
alter table fin_contratos add column if not exists locatario_doc text;
alter table fin_contratos add column if not exists imovel jsonb;   -- campos simples do imóvel no Imoview (CEP, rua, número, bairro, IPTU…) p/ o grupo imovel da nota

-- locadores que emitem (ou podem emitir) nota
create table if not exists nf_emissores (
  locador_codigo  integer primary key,              -- código da pessoa no Imoview
  nome            text not null default '',
  doc             text not null default '',         -- CPF ou CNPJ do cadastro (só dígitos)
  cnpj_emissor    text not null default '',         -- CNPJ usado na nota (PJ = o próprio; PF = CNPJ de IBS/CBS)
  tipo            text not null default 'PF',       -- PF | PJ
  situacao        text not null default 'avaliar',  -- emite | nao_emite | avaliar
  motivo          text not null default '',         -- ex.: 'PJ', 'PF > 240 mil e 4 imóveis', 'pediu para não emitir'
  receita_ano_ant numeric(14,2),
  imoveis         integer,
  procuracao      text not null default 'pendente', -- pendente | pedida | ativa | vencida | recusada
  procuracao_ate  date,
  email           text not null default '',
  ultimo_ndps     bigint not null default 0,        -- numeração da DPS por emissor (série própria da NovaSP)
  cod_mun         text not null default '3550308',  -- IBGE do município do endereço do locador no CNPJ (cLocEmi)
  op_simp_nac     smallint not null default 1,      -- 1 não optante · 2 MEI · 3 ME/EPP (tem de bater com o Simples)
  reg_ap_trib_sn  smallint,                         -- só ME/EPP: 1, 2 ou 3
  im              text not null default '',         -- inscrição municipal — só se o locador tiver cadastro no CNC da NFS-e
  obs             text not null default '',
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  atualizado_por  text not null default ''
);

-- notas: uma por cobrança paga × locador (coproprietários: cada um emite a sua parte)
create table if not exists nf_notas (
  id              bigserial primary key,
  competencia     text not null,                    -- AAAA-MM (mês do aluguel)
  movimento       bigint not null,                  -- fin_movimentos.codigo (cobrança do locatário)
  contrato        integer not null,
  locador_codigo  integer not null references nf_emissores(locador_codigo),
  percentual      numeric(7,4) not null default 100,
  valor           numeric(14,2) not null,           -- base da nota (aluguel da parte do locador)
  tomador_doc     text not null default '',
  tomador_nome    text not null default '',
  imovel          text not null default '',
  descricao       text not null default '',
  vencimento      date,
  pagamento       date,
  situacao        text not null default 'pronta',   -- pronta | emitindo | emitida | erro | cancelada | dispensada
  ambiente        text not null default 'restrita', -- restrita (testes) | producao
  ndps            bigint,
  id_dps          text,
  chave           text,                             -- chave de acesso da NFS-e
  numero_nfse     text,
  xml_nfse        text,
  erro            text not null default '',
  tentativas      integer not null default 0,
  emitida_em      timestamptz,
  emitida_por     text not null default '',
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  unique (movimento, locador_codigo, ambiente)
);
create index if not exists nf_notas_comp on nf_notas (competencia, situacao);

-- certificado da NovaSP: chave privada e certificado CIFRADOS (AES-256-GCM, chave só no Netlify: NF_CERT_KEY).
-- Ninguém lê pelo portal (sem policy de select); só as funções, com a chave de serviço.
create table if not exists nf_certificado (
  id              integer primary key default 1 check (id = 1),
  cnpj            text not null,
  titular         text not null default '',
  validade        timestamptz,
  pacote          text not null,                    -- JSON cifrado {certPem, keyPem}
  enviado_por     text not null default '',
  enviado_em      timestamptz not null default now()
);

-- configuração (ambiente, série, código de tributação etc.) — editável só pelo admin
create table if not exists nf_config (
  chave           text primary key,
  valor           jsonb not null,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  text not null default ''
);
insert into nf_config (chave, valor) values
  ('ambiente', '"restrita"'),          -- só vira "producao" quando o Rodrigo mandar
  ('serie', '"1"'),                     -- série das DPS (aplicativo próprio = 00001–49999)
  ('assinatura', '"sha1"'),             -- sha1 | sha256 — fixar o que a produção restrita aceitar
  ('ibscbs_residencial', 'null'),       -- {"cst":"…","cClassTrib":"…"} — DEFINIR COM O CONTADOR (locação residencial)
  ('ibscbs_comercial', 'null')          -- idem, locação não residencial
on conflict (chave) do nothing;

alter table nf_emissores   enable row level security;
alter table nf_notas       enable row level security;
alter table nf_certificado enable row level security;
alter table nf_config      enable row level security;

drop policy if exists "financeiro le" on nf_emissores;      create policy "financeiro le" on nf_emissores for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro edita" on nf_emissores;   create policy "financeiro edita" on nf_emissores for update to authenticated using (financeiro_pode()) with check (financeiro_pode());
drop policy if exists "financeiro inclui" on nf_emissores;  create policy "financeiro inclui" on nf_emissores for insert to authenticated with check (financeiro_pode());
drop policy if exists "financeiro le" on nf_notas;          create policy "financeiro le" on nf_notas for select to authenticated using (financeiro_pode());
drop policy if exists "financeiro dispensa" on nf_notas;    create policy "financeiro dispensa" on nf_notas for update to authenticated using (financeiro_pode()) with check (financeiro_pode() and situacao in ('pronta', 'dispensada'));
drop policy if exists "financeiro le" on nf_config;         create policy "financeiro le" on nf_config for select to authenticated using (financeiro_pode());
-- nf_certificado: nenhuma policy de propósito (só service role)

-- status do certificado sem expor o conteúdo
create or replace function nf_certificado_status() returns json language sql security definer set search_path = public as $$
  select case when financeiro_pode() then (select json_build_object('cnpj', cnpj, 'titular', titular, 'validade', validade, 'enviado_por', enviado_por, 'enviado_em', enviado_em) from nf_certificado where id = 1) end;
$$;
grant execute on function nf_certificado_status() to authenticated;

-- próximo número de DPS do emissor (atômico) — só as funções (service role) chamam
create or replace function nf_proximo_ndps(p_locador integer) returns bigint language sql security definer set search_path = public as $$
  update nf_emissores set ultimo_ndps = ultimo_ndps + 1 where locador_codigo = p_locador returning ultimo_ndps;
$$;
revoke execute on function nf_proximo_ndps(integer) from public, anon, authenticated;
