// Login que não cai com o relógio do computador errado (2026-12-22, os clientes da Glenda "sumiram" da tela: o relógio
// dela estava 54 min atrasado, o site achava que o login vencido ainda valia e o banco recusava tudo com 401).
// 1) A validade do login passa a ser contada pelo relógio do próprio computador, e não pela hora do servidor.
// 2) Se mesmo assim o banco recusar por login vencido, renova o login e repete o pedido uma vez.
const ehLoginVencido = async (r: Response, url: string) => {
  if (r.status !== 400 && r.status !== 401 && r.status !== 403) return false;
  if (r.status === 401 && /\/(rest|functions)\/v1\//.test(url)) return true;
  try { return /jwt expired|token is expired|"?exp"? claim/i.test(await r.clone().text()); } catch { return false; }
};

export function criarFetchLogin(renovar: () => Promise<string | null>, buscar: typeof fetch = (i, o) => fetch(i, o)): typeof fetch {
  let renovando: Promise<string | null> | null = null;
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const r = await buscar(input, init);

    if (url.includes("/auth/v1/")) {
      // sem "expires_at" a biblioteca calcula a validade com o relógio local (agora + expires_in)
      if (r.ok && /\/auth\/v1\/(token|signup|verify)\b/.test(url)) {
        try {
          const d = await r.clone().json();
          if (d?.expires_in && d?.expires_at) {
            delete d.expires_at;
            return new Response(JSON.stringify(d), { status: r.status, statusText: r.statusText, headers: r.headers });
          }
        } catch { /* resposta sem JSON: segue como veio */ }
      }
      return r;
    }

    const headers = new Headers(init?.headers);
    const usado = (headers.get("Authorization") || "").replace(/^Bearer /, "");
    // só login de usuário (três partes); a chave pública do site não vence
    if (usado.split(".").length !== 3 || !(await ehLoginVencido(r, url))) return r;
    renovando ??= renovar().catch(() => null).finally(() => { renovando = null; });
    const novo = await renovando;
    if (!novo || novo === usado) return r;
    headers.set("Authorization", `Bearer ${novo}`);
    return buscar(input, { ...init, headers });
  };
}
