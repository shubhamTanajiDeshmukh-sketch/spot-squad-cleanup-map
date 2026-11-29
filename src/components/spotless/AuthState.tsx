import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { User } from "@supabase/supabase-js";

const AuthContext = createContext<{ user: User | null; ready: boolean; recovery: boolean }>({ user: null, ready: false, recovery: false });
export const useAuthState = () => useContext(AuthContext);

// A single app-wide subscription. Recovery state must survive the consumed hash.
export function AuthState({ children }: { children: ReactNode }) {
  const router = useRouter(), queryClient = useQueryClient();
  const [state, setState] = useState<{ user: User | null; ready: boolean; recovery: boolean }>({ user: null, ready: false, recovery: false });
  useEffect(() => {
    let mounted = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    let recovery = hash.get("type") === "recovery";
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recovery = true;
      if (event === "SIGNED_OUT") recovery = false;
      if (mounted) setState({ user: session?.user ?? null, ready: true, recovery });
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      // Defer async auth/server work until outside the Auth callback lock.
      queueMicrotask(() => {
        if (!mounted) return;
        if (event === "SIGNED_OUT") queryClient.clear();
        router.invalidate();
        if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
      });
    });
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setState({ user: data.user, ready: true, recovery });
    }).catch(() => { if (mounted) setState({ user: null, ready: true, recovery: false }); });
    return () => { mounted = false; data.subscription.unsubscribe(); };
  }, [router, queryClient]);
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
