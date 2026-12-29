-- erro técnico de quando o arquivo do comprovante não abre (só para diagnóstico; não aparece na tela)
ALTER TABLE public.comprovantes_pix ADD COLUMN IF NOT EXISTS detalhe text;
DO $$
DECLARE d text := pg_get_functiondef('public.comprovante_registrar(text,text,jsonb)'::regprocedure);
BEGIN
  IF position('detalhe' IN d) = 0 THEN
    d := replace(d, 'dias, situacao, motivo)', 'dias, situacao, motivo, detalhe)');
    d := replace(d, 'em, dias, sit, motivo) RETURNING', 'em, dias, sit, motivo, nullif(left(p->>''erro'', 200), '''')) RETURNING');
    IF position('nullif(left(p->>''erro''' IN d) = 0 THEN RAISE EXCEPTION 'função mudou'; END IF;
    EXECUTE d;
  END IF;
END $$;
