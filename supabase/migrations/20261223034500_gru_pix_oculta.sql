-- "Tirar da lista" só esconde: sem o registro, o site não tem como saber que a GRU já foi paga (2026-12-23, o usuário
-- apagou uma paga, enviou o mesmo PDF e o site deixou gerar outro Pix)
alter table public.gru_pix add column if not exists oculta boolean not null default false;
notify pgrst, 'reload schema';
