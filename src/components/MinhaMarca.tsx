import { useEffect, useRef, useState } from "react";
import { ImageIcon, Loader2, Palette, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { supabase } from "@/integrations/supabase/client";
import { carregarMarca, ehAdminDeVerdade, MARCA_PADRAO } from "@/lib/marca";

// Configurações → Minha marca (2026-12-04, o usuário vai alugar o sistema): nome, WhatsApp e logotipo da conta, que
// aparecem no menu, nos PDFs, nas mensagens para o cliente, na Carteira e no Acompanhamento do cliente e nos avisos no
// celular dele. Sem marca própria vale a padrão (Passarinho Assessoria Bélica). Cada conta só vê e muda a própria.
const maskTel = (v: string) => {
  const d = v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};

export function MinhaMarca() {
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [temMarca, setTemMarca] = useState(false);
  const [nome, setNome] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [logoUrl, setLogoUrl] = useState("");        // a logo já salva
  const [arquivo, setArquivo] = useState<File | null>(null); // a logo nova escolhida (ainda não enviada)
  const [previa, setPrevia] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // Contratado do contrato / outorgado da procuração (2026-12-04): o admin guarda no app_config, como sempre; cada outra
  // conta guarda o dela aqui (marca_conta.contratado). É o mesmo que se edita dentro do Contrato de Assessoria
  // admin de VERDADE (papel no banco): o isAdmin das telas também vale para moderador, e o contratado do dono do
  // sistema aparecia na conta de quem aluga (2026-12-04)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  useEffect(() => { ehAdminDeVerdade().then(setIsAdmin); }, []);
  const carregandoPapel = isAdmin === null;
  const [contratado, setContratado] = useState<Record<string, string>>({});
  const [salvandoCt, setSalvandoCt] = useState(false);
  useEffect(() => {
    if (carregandoPapel) return;
    (async () => {
      if (isAdmin) {
        const { data } = await supabase.from("app_config" as any).select("valor").eq("chave", "contratado").maybeSingle();
        setContratado(((data as any)?.valor as Record<string, string>) || {});
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data } = await supabase.from("marca_conta" as any).select("contratado").eq("owner_id", user.id).maybeSingle();
        setContratado(((data as any)?.contratado as Record<string, string>) || {});
      }
    })();
  }, [isAdmin, carregandoPapel]);
  const salvarContratado = async () => {
    if (!(contratado.nome || "").trim()) { toast.error("Preencha ao menos o nome do contratado."); return; }
    setSalvandoCt(true);
    try {
      let error: { message: string } | null = null;
      if (isAdmin) {
        ({ error } = await supabase.from("app_config" as any).upsert({ chave: "contratado", valor: contratado, updated_at: new Date().toISOString() }));
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("entre de novo no sistema");
        ({ error } = await supabase.from("marca_conta" as any).upsert({ owner_id: user.id, contratado, atualizado_em: new Date().toISOString() }));
      }
      if (error) throw new Error(error.message);
      toast.success("Dados do contratado salvos. Eles saem no Contrato de Assessoria e na Procuração.");
    } catch (e) {
      toast.error("Não deu para salvar: " + (e instanceof Error ? e.message : String(e)));
    } finally { setSalvandoCt(false); }
  };

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase.from("marca_conta" as any).select("nome,logo_url,whatsapp").eq("owner_id", user.id).maybeSingle();
        const d = data as any;
        if (d && (d.nome || d.logo_url)) { setTemMarca(true); setNome(d.nome || ""); setWhatsapp(maskTel(d.whatsapp || "")); setLogoUrl(d.logo_url || ""); }
      }
      setCarregando(false);
    })();
  }, []);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  const escolher = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|svg\+xml)$/.test(f.type)) { toast.error("Envie a logo em PNG, JPG, WEBP ou SVG."); return; }
    if (f.size > 3 * 1024 * 1024) { toast.error("A logo passa de 3 MB: use uma imagem menor."); return; }
    setArquivo(f);
    setPrevia(URL.createObjectURL(f));
  };

  const salvar = async () => {
    if (!nome.trim()) { toast.error("Preencha o nome da empresa."); return; }
    const zap = whatsapp.replace(/\D/g, "");
    if (zap.length < 10) { toast.error("Preencha o WhatsApp com DDD: é o contato que aparece para os seus clientes."); return; }
    setSalvando(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("entre de novo no sistema");
      let url = logoUrl;
      if (arquivo) {
        // nome com a hora: a logo nova não fica presa no cache do navegador do cliente
        const ext = (arquivo.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
        const caminho = `${user.id}/logo-${Date.now()}.${ext}`;
        const { error: e1 } = await supabase.storage.from("marcas").upload(caminho, arquivo, { contentType: arquivo.type, upsert: true });
        if (e1) throw e1;
        url = supabase.storage.from("marcas").getPublicUrl(caminho).data.publicUrl;
      }
      const { error } = await supabase.from("marca_conta" as any).upsert({
        owner_id: user.id, nome: nome.trim(), whatsapp: zap, logo_url: url || null, atualizado_em: new Date().toISOString(),
      });
      if (error) throw error;
      setLogoUrl(url); setArquivo(null); setPrevia(""); setTemMarca(true);
      await carregarMarca(true);
      toast.success("Marca salva. Ela já vale no menu, nos PDFs e no que vai para os seus clientes.");
    } catch (e) {
      toast.error("Não deu para salvar: " + (e instanceof Error ? e.message : String(e)));
    } finally { setSalvando(false); }
  };

  const voltarPadrao = async () => {
    if (!window.confirm(`Voltar para a marca padrão (${MARCA_PADRAO.nome})? O seu nome, WhatsApp e logo saem de tudo.`)) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    // só a marca sai: os dados do contratado (mesma linha) continuam
    const { error } = await supabase.from("marca_conta" as any)
      .update({ nome: null, logo_url: null, whatsapp: null, atualizado_em: new Date().toISOString() }).eq("owner_id", user.id);
    if (error) { toast.error("Não deu: " + error.message); return; }
    setTemMarca(false); setNome(""); setWhatsapp(""); setLogoUrl(""); setArquivo(null); setPrevia("");
    await carregarMarca(true);
    toast.success("Voltou para a marca padrão.");
  };

  const mostrar = previa || logoUrl;
  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Palette className="h-5 w-5 text-primary" />
            <h2 className="font-semibold">Minha marca</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Nome, WhatsApp e logotipo da sua empresa. Aparecem no menu do sistema, nos PDFs (declarações, contrato,
            procuração), nas mensagens que você manda para os clientes, na Carteira e no Acompanhamento do processo deles e
            nos avisos que chegam no celular deles.
          </p>
        </div>
        <Separator />
        {carregando ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
        ) : (
          <>
            <div className="space-y-1">
              <Label className="text-xs">Nome da empresa *</Label>
              <Input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Tiro Certo Assessoria" maxLength={60} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">WhatsApp da empresa *</Label>
              <Input value={whatsapp} onChange={e => setWhatsapp(maskTel(e.target.value))} placeholder="(92) 99999-9999" inputMode="tel" />
              <p className="text-[11px] text-muted-foreground">É o botão "Dúvidas? WhatsApp" que os seus clientes veem.</p>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Logotipo</Label>
              <ArrastarArquivo onArquivos={fs => escolher(fs[0])} aceitar="image/*">
                <div className="flex items-center gap-4 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3">
                  <div className="h-20 w-28 shrink-0 rounded-lg border bg-white flex items-center justify-center overflow-hidden">
                    {mostrar ? <img src={mostrar} alt="Logo" className="max-h-full max-w-full object-contain" />
                      : <ImageIcon className="h-6 w-6 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 space-y-2">
                    <p className="text-xs text-muted-foreground">Arraste a imagem aqui ou selecione. PNG com fundo transparente fica melhor.</p>
                    <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => inputRef.current?.click()}>
                      <Upload className="h-3.5 w-3.5" /> Selecionar imagem
                    </Button>
                    {arquivo && <p className="text-[11px] text-amber-400">Imagem nova escolhida: clique em Salvar.</p>}
                  </div>
                </div>
                <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden"
                  onChange={e => { escolher(e.target.files?.[0]); e.target.value = ""; }} />
              </ArrastarArquivo>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button onClick={salvar} disabled={salvando} className="gap-1.5">
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar marca
              </Button>
              {temMarca && (
                <Button variant="outline" onClick={voltarPadrao} disabled={salvando} className="gap-1.5">
                  <RotateCcw className="h-4 w-4" /> Voltar à marca padrão
                </Button>
              )}
            </div>

            {/* Contratado / outorgado (2026-12-04): a procuração de outra conta saía com o nome do dono do sistema */}
            <Separator />
            <div>
              <h3 className="font-semibold text-sm">Contratado do contrato e outorgado da procuração</h3>
              <p className="text-xs text-muted-foreground">
                Quem assina pela empresa: sai no Contrato de Assessoria (contratado) e na Procuração (outorgado). São os
                mesmos dados que você edita dentro do contrato.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                ["nome", "Nome completo *", true], ["cpf", "CPF", false], ["rg", "RG (com órgão)", false],
                ["nacionalidade", "Nacionalidade", false], ["estadoCivil", "Estado civil", false],
                ["endereco", "Endereço (rua, número, bairro)", false], ["cep", "CEP", false],
                ["cidadeUf", "Cidade/UF", false], ["telefone", "Telefone", false], ["email", "E-mail", false],
              ] as [string, string, boolean][]).map(([k, rot, maiusc]) => (
                <div key={k} className={`space-y-1 ${k === "endereco" ? "sm:col-span-2" : ""}`}>
                  <Label className="text-xs">{rot}</Label>
                  <Input value={contratado[k] || ""} className={maiusc ? "uppercase" : ""}
                    onChange={e => setContratado(c => ({ ...c, [k]: maiusc ? e.target.value.toUpperCase() : e.target.value }))} />
                </div>
              ))}
            </div>
            <Button onClick={salvarContratado} disabled={salvandoCt} variant="outline" className="gap-1.5">
              {salvandoCt && <Loader2 className="h-4 w-4 animate-spin" />} Salvar dados do contratado
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
