import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Sincronia, type Mudanca } from "@/lib/sincronia";

// Valor guardado no usuário (app_config "<nome>_<id>") e igual em todos os aparelhos em que ele entrar. A cópia do
// aparelho (localStorage) só serve para abrir já certo e para quando não há internet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const config = () => supabase.from("app_config" as any) as any;
const A_CADA = 8000;

export function useSincronizado<T extends object>(nome: string, uid: string | undefined, noAparelho: string): [T, (m: Mudanca<T>) => void] {
  const [valor, setValor] = useState<T>(() => { try { return JSON.parse(localStorage.getItem(noAparelho) || "{}") || {}; } catch { return {}; } });
  const sinc = useRef<Sincronia<T> | null>(null), atual = useRef(valor);
  const mostrar = useCallback((v: T) => {
    atual.current = v; setValor(v);
    try { localStorage.setItem(noAparelho, JSON.stringify(v)); } catch { /* sem espaço: vale até fechar a tela */ }
  }, [noAparelho]);
  useEffect(() => {
    if (!uid) return;
    const chave = `${nome}_${uid}`;
    const s = new Sincronia<T>(atual.current, {
      ler: async () => { const { data, error } = await config().select("valor").eq("chave", chave).maybeSingle(); if (error) throw error; return data?.valor ?? null; },
      gravar: async v => { const { error } = await config().upsert({ chave, valor: v, updated_at: new Date().toISOString() }); if (error) throw error; },
    }, mostrar);
    sinc.current = s;
    const ir = () => { if (document.visibilityState === "visible") s.sincronizar().catch(() => { /* tenta de novo na próxima */ }); };
    ir();
    const t = setInterval(ir, A_CADA);
    document.addEventListener("visibilitychange", ir);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ir); sinc.current = null; };
  }, [uid, nome, mostrar]);
  const mudar = useCallback((m: Mudanca<T>) => { if (sinc.current) sinc.current.mudar(m).catch(() => {}); else mostrar(m(atual.current)); }, [mostrar]);
  return [valor, mudar];
}
