-- Documento pronto (guia de tráfego, CR, CRAF) do Portal PF entra sozinho na carteira do cliente (2026-12-23).
-- Marca o processo já resolvido, para não baixar de novo nem repor um documento que o escritório tirou da carteira.
alter table public.processos_pf add column if not exists documento_guardado_em timestamptz;
alter table public.processos_pf add column if not exists documento_situacao text;
