// Mapa da central: o computador no meio e os sistemas ligados nele. O ponto anda na linha só quando há movimento de verdade.
export type Ponto = { nome: string; info: string; estado: "ok" | "ativo" | "fora" | "neutro" };

const COR = { ok: "#00a888", ativo: "#338ced", fora: "#eb6263", neutro: "#56616b" };
const LADOS = {
  carteira: { x: 10, y: 34, d: "M168 60 C 230 60 236 118 268 132" },
  whats: { x: 10, y: 194, d: "M168 220 C 230 220 236 164 268 150" },
  portal: { x: 472, y: 14, d: "M372 126 C 410 108 408 40 472 40" },
  sinarm: { x: 472, y: 114, d: "M382 141 C 410 141 440 140 472 140" },
  banco: { x: 472, y: 214, d: "M372 156 C 410 174 408 240 472 240" },
};
export type Lado = keyof typeof LADOS;

export default function Mapa({ pontos, servidor, batida }: {
  pontos: Record<Lado, Ponto>; servidor: { nome: string; grande: string; frase: string; estado: Ponto["estado"] }; batida: number;
}) {
  const cor = COR[servidor.estado];
  return (
    <svg viewBox="0 0 640 282" className="h-full w-full" role="img" aria-label={`${servidor.nome}: ${servidor.grande}. ${servidor.frase}`}>
      <defs>
        <radialGradient id="srv-luz"><stop offset="0" stopColor={cor} stopOpacity=".28" /><stop offset="1" stopColor={cor} stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="320" cy="141" r="120" fill="url(#srv-luz)" />
      {(Object.keys(LADOS) as Lado[]).map(k => {
        const l = LADOS[k], p = pontos[k], c = COR[p.estado], ativo = p.estado === "ativo";
        return (
          <g key={k}>
            <path d={l.d} fill="none" stroke={ativo ? c : p.estado === "fora" ? c : "#2a343c"} strokeWidth={ativo ? 2 : 1.5} strokeOpacity={ativo ? 0.6 : 1} />
            {ativo && [0, 0.8].map(a => <circle key={a} r="4" fill="#cfe5ff" className="srv-ponto" style={{ offsetPath: `path("${l.d}")`, animationDelay: `${a}s` }} />)}
            {/* o banco pisca uma vez a cada leitura */}
            {k === "banco" && !ativo && p.estado === "ok" && <circle key={batida} r="3.5" fill={c} className="srv-batida" style={{ offsetPath: `path("${l.d}")` }} />}
            <rect x={l.x} y={l.y} width="158" height="52" rx="10" fill="#141b20" stroke={ativo || p.estado === "fora" ? c : "#26303a"} />
            <circle cx={l.x + 17} cy={l.y + 19} r="4.5" fill={c} />
            <text x={l.x + 30} y={l.y + 23.5} fontSize="13.5" fontWeight="600" fill="#eef2f4">{p.nome}</text>
            <text x={l.x + 30} y={l.y + 41} fontSize="11.5" fill="#94a1ab">{p.info}</text>
          </g>
        );
      })}
      <circle cx="320" cy="141" r="62" fill="#0e1418" stroke="#26303a" strokeWidth="6" />
      <circle cx="320" cy="141" r="62" fill="none" stroke={cor} strokeWidth="6" strokeLinecap="round"
        strokeDasharray={servidor.estado === "ativo" ? "110 280" : undefined} className={servidor.estado === "ativo" ? "srv-gira" : undefined} />
      <text x="320" y="122" textAnchor="middle" fontSize="12" fill="#94a1ab">{servidor.nome.slice(0, 16)}</text>
      <text x="320" y="152" textAnchor="middle" fontSize="27" fontWeight="700" fill="#eef2f4" className="tabular-nums">{servidor.grande}</text>
      <text x="320" y="264" textAnchor="middle" fontSize="14.5" fontWeight="600" fill="#eef2f4">{servidor.frase.length > 30 ? servidor.frase.slice(0, 29).trim() + "…" : servidor.frase}</text>
    </svg>
  );
}
