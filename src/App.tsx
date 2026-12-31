import { lazy, Suspense, useEffect } from "react";
import type { ComponentType } from "react";
import NotificationBell from "@/components/NotificationBell";
import ConsultaGeralAoVivo from "@/components/ConsultaGeralAoVivo";
import PassarinhoDesatualizada from "@/components/PassarinhoDesatualizada";
import PassarinhoDownload from "@/components/PassarinhoDownload";
import PassarinhoFila from "@/components/PassarinhoFila";
import PassarinhoChaveFila from "@/components/PassarinhoChaveFila";
import DigitalClock from "@/components/DigitalClock";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { AppProvider, useAppContext } from "@/hooks/useAppContext";
import { PaywallScreen } from "@/components/PaywallScreen";
import { TrialBanner } from "@/components/TrialBanner";
import { supabase } from "@/integrations/supabase/client";
import { useMarca, usarAppDaMarca } from "@/lib/marca";

// Cada página vira um arquivo separado: o site abre baixando só a página aberta
// (antes baixava o site inteiro, ~2 MB, para abrir qualquer tela)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pagina = (importar: () => Promise<{ default: ComponentType<any> }>) =>
  lazy(() => importar()
    .then(m => { sessionStorage.removeItem("rw_recarregou"); return m; })
    .catch(() => {
      // Depois de publicar uma versão nova os arquivos antigos somem: recarrega uma vez para pegar os novos
      if (!sessionStorage.getItem("rw_recarregou")) {
        sessionStorage.setItem("rw_recarregou", "1");
        window.location.reload();
        return new Promise<never>(() => {});
      }
      return {
        default: () => (
          <div className="min-h-screen flex items-center justify-center bg-background p-6 text-center">
            <p className="text-muted-foreground">Não foi possível carregar esta tela. Confira a internet e recarregue a página.</p>
          </div>
        ),
      };
    }));

const Dashboard = pagina(() => import("./pages/Dashboard"));
const Index = pagina(() => import("./pages/Index"));
const Emprestimos = pagina(() => import("./pages/Emprestimos"));
const Relatorios = pagina(() => import("./pages/Relatorios"));
const Admin = pagina(() => import("./pages/Admin"));
const DelayEsportivo = pagina(() => import("./pages/DelayEsportivo"));
const DelayDashboard = pagina(() => import("./pages/DelayDashboard"));
const Configuracoes = pagina(() => import("./pages/Configuracoes"));
const Auth = pagina(() => import("./pages/Auth"));
const ResetPassword = pagina(() => import("./pages/ResetPassword"));
const Perfil = pagina(() => import("./pages/Perfil"));
const NotFound = pagina(() => import("./pages/NotFound"));
const DelayAddClient = pagina(() => import("./pages/DelayAddClient"));
const DelayViewer = pagina(() => import("./pages/DelayViewer"));
const Declaracoes = pagina(() => import("./pages/Declaracoes"));
const Laudos = pagina(() => import("./pages/Laudos"));
const CadastroPublico = pagina(() => import("./pages/CadastroPublico"));
const CarteiraCliente = pagina(() => import("./pages/CarteiraCliente"));
const CarteiraCadastro = pagina(() => import("./pages/CarteiraCadastro"));
const AcompanhamentoCliente = pagina(() => import("./pages/AcompanhamentoCliente"));
const CarteiraDIgital = pagina(() => import("./pages/CarteiraDIgital"));
const CadastrosAdmin = pagina(() => import("./pages/CadastrosAdmin"));
const DocsCR = pagina(() => import("./pages/DocsCR"));
const Anotacoes = pagina(() => import("./pages/Anotacoes"));
const WhatsAppBot = pagina(() => import("./pages/WhatsAppBot"));
const GruPix = pagina(() => import("./pages/GruPix"));
const InstalarMozilla = pagina(() => import("./pages/InstalarMozilla"));
const Atendimento = pagina(() => import("./pages/Atendimento"));
const Servidor = pagina(() => import("./pages/Servidor"));
const FinanceiroClientes = pagina(() => import("./pages/FinanceiroClientes"));
const Cpa = pagina(() => import("./pages/Cpa"));
const ImageToPdf = pagina(() => import("./pages/ImageToPdf"));
const ColaboradorPortal = pagina(() => import("./pages/ColaboradorPortal"));

