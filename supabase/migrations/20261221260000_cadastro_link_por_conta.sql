-- Link de cadastro da Carteira CAC por conta (2026-12-21, o usuário: o link dos parceiros tem que ter a logo deles).
-- /carteira-cac/<conta> mostra a marca da conta e cria a carteira nela; o pagamento continua indo para a Passarinho.
drop function if exists public.criar_carteira_publica(text, text);
create or replace function public.criar_carteira_publica(p_nome text, p_telefone text, p_conta uuid default null)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  passarinho constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; -- conta da Passarinho Assessoria Bélica
  dono uuid;
  nome text := upper(regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g'));
  tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  ddd int; novo record;
begin
  -- link do vendedor (/carteira-cac/<conta>): a carteira nasce na conta dele; sem conta válida, na da Passarinho
  dono := coalesce((select p.user_id from public.profiles p where p.user_id = p_conta), passarinho);
  if tel ~ '^55\d{11}$' then tel := substr(tel, 3); end if;
  if length(nome) < 5 or length(nome) > 120 or nome !~ '\S+\s+\S+' or nome ~ '\d' then
    return json_build_object('ok', false, 'erro', 'nome');
  end if;
  ddd := nullif(substr(tel, 1, 2), '')::int;
  if tel !~ '^\d{2}9\d{8}$' or not (ddd = any (array[11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,
      41,42,43,44,45,46,47,48,49,51,53,54,55,61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,
      91,92,93,94,95,96,97,98,99])) then
    return json_build_object('ok', false, 'erro', 'telefone');
  end if;
  if exists (select 1 from public.carteira_clientes c where c.owner_id = dono
             and right(regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g'), 11) = tel) then
    return json_build_object('ok', false, 'erro', 'existe');
  end if;
  -- trava contra cadastro em massa: no máximo 30 pelo link por hora
  if (select count(*) from public.carteira_clientes where origem = 'link' and created_at > now() - interval '1 hour') >= 30 then
    return json_build_object('ok', false, 'erro', 'limite');
  end if;
  insert into public.carteira_clientes (nome, telefone, owner_id, origem)
  values (nome, '(' || substr(tel, 1, 2) || ') ' || substr(tel, 3, 5) || '-' || substr(tel, 8, 4), dono, 'link')
  returning id, codigo into novo;
  insert into public.notifications (titulo, mensagem, created_by, target_user_id)
  values ('🆕 Nova Carteira CAC pelo link: ' || nome, 'Cadastro pelo link aberto. Telefone: (' || substr(tel, 1, 2) || ') '
          || substr(tel, 3, 5) || '-' || substr(tel, 8, 4) || '. Ela aparece em Carteira Digital.', dono, dono);
  if dono <> passarinho then
    insert into public.notifications (titulo, mensagem, created_by, target_user_id)
    values ('🆕 Nova Carteira CAC pelo link de um parceiro: ' || nome, 'Cadastro pelo link de uma conta parceira. Veja em Carteira Digital.', passarinho, passarinho);
  end if;
  -- 1) link da carteira pelo WhatsApp, para o cliente não perder o endereço
  perform public.whats_carteira_enviar(novo.id,
    'Olá, ' || public.primeiro_nome_carteira(nome) || '! 👋' || E'\n\n'
    || 'Sua *Carteira CAC* foi criada. *Guarde este link*, é por ele que você entra na sua carteira:' || E'\n'
    || '👉 https://rwinvestimentos.com.br/carteira/' || coalesce(novo.codigo, novo.id::text) || E'\n\n'
    || 'Para liberar seus documentos e os avisos de vencimento, pague o Pix pelo próprio link. A carteira libera na hora.' || E'\n\n'
    || 'Qualquer dúvida, é só responder aqui.' || E'\n\n' || '_Passarinho Assessoria Bélica_');
  return json_build_object('ok', true, 'codigo', coalesce(novo.codigo, novo.id::text));
end $$;

grant execute on function public.criar_carteira_publica(text, text, uuid) to anon, authenticated;

-- marca pública de uma conta (nome, logo, WhatsApp) para a página de cadastro
create or replace function public.marca_da_conta(p_conta uuid)
returns json language sql stable security definer set search_path to 'public' as $$
  select json_build_object('nome', m.nome, 'logo_url', m.logo_url, 'whatsapp', m.whatsapp) from public.marca_conta m where m.owner_id = p_conta
$$;
grant execute on function public.marca_da_conta(uuid) to anon, authenticated;
