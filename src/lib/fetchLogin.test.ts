import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { criarFetchLogin } from "./fetchLogin";
const b=(o:any)=>Buffer.from(JSON.stringify(o)).toString("base64url");
// servidor de mentira com a hora certa; o relógio do cliente fica errado
const cenario=(desvioSeg:number,comFix=true)=>{let real=1797978302;let n=0;let vivo="r0";const log:string[]=[];
 const tok=()=>{n++;vivo="r"+n;return{access_token:`${b({alg:"ES256"})}.${b({sub:"u",exp:real+3600,iat:real,n})}.x`,token_type:"bearer",expires_in:3600,expires_at:real+3600,refresh_token:vivo,user:{id:"u",aud:"a",email:"x"}}};
 const srv=vi.fn(async(i:any,init:any)=>{const u=String(i.url??i);const J=(s:number,o:any)=>new Response(JSON.stringify(o),{status:s,headers:{"content-type":"application/json"}});
  if(u.includes("/auth/v1/token")){log.push("token");if(u.includes("refresh")&&JSON.parse(init.body).refresh_token!==vivo)return J(400,{error_code:"refresh_token_already_used"});return J(200,tok())}
  const a=new Headers(init?.headers).get("Authorization")!.slice(7);const p=JSON.parse(Buffer.from(a.split(".")[1],"base64url").toString());
  if(p.exp<real){log.push("401");return J(401,{code:"PGRST303",message:"JWT expired"})}log.push("ok "+(init.method||"GET"));return J(200,[{id:1},{id:2},{id:3},{id:4}])});
 const m=new Map<string,string>();let c:any;const f=comFix?criarFetchLogin(async()=>(await c.auth.refreshSession()).data.session?.access_token??null,srv as any):srv;
 const novo=()=>c=createClient("https://x.supabase.co","sb_publishable_x",{auth:{autoRefreshToken:false,persistSession:true,storage:{getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,v),removeItem:k=>void m.delete(k)}},global:{fetch:f as any}});
 const set=()=>vi.setSystemTime((real-desvioSeg)*1000);set();novo();return{c:()=>c,novo,log,m,anda:(s:number)=>{real+=s;set()}}};
describe("login com relógio errado",()=>{beforeEach(()=>{vi.useFakeTimers({toFake:["Date"]})});afterEach(()=>{vi.useRealTimers()});
 const entrar=(x:any)=>x.c().auth.signInWithPassword({email:"x",password:"y"});
 it("ANTES: atrasado 54 min some tudo",async()=>{const x=cenario(3235,false);await entrar(x);x.anda(3700);const r=await x.c().from("t").select();expect(r.error?.message).toBe("JWT expired")});
 for(const d of [3235,0,-3600,7200])it("agora: desvio "+d+"s",async()=>{const x=cenario(d);await entrar(x);for(let i=0;i<5;i++){const r=await x.c().from("t").select();expect(r.data?.length).toBe(4);x.anda(1900)}expect(x.log).not.toContain("401");expect(x.log.filter(l=>l==="token").length).toBeLessThan(5)});
 it("login antigo guardado: recupera, 10 pedidos juntos, 1 renovação",async()=>{const x=cenario(3235);await entrar(x);const k=[...x.m.keys()].find(k=>k.endsWith("auth-token"))!;const s=JSON.parse(x.m.get(k)!);s.expires_at+=3235;x.m.set(k,JSON.stringify(s));x.anda(3700);x.novo();x.log.length=0;
  const rs=await Promise.all(Array.from({length:10},(_,i)=>i%2?x.c().from("t").select():x.c().from("t").update({a:1}).eq("id",1).select()));for(const r of rs)expect(r.error).toBeNull();expect(x.log.filter(l=>l==="token").length).toBe(1)});
});
