import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const shellLinks = [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap" },
];

export function Shell({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="sl-app">
      <header className="site-header">
        <Link className="brand" to="/" aria-label="SpotLess home"><span className="brand-mark">S<span>+</span></span><span>spot<span className="brand-light">less</span><small>COMMUNITY CLEANUP</small></span></Link>
        <nav style={{ display: "flex" }}>{right}</nav>
      </header>
      <main className="section-wrap" style={{ paddingTop: 32, paddingBottom: 80 }}>{children}</main>
    </div>
  );
}
