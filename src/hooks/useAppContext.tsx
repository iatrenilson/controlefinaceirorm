import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User } from "@supabase/supabase-js";

const TRIAL_HOURS = 72; // teste de 3 dias (o usuário pediu, 2026-12-04; antes 24 h)

interface AppContextValue {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  isModerator: boolean;
  isRestricted: boolean;
  hasAccess: boolean;
  isTrialActive: boolean;
  isTrialExpired: boolean;
  hoursLeft: number;
  trialStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  planName: string | null;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [isAdmin, setIsAdmin] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [isRestricted, setIsRestricted] = useState(false);
  const [trialStartedAt, setTrialStartedAt] = useState<string | null>(null);
  const [subscriptionExpiresAt, setSubscriptionExpiresAt] = useState<string | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  // Start as true to prevent paywall flash before roles are fetched
  const [dataLoading, setDataLoading] = useState(true);

  // Auth listener
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      // Preserve object reference when same user — prevents re-fetch of roles/subscriptions on TOKEN_REFRESHED
      setUser(prev => {
        const next = session?.user ?? null;
        if (prev?.id === next?.id) return prev;
        return next;
      });
      setAuthLoading(false);
    });
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error?.message?.includes("Refresh Token Not Found")) {
        supabase.auth.signOut();
        setUser(null);
      } else {
        setUser(prev => {
          const next = session?.user ?? null;
          if (prev?.id === next?.id) return prev;
          return next;
        });
      }
      setAuthLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  // Fetch role + subscription in parallel once user is known
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setIsAdmin(false);
      setIsModerator(false);
      setIsRestricted(false);
      setTrialStartedAt(null);
      setSubscriptionExpiresAt(null);
      setPlanName(null);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);

    // Admin/moderador lembrado neste navegador: a tela abre na hora e a conferência no
    // servidor atualiza em segundo plano (antes cada página esperava ~1,6 s por ela)
    const CACHE_PAPEIS = "rw_papeis_v1";
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_PAPEIS) || "null");
      if (c && c.userId === user.id && (c.isAdmin || c.isModerator)) {
        setIsAdmin(!!c.isAdmin);
        setIsModerator(!!c.isModerator);
        setIsRestricted(!!c.isRestricted);
        setSubscriptionExpiresAt(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString());
        setPlanName("admin");
        setDataLoading(false);
      }
    } catch { /* sem cache: espera o servidor */ }

    // Fetch roles first — if admin/moderator, skip subscription check entirely
    supabase.from("user_roles").select("role").eq("user_id", user.id)
      .then(async (rolesResult) => {
        // Roles
        let userIsAdmin = false;
        let userIsModerator = false;
        if (!rolesResult.error && rolesResult.data) {
          userIsAdmin = rolesResult.data.some((r) => r.role === "admin");
          userIsModerator = rolesResult.data.some((r) => r.role === "moderator");
          const userIsRestricted = rolesResult.data.some((r) => r.role === ("restrito" as any));
          setIsAdmin(userIsAdmin);
          setIsModerator(userIsModerator);
          setIsRestricted(userIsRestricted);
          try {
            localStorage.setItem(CACHE_PAPEIS, JSON.stringify({
              userId: user.id, isAdmin: userIsAdmin, isModerator: userIsModerator, isRestricted: userIsRestricted,
            }));
          } catch { /* navegador sem localStorage */ }
        }

        // Admins/moderators always have access — skip subscription check
        // Also bypass for the system owner email in case role query fails
        if (userIsAdmin || userIsModerator || user.email === "iat.renilson.martins@gmail.com") {
          setIsAdmin(true);
          setSubscriptionExpiresAt(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString());
          setPlanName("admin");
          setDataLoading(false);
          return;
        }

        // Subscription check for regular users
        const subResult = await supabase
          .from("subscriptions")
          .select("trial_started_at, subscription_expires_at, plan_name")
          .eq("user_id", user.id)
          .maybeSingle();

        if (subResult.error || !subResult.data) {
          // Create fallback trial record
          const { data: newSub } = await supabase
            .from("subscriptions")
            .insert({ user_id: user.id, trial_started_at: new Date().toISOString() })
            .select("trial_started_at, subscription_expires_at, plan_name")
            .single();
          if (newSub) {
            setTrialStartedAt(newSub.trial_started_at);
            setSubscriptionExpiresAt(newSub.subscription_expires_at);
            setPlanName(newSub.plan_name);
          }
        } else {
          setTrialStartedAt(subResult.data.trial_started_at);
          setSubscriptionExpiresAt(subResult.data.subscription_expires_at);
          setPlanName(subResult.data.plan_name);
        }

        setDataLoading(false);
      });
  }, [user?.id, authLoading]);

  const loading = authLoading || dataLoading;

  // Compute access flags
  const now = new Date();
  let hasAccess = false;
  let isTrialActive = false;
  let isTrialExpired = false;
  let hoursLeft = 0;

  if (!loading) {
    if (isAdmin || isModerator) {
      hasAccess = true;
    } else if (subscriptionExpiresAt && new Date(subscriptionExpiresAt) > now) {
      hasAccess = true;
    } else if (trialStartedAt) {
      const trialEnd = new Date(new Date(trialStartedAt).getTime() + TRIAL_HOURS * 60 * 60 * 1000);
      const msLeft = trialEnd.getTime() - now.getTime();
      hoursLeft = Math.max(0, msLeft / (1000 * 60 * 60));
      if (msLeft > 0) {
        hasAccess = true;
        isTrialActive = true;
      } else {
        isTrialExpired = true;
      }
    } else {
      isTrialExpired = true;
    }
  }

  const signOut = async () => { await supabase.auth.signOut(); };

  return (
    <AppContext.Provider value={{
      user, loading,
      isAdmin, isModerator, isRestricted,
      hasAccess, isTrialActive, isTrialExpired, hoursLeft,
      trialStartedAt, subscriptionExpiresAt, planName,
      signOut,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppContext must be used within AppProvider");
  return ctx;
};
