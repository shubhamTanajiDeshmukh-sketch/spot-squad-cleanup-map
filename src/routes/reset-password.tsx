import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import spotlessCss from "../legacy/spotless.css?url";
import appCss from "../components/spotless/app.css?url";
import { Shell, shellLinks } from "@/components/spotless/Shell";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set a new password — SpotLess" },
      { name: "description", content: "Choose a new password for your SpotLess account." },
      { property: "og:title", content: "Set a new password — SpotLess" },
      { property: "og:description", content: "Choose a new password for your SpotLess account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
    links: [...shellLinks, { rel: "stylesheet", href: spotlessCss }, { rel: "stylesheet", href: appCss }],
  }),
  component: Reset,
});

function Reset() {
  const navigate = useNavigate();
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return setMsg("This reset link is invalid or expired. Request a new one.");
    navigate({ to: "/dashboard", replace: true });
  }
  return (
    <Shell>
      <form className="sl-card sl-form" style={{ maxWidth: 440, margin: "20px auto" }} onSubmit={submit}>
        <span className="mini-label">RESET PASSWORD</span><h2>Set a new password</h2>
        <label htmlFor="pw">New password</label><input id="pw" type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} />
        <button className="btn btn-primary full-width" style={{ marginTop: 18 }}>Save password</button>
        {msg && <p className="sl-error">{msg}</p>}
      </form>
    </Shell>
  );
}
