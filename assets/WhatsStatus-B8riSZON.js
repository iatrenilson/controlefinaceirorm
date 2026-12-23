import{c as d,r as c,j as o,s as i}from"./index-CC0vm86C.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const u=d("Bot",[["path",{d:"M12 8V4H8",key:"hb8ula"}],["rect",{width:"16",height:"12",x:"4",y:"8",rx:"2",key:"enze0r"}],["path",{d:"M2 14h2",key:"vft8re"}],["path",{d:"M20 14h2",key:"4cs60a"}],["path",{d:"M15 13v2",key:"1xurst"}],["path",{d:"M9 13v2",key:"rq6x2g"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const l=d("UserRound",[["circle",{cx:"12",cy:"8",r:"5",key:"1hypcn"}],["path",{d:"M20 21a8 8 0 0 0-16 0",key:"rfgkzh"}]]);function h(){const[e,s]=c.useState(void 0);return c.useEffect(()=>{let t=!0;const a=()=>i.from("app_config").select("valor").eq("chave","whatsapp_status").maybeSingle().then(({data:r})=>{t&&s((r==null?void 0:r.valor)||null)});a();const n=setInterval(()=>{document.visibilityState==="visible"&&a()},2e4);return()=>{t=!1,clearInterval(n)}},[]),e}function m({st:e}){if(e===void 0)return o.jsx("span",{className:"text-xs text-muted-foreground",children:"Verificando o WhatsApp…"});const t=!!e&&Date.now()-+new Date(e.visto_em)<15e4&&e.conectado,a=t?e.atende?"border-green-500/50 bg-green-500/10 text-green-300":"border-amber-500/50 bg-amber-500/10 text-amber-300":"border-red-500/50 bg-red-500/10 text-red-300",n=t?e.atende?"bg-green-500 animate-pulse":"bg-amber-400":"bg-red-500",r=t?`WhatsApp conectado${e.numero?` (final ${e.numero})`:""} no ${e.computador||"computador"}`+(e.atende?" — respondendo":" — chave Pedidos desligada nele: não responde nem envia"):"WhatsApp desconectado — abra o WhatsApp Web no computador com a Passarinho";return o.jsxs("span",{className:`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${a}`,children:[o.jsx("span",{className:`h-2.5 w-2.5 rounded-full ${n}`}),r]})}export{u as B,m as S,l as U,h as u};
