import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import spotlessCss from "../legacy/spotless.css?url";
import appCss from "../components/spotless/app.css?url";
import { Shell, shellLinks } from "@/components/spotless/Shell";
import { useAuthState } from "@/components/spotless/AuthState";
import { GoogleButton } from "@/components/spotless/GoogleButton";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — SpotLess" },
      { name: "description", content: "Sign in or create your SpotLess account to report spots and join cleanups." },
      { property: "og:title", content: "Sign in — SpotLess" },
      { property: "og:description", content: "Sign in or create your SpotLess account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [...shellLinks, { rel: "stylesheet", href: spotlessCss }, { rel: "stylesheet", href: appCss }],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const auth = useAuthState();
  useEffect(() => {
    if (auth.ready && auth.user && !auth.recovery) navigate({ to: "/dashboard", replace: true });
    if (auth.recovery) navigate({ to: "/reset-password", replace: true });
  }, [auth.ready, auth.user, auth.recovery, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg({ ok: false, text: error.message === "Email not confirmed" ? "Please confirm your email first — check your inbox." : "Email or password is incorrect." });
    } else if (mode === "up") {
      const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + "/auth", data: { full_name: name } } });
      setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Check your email to confirm your account, then sign in." });
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + "/reset-password" });
      setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "If that email has an account, a reset link is on its way." });
    }
    } catch { setMsg({ok:false,text:"Could not reach sign-in. Please try again."}); }
    finally { setBusy(false); }
  }

  return (
    <Shell>
      <div className="sl-card sl-form" style={{ maxWidth: 440, margin: "20px auto" }}>
        <span className="mini-label">{mode === "up" ? "JOIN SPOTLESS" : mode === "forgot" ? "RESET PASSWORD" : "WELCOME BACK"}</span>
        <h2>{mode === "up" ? "Create your account" : mode === "forgot" ? "Forgot your password?" : "Sign in"}</h2>
        {mode !== "forgot" && <><GoogleButton /><p className="sl-muted" style={{ textAlign: "center" }}>or use email</p></>}
        <form onSubmit={submit}>
          {mode === "up" && <><label htmlFor="name">Your name</label><input id="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></>}
          <label htmlFor="email">Email</label><input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {mode !== "forgot" && <><label htmlFor="password">Password</label><input id="password" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></>}
          <button className="btn btn-primary full-width" style={{ marginTop: 18 }} disabled={busy}>{mode === "up" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}</button>
        </form>
        {msg && <p className={msg.ok ? "sl-ok" : "sl-error"}>{msg.text}</p>}
        <div className="sl-tabs" style={{ marginTop: 16, justifyContent: "center" }}>
          {mode !== "in" && <button className="btn btn-light btn-small" onClick={() => setMode("in")}>Sign in</button>}
          {mode !== "up" && <button className="btn btn-light btn-small" onClick={() => setMode("up")}>Create account</button>}
          {mode !== "forgot" && <button className="btn btn-light btn-small" onClick={() => setMode("forgot")}>Forgot password?</button>}
        </div>
      </div>
    </Shell>
  );
}
