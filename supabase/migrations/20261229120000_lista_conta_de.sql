-- conta_de: a automação (baixa e ❌) só cuida deste dia em diante; os dias antes ficam como estão, para marcar na mão
-- (2026-12-29, lista do Erlon com 26 a 28 sem saber se foram pagos: "coloca conforme mandei pois não sei se foram pagas")
ALTER TABLE public.listas_diarias ADD COLUMN IF NOT EXISTS conta_de date;
DO $$
DECLARE d text; n text; r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.lista_diaria_texto(listas_diarias)', 'WHEN l.primeiro + n - 1 <= l.x_ate THEN', 'WHEN l.primeiro + n - 1 <= l.x_ate AND l.primeiro + n - 1 >= coalesce(l.conta_de, l.primeiro) THEN'),
    ('public.comprovante_registrar(text,text,jsonb)', 'WHERE NOT d = ANY (alvo.pagos) AND', 'WHERE NOT d = ANY (alvo.pagos) AND d >= coalesce(alvo.conta_de, alvo.primeiro) AND'),
    ('public.comprovante_resolver(uuid,boolean)', 'WHERE NOT l.primeiro + i = ANY (l.pagos) ORDER', 'WHERE NOT l.primeiro + i = ANY (l.pagos) AND l.primeiro + i >= coalesce(l.conta_de, l.primeiro) ORDER'),
    ('public.listas_diarias_sem_pagamento(timestamptz)', 'WHERE d < hoje AND', 'WHERE d < hoje AND d >= coalesce(l.conta_de, l.primeiro) AND')) v(f, a, b)
  LOOP
    d := pg_get_functiondef(r.f::regprocedure);
    IF position('conta_de' IN d) > 0 THEN CONTINUE; END IF;
    n := replace(d, r.a, r.b);
    IF n = d THEN RAISE EXCEPTION 'função mudou: %', r.f; END IF;
    EXECUTE n;
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