const Carregando = () => (
  <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>
);

const AdminRoute = ({ children }: { children?: React.ReactNode }) => {
  const { isAdmin, loading } = useAppContext();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>;
  if (!isAdmin) return <Navigate to="/" replace />;
  return children ? <>{children}</> : <Admin />;
};

const DelayRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAdmin, isModerator, loading } = useAppContext();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>;
  // usuário comum (sem papel) só usa Carteira CAC e Sinarm CAC (2026-12-04): o resto leva para Clientes Armas
  if (!isAdmin && !isModerator) return <Navigate to="/declaracoes" replace />;
  return <>{children}</>;
};

// Tela inicial: o admin abre em Anotações (o usuário pediu, 2026-12-08: "só o meu"); os outros, como antes
const Inicio = () => {
  const { isAdmin, loading } = useAppContext();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>;
  if (isAdmin) return <Navigate to="/anotacoes" replace />;
  return <DelayRoute><Dashboard /></DelayRoute>;
};

// O Chrome do admin está em "continuar de onde parou" e reabria o site na última página (Contrato Clientes).
// O usuário pediu (2026-12-08): "quero que pra mim abra em anotacoes". Então, quando o admin ABRE o site de novo
// (site fechado há mais de 10 min, sem ser F5 e sem endereço com detalhes, como os links da Passarinho),
// vai para Anotações. Navegar dentro do site e apertar F5 continuam como antes.
const VISTO_EM = "rw_site_visto_em";
const ultimaVisita = Number(localStorage.getItem(VISTO_EM) || 0);
let aberturaConferida = false;
const AbrirEmAnotacoes = () => {
  const { isAdmin, loading } = useAppContext();
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    const marcar = () => localStorage.setItem(VISTO_EM, String(Date.now()));
    marcar();
    const t = setInterval(marcar, 60000);
    window.addEventListener("pagehide", marcar);
    return () => { clearInterval(t); window.removeEventListener("pagehide", marcar); };
  }, []);
  useEffect(() => {
    if (loading || aberturaConferida) return;
    aberturaConferida = true;
    // /servidor também não (2026-12-29): o notebook religado tem que voltar na tela dele
    if (!isAdmin || pathname === "/anotacoes" || pathname === "/servidor" || search || hash) return;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "reload") return;
    if (Date.now() - ultimaVisita < 10 * 60000) return;
    navigate("/anotacoes", { replace: true });
  }, [loading, isAdmin, pathname, search, hash, navigate]);
  return null;
};

const queryClient = new QueryClient();

