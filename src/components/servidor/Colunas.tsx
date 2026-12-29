import { useState } from "react";
import type { Coluna } from "@/lib/telaServidor";

// Colunas empilhadas em duas partes, com legenda e o valor ao passar o mouse
export default function Colunas({ dados, nomes, cores, rotulo, marcas, altura }: {
  dados: Coluna[]; nomes: [string, string]; cores: [string, string]; rotulo: (t: number) => string; marcas: number[]; altura: string;
}) {
  const [em, setEm] = useState<number | null>(null);
  const max = Math.max(1, ...dados.map(d => d.a + d.b));
  const sel = em === null ? null : dados[em];
  const maior = dados.findIndex(d => d.a + d.b === max);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-1 flex h-5 items-center gap-3 text-xs text-[#94a1ab]">
        {nomes.map((n, i) => (
          <span key={n} className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm" style={{ background: cores[i] }} />{n}
            {sel && <b className="tabular-nums text-[#eef2f4]">{i ? sel.b : sel.a}</b>}</span>
        ))}
        {sel && <span className="ml-auto text-[#eef2f4]">{rotulo(sel.t)}</span>}
      </div>
      <div className={`flex flex-1 items-end gap-[2px] border-b border-[#2a343c] pt-4 ${altura}`} onMouseLeave={() => setEm(null)}>
        {dados.map((d, i) => {
          const total = d.a + d.b;
          return (
            <div key={d.t} onMouseEnter={() => setEm(i)} title={`${rotulo(d.t)}: ${nomes[0]} ${d.a}, ${nomes[1]} ${d.b}`}
              className={`relative flex h-full flex-1 flex-col items-center justify-end ${em === i ? "bg-white/5" : ""}`}>
              {i === maior && total > 0 && <span className="text-[11px] font-semibold tabular-nums text-[#cfd7dc]">{total}</span>}
              {d.b > 0 && <div className="w-full max-w-6 rounded-t" style={{ height: `max(2px, ${(d.b / max) * 88}%)`, background: cores[1], marginBottom: d.a ? 2 : 0 }} />}
              {d.a > 0 && <div className={`w-full max-w-6 ${d.b ? "" : "rounded-t"}`} style={{ height: `max(2px, ${(d.a / max) * 88}%)`, background: cores[0] }} />}
            </div>
          );
        })}
      </div>
      <div className="relative mt-1 h-4 text-[11px] tabular-nums text-[#94a1ab]">
        {marcas.map(i => dados[i] && (
          <span key={i} className={`absolute whitespace-nowrap ${i === 0 ? "" : i === dados.length - 1 ? "-translate-x-full" : "-translate-x-1/2"}`}
            style={{ left: `${i === 0 ? 0 : i === dados.length - 1 ? 100 : ((i + 0.5) / dados.length) * 100}%` }}>{rotulo(dados[i].t)}</span>
        ))}
      </div>
    </div>
  );
}
