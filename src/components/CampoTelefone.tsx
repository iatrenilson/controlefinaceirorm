import { useEffect, useRef, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

// Campo de telefone que põe o 9 do celular sozinho, na frente da pessoa e antes de salvar (2026-12-27, o usuário pediu).
// Fixo (começa de 2 a 5) fica como está. O banco repete a regra ao gravar (declaracao_clientes_telefone_nono).
const so = (s: string) => s.replace(/\D/g, "");
const formatar = (d: string) => `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
export function comNove(tel: string): string {
  let d = so(tel).replace(/^0+/, "");
  if (/^55\d{10}$/.test(d)) d = d.slice(2);
  return /^\d{2}[6-9]\d{7}$/.test(d) ? formatar(d.slice(0, 2) + "9" + d.slice(2)) : tel;
}

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange"> & { value: string; onChange: (v: string) => void };
export function CampoTelefone({ value, onChange, onBlur, ...props }: Props) {
  const posto = useRef<{ antes: string; depois: string } | null>(null); // o 9 que o campo acabou de pôr
  const espera = useRef<number>();
  const mudar = useRef(onChange);
  mudar.current = onChange;
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const completar = (v: string) => {
    const novo = comNove(v);
    if (novo === v) return;
    posto.current = { antes: so(v), depois: so(novo) };
    mudar.current(novo);
  };
  return (
    <Input {...props} inputMode="tel" value={value}
      onChange={e => {
        window.clearTimeout(espera.current);
        let v = e.target.value;
        const d = so(v), cresceu = d.length - so(value).length, p = posto.current;
        posto.current = null;
        // parou no 10º número, o campo pôs o 9, e ainda faltava um número: desfaz e segue o que foi digitado
        if (p && d.length === p.depois.length + 1 && d.startsWith(p.depois) && p.antes.length === 10) v = formatar(p.antes + d.slice(-1));
        if (cresceu > 1) v = comNove(v); // colou o número pronto
        onChange(v);
        // digitando: espera uma pausa, porque o 10º número pode não ser o último. Apagando, só ao sair do campo
        if (cresceu === 1) espera.current = window.setTimeout(() => completar(v), 800);
      }}
      onBlur={e => { window.clearTimeout(espera.current); completar(e.target.value); onBlur?.(e); }} />
  );
}