const ProtectedLayout = () => {
  const { user, loading, isAdmin, isModerator, hasAccess, isTrialActive, isTrialExpired, hoursLeft, trialStartedAt } = useAppContext();
  const { pathname } = useLocation();
  // conta parceira: o site instalado no celular dela leva o nome e a logo dela (2026-12-21)
  const marca = useMarca();
  useEffect(() => { if (user) usarAppDaMarca(marca); }, [user, marca]);

  // Track online presence
  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel("online-users");
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ user_id: user.id, email: user.email });
      }
    });
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>;
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (!hasAccess && !isAdmin && !isModerator) {
    return <PaywallScreen isTrialExpired={isTrialExpired} hoursLeft={hoursLeft} />;
  }

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full flex-col">
        {isTrialActive && trialStartedAt && (
          <TrialBanner trialStartedAt={trialStartedAt} />
        )}
        <div className="flex flex-1 w-full">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <div className="sticky top-0 z-20 flex items-center justify-between h-12 border-b bg-card/80 backdrop-blur-sm px-2 lg:hidden">
            <SidebarTrigger />
            <div className="flex items-center gap-3">
              <DigitalClock />
              <PassarinhoChaveFila />
              <PassarinhoFila />
              <PassarinhoDownload />
              <NotificationBell perguntarAvisos />
            </div>
          </div>
          <div className="hidden lg:flex sticky top-0 z-20 items-center justify-end h-12 border-b bg-card/80 backdrop-blur-sm px-4 gap-4">
            <DigitalClock />
            <PassarinhoChaveFila />
            <PassarinhoFila />
            <PassarinhoDownload />
            <NotificationBell />
          </div>
          <PassarinhoDesatualizada />
          {/* a tela Servidor já mostra a consulta: sem o quadro por cima */}
          {pathname !== "/servidor" && <ConsultaGeralAoVivo />}
          <AbrirEmAnotacoes />
          <Suspense fallback={<Carregando />}>
          <Routes>
            {/* admin abre em Anotações; moderador no Dashboard; usuário comum em Clientes */}
            <Route path="/" element={<Inicio />} />
            <Route path="/dashboard" element={<DelayRoute><Dashboard /></DelayRoute>} />
            <Route path="/financeiro" element={<DelayRoute><Index /></DelayRoute>} />
            <Route path="/emprestimos" element={<DelayRoute><Emprestimos /></DelayRoute>} />
            <Route path="/relatorios" element={<DelayRoute><Relatorios /></DelayRoute>} />
            <Route path="/configuracoes" element={<Configuracoes />} />
            <Route path="/perfil" element={<Perfil />} />
            <Route path="/admin" element={<AdminRoute />} />
            <Route path="/delay-esportivo" element={<DelayRoute><DelayEsportivo /></DelayRoute>} />
            <Route path="/delay-dashboard" element={<DelayRoute><DelayDashboard /></DelayRoute>} />
            <Route path="/declaracoes" element={<Declaracoes />} />
            <Route path="/laudos" element={<DelayRoute><Laudos /></DelayRoute>} />
            <Route path="/cadastros" element={<DelayRoute><CadastrosAdmin /></DelayRoute>} />
            <Route path="/docs-cr" element={<DocsCR />} />
            <Route path="/anotacoes" element={<Anotacoes />} />
            <Route path="/whatsapp" element={<AdminRoute><WhatsAppBot /></AdminRoute>} />
            <Route path="/gru-pix" element={<GruPix />} />
            <Route path="/atendimento" element={<AdminRoute><Atendimento /></AdminRoute>} />
            <Route path="/servidor" element={<AdminRoute><Servidor /></AdminRoute>} />
            <Route path="/financeiro-clientes" element={<FinanceiroClientes />} />
            <Route path="/cpa" element={<DelayRoute><Cpa /></DelayRoute>} />
            <Route path="/imagem-para-pdf" element={<ImageToPdf />} />
            <Route path="/carteira-digital" element={<CarteiraDIgital />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </div>
        </div>
      </div>
    </SidebarProvider>
  );
};

const AppRoutes = () => {
  const { user, loading } = useAppContext();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>;
  }

  return (
    <Suspense fallback={<Carregando />}>
    <Routes>
      <Route path="/auth" element={user ? <Navigate to="/" replace /> : <Auth />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/adicionar-cliente" element={<DelayAddClient />} />
      <Route path="/visualizar-delay" element={<DelayViewer />} />
      <Route path="/carteira/:id" element={<CarteiraCliente />} />
      <Route path="/carteira-cac" element={<CarteiraCadastro />} />
      <Route path="/carteira-cac/:conta" element={<CarteiraCadastro />} />
      <Route path="/acompanhamento/:id" element={<AcompanhamentoCliente />} />
      <Route path="/cadastro" element={<CadastroPublico />} />
      <Route path="/gru" element={<GruPix aberta />} />
      <Route path="/mozilla" element={<InstalarMozilla />} />
      <Route path="/area/:token" element={<ColaboradorPortal />} />
      <Route path="/*" element={<ProtectedLayout />} />
    </Routes>
    </Suspense>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
