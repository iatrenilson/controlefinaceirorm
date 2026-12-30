-- Comprovante de Pix repetido: quem mandou também é avisado (2026-12-30, o usuário: "Sim, avisa ele"). Antes só ele via, no sino.
create or replace function public.lista_diaria_avisar_repetido(p_novo uuid)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare n comprovantes_pix; o comprovantes_pix; l listas_diarias; num text; conv uuid; abertos text; usados text;
begin
  select * into n from comprovantes_pix where id = p_novo;
  -- o Pix que já tinha dado baixa (mesma regra da comprovante_registrar)
  select c.* into o from comprovantes_pix c where c.owner_id = n.owner_id and c.situacao = 'baixa'
    and (c.txid = n.txid or (left(c.txid, 21) = left(n.txid, 21) and c.valor = n.valor)) order by (c.txid = n.txid) desc limit 1;
  if o.id is null then return false; end if;
  select * into l from listas_diarias where cliente_id = o.cliente_id;
  num := whats_numero(l.telefone);
  if l.modo is distinct from 'ligado' or num is null then return false; end if;
  -- mandou o mesmo várias vezes seguidas: um aviso só
  if exists (select 1 from comprovantes_pix c where c.owner_id = n.owner_id and c.id <> n.id and c.txid = n.txid
             and c.motivo = 'esse comprovante já foi usado' and c.criada_em > now() - interval '10 minutes') then return false; end if;
  select id into conv from whatsapp_conversas where owner_id = l.owner_id and chat_id = num || '@c.us' limit 1;
  if conv is null then return false; end if;
  select string_agg(to_char(d, 'DD/MM'), ', ' order by d) into usados from unnest(o.dias) d;
  select string_agg(to_char(d, 'DD/MM'), ', ' order by d) into abertos from (select l.primeiro + i d from generate_series(0, l.total - 1) i) x
    where not d = any (l.pagos) and d >= coalesce(l.conta_de, l.primeiro) and d <= (now() at time zone 'America/Sao_Paulo')::date;
  insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status, tipo) values (l.owner_id, conv, 'robo',
    '⚠️ *Comprovante repetido* (' || coalesce(lista_diaria_nome(l.cliente_id), '') || ')' || E'\n'
    || 'Esse Pix de ' || reais_br(o.valor) || ' já foi usado' || coalesce(case when cardinality(o.dias) > 1 then ' nos dias ' else ' no dia ' end || usados, '') || '.' || E'\n\n'
    || case when abertos is null then 'Não tem dia em aberto até hoje.' when position(',' in abertos) > 0 then 'Dias em aberto: ' || abertos || '.' else 'Dia em aberto: ' || abertos || '.' end,
    'pendente', 'chat');
  return true;
end $function$;
revoke all on function public.lista_diaria_avisar_repetido(uuid) from public, anon, authenticated;

do $mig$
declare d text := pg_get_functiondef('public.comprovante_registrar(text,text,jsonb)'::regprocedure);
  velho text := $a$' que já tinha dado baixa. Não marquei nenhum dia e nada foi enviado.', dono, dono);$a$;
  novo text := $b$' que já tinha dado baixa. Não marquei nenhum dia. ' || CASE WHEN lista_diaria_avisar_repetido(novo) THEN 'Já avisei quem mandou.' ELSE 'Nada foi enviado.' END, dono, dono);$b$;
begin
  if position('lista_diaria_avisar_repetido' in d) > 0 then return; end if;
  if position(velho in d) = 0 then raise exception 'texto antigo não encontrado'; end if;
  execute replace(d, velho, novo);
end $mig$;
