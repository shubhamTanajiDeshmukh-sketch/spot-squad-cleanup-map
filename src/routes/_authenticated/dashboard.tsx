import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import spotlessCss from "../../legacy/spotless.css?url";
import appCss from "../../components/spotless/app.css?url";
import { Shell, shellLinks } from "@/components/spotless/Shell";
import { getFix, LiveCamera, type Shot } from "@/components/spotless/LiveCamera";
import { statusLabel, statusColor } from "@/lib/geo";
import { acceptReport, cancelTask, getDashboard, markNotesRead, rejectReport, requestVolunteer, reviewCleanup, setVolunteer, startCleanup, submitCleanup, updateProfile } from "@/lib/spotless.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — SpotLess" },
      { name: "description", content: "Your SpotLess reports, cleanup tasks, credits and notifications." },
      { property: "og:title", content: "Dashboard — SpotLess" },
      { property: "og:description", content: "Your SpotLess reports, tasks and credits." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [...shellLinks, { rel: "stylesheet", href: spotlessCss }, { rel: "stylesheet", href: appCss }],
  }),
  component: Dashboard,
});

const errText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error:\s*/, "") : "Something went wrong.");
const when = (d: string) => new Date(d).toLocaleString();
function Pill({ status }: { status: string }) {
  const c = statusColor(status);
  return <span className={`status-pill status-${statusLabel(status).replace(" ", "-")}`} data-color={c ?? ""}>{statusLabel(status)}</span>;
}

function Dashboard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [tab, setTab] = useState<"citizen" | "volunteer" | "admin">("citizen");
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const fetchDash = useServerFn(getDashboard);
  const q = useQuery({ queryKey: ["dashboard", pos], queryFn: () => fetchDash({ data: pos ?? {} }) });
  const run = (fn: () => Promise<unknown>, ok: string) => async () => {
    setFlash(null);
    try { await fn(); setFlash({ ok: true, text: ok }); await qc.invalidateQueries({ queryKey: ["dashboard"] }); }
    catch (e) { setFlash({ ok: false, text: errText(e) }); }
  };
  const fns = { accept: useServerFn(acceptReport), start: useServerFn(startCleanup), cancel: useServerFn(cancelTask), review: useServerFn(reviewCleanup), vol: useServerFn(setVolunteer), reject: useServerFn(rejectReport), req: useServerFn(requestVolunteer), read: useServerFn(markNotesRead), profile: useServerFn(updateProfile) };

  async function signOut() {
    await qc.cancelQueries(); qc.clear(); await supabase.auth.signOut(); navigate({ to: "/auth", replace: true });
  }
  const d = q.data;
  const isVol = !!d && (d.roles.includes("volunteer") || d.roles.includes("admin"));
  const isAdmin = !!d?.roles.includes("admin");
  const unread = d?.notes.filter((n) => !n.read_at).length ?? 0;

  return (
    <Shell right={<><Link to="/">Home</Link><button className="btn btn-dark btn-small" onClick={signOut}>Sign out</button></>}>
      {q.isLoading && <p className="sl-muted">Loading your dashboard…</p>}
      {q.error && <p className="sl-error">{errText(q.error)}</p>}
      {d && (
        <>
          <span className="mini-label">YOUR SPOTLESS</span>
          <h1 style={{ fontSize: 32, margin: "8px 0 4px" }}>Hi, {d.profile?.display_name ?? "there"}</h1>
          <p className="sl-muted">Roles: {d.roles.join(", ")} · {d.profile?.total_credits ?? 0} Civic Credits</p>
          <div className="sl-tabs">
            <button className={`filter ${tab === "citizen" ? "active" : ""}`} onClick={() => setTab("citizen")}>Citizen</button>
            {isVol && <button className={`filter ${tab === "volunteer" ? "active" : ""}`} onClick={() => setTab("volunteer")}>Volunteer</button>}
            {isAdmin && <button className={`filter ${tab === "admin" ? "active" : ""}`} onClick={() => setTab("admin")}>Admin</button>}
            <Link to="/" hash="ecomap" className="filter">EcoMap</Link>
          </div>
          {flash && <p className={flash.ok ? "sl-ok" : "sl-error"} role="status">{flash.text}</p>}

          {tab === "citizen" && (
            <div className="sl-grid">
              <section className="sl-card">
                <span className="mini-label">MY REPORTS</span><h3>{d.myReports.length} reported</h3>
                <Link to="/" search={{}} hash="report" className="btn btn-primary btn-small">＋ Report a spot</Link>
                {d.myReports.length === 0 && <p className="sl-muted">You haven't reported a spot yet.</p>}
                {d.myReports.map((r) => <div className="sl-row" key={r.id}><div><strong>{r.title}</strong><br /><small>{r.category} · {when(r.created_at)}</small></div><Pill status={r.status} /></div>)}
              </section>
              <section className="sl-card">
                <span className="mini-label">NOTIFICATIONS</span><h3>{unread} unread</h3>
                {unread > 0 && <button className="btn btn-light btn-small" onClick={run(() => fns.read(), "Marked as read.")}>Mark all read</button>}
                {d.notes.length === 0 && <p className="sl-muted">No notifications yet.</p>}
                {d.notes.map((n) => <div className="sl-row" key={n.id}><div><strong>{n.read_at ? "" : "● "}{n.title}</strong><br /><small>{n.body} · {when(n.created_at)}</small></div></div>)}
              </section>
              <section className="sl-card">
                <span className="mini-label">CIVIC CREDITS</span><div className="sl-stat">{d.profile?.total_credits ?? 0}</div>
                <div style={{ margin: "10px 0" }}>{d.badges.map((b) => <span className="sl-badge" key={b.code} title={b.description ?? ""}>🏅 {b.title}</span>)}</div>
                {d.credits.length === 0 && <p className="sl-muted">Credits appear after verified cleanups.</p>}
                {d.credits.map((c) => <div className="sl-row" key={c.id}><small>{c.reason}</small><strong>+{c.amount}</strong></div>)}
              </section>
              <ProfileCard d={d} onSave={(v) => run(() => fns.profile({ data: v }), "Profile saved.")()} />
              {!isVol && (
                <section className="sl-card">
                  <span className="mini-label">BE PART OF THE CHANGE</span><h3>Become a volunteer</h3>
                  {d.profile?.volunteer_requested_at ? <p className="sl-muted">Request sent {when(d.profile.volunteer_requested_at)}. An admin will review it.</p>
                    : <button className="btn btn-primary" onClick={run(() => fns.req(), "Request sent to admins.")}>Request volunteer access</button>}
                </section>
              )}
            </div>
          )}

          {tab === "volunteer" && isVol && (
            <div className="sl-grid">
              <section className="sl-card">
                <span className="mini-label">NEARBY SPOTS · 3 KM</span><h3>{d.nearby.length} open spots</h3>
                <button className="btn btn-light btn-small" onClick={async () => { try { const f = await getFix(); setPos({ lat: f.lat, lng: f.lng }); } catch (e) { setFlash({ ok: false, text: errText(e) }); } }}>◎ Use my current location</button>
                {!pos && d.profile?.home_lat == null && <p className="sl-muted">Use your location, or save a home area in your profile to get alerts.</p>}
                {d.nearby.map((r) => <div className="sl-row" key={r.id}><div><strong>{r.title}</strong><br /><small>{r.category} · {(r.distance / 1000).toFixed(1)} km away</small></div><button className="task-action" onClick={run(() => fns.accept({ data: { reportId: r.id } }), "Task accepted. Thank you!")}>Accept task →</button></div>)}
              </section>
              <section className="sl-card">
                <span className="mini-label">MY TASKS</span><h3>{d.tasks.filter((t) => t.taskStatus !== "completed" && t.taskStatus !== "cancelled").length} active</h3>
                {d.tasks.length === 0 && <p className="sl-muted">Accept a nearby spot to start.</p>}
                {d.tasks.map((t) => <TaskRow key={t.taskId} t={t} onStart={run(() => fns.start({ data: { taskId: t.taskId } }), "Cleanup started. Stay safe!")} onCancel={run(() => fns.cancel({ data: { taskId: t.taskId } }), "Task released.")} onDone={(text) => { setFlash({ ok: true, text }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} onErr={(text) => setFlash({ ok: false, text })} />)}
              </section>
            </div>
          )}

          {tab === "admin" && d.admin && (
            <div className="sl-grid">
              <section className="sl-card" style={{ gridColumn: "1 / -1" }}>
                <span className="mini-label">VERIFICATION QUEUE</span><h3>{d.admin.pending.length} waiting</h3>
                {d.admin.pending.length === 0 && <p className="sl-muted">Nothing to review.</p>}
                {d.admin.pending.map((v) => (
                  <div className="sl-row" key={v.id} style={{ alignItems: "start" }}>
                    <div style={{ flex: "1 1 280px" }}><strong>{v.title}</strong><br /><small>by {v.volunteer} · {v.distance ?? "?"} m from spot · {v.wasteKg ?? 0} kg · {when(v.created_at)}</small>{v.notes && <p className="sl-muted">{v.notes}</p>}
                      <div className="sl-photos"><img src={v.before ?? ""} alt="Before cleanup" /><img src={v.after ?? ""} alt="After cleanup" /></div></div>
                    <div style={{ display: "flex", gap: 8 }}><button className="btn btn-primary btn-small" onClick={run(() => fns.review({ data: { id: v.id, approve: true } }), "Cleanup verified and credits awarded.")}>Approve</button><button className="btn btn-outline btn-small" onClick={run(() => fns.review({ data: { id: v.id, approve: false } }), "Cleanup rejected.")}>Reject</button></div>
                  </div>
                ))}
              </section>
              <section className="sl-card">
                <span className="mini-label">VOLUNTEER REQUESTS</span><h3>{d.admin.requests.length} pending</h3>
                {d.admin.requests.map((r) => <div className="sl-row" key={r.id}><div><strong>{r.name}</strong><br /><small>{r.city ?? ""} · {when(r.at)}</small></div><button className="btn btn-primary btn-small" onClick={run(() => fns.vol({ data: { userId: r.id, grant: true } }), "Volunteer approved.")}>Approve</button></div>)}
                <span className="mini-label" style={{ marginTop: 18 }}>VOLUNTEERS</span>
                {d.admin.volunteers.map((v) => <div className="sl-row" key={v.id}><div><strong>{v.name}</strong><br /><small>{v.credits} credits</small></div><button className="btn btn-light btn-small" onClick={run(() => fns.vol({ data: { userId: v.id, grant: false } }), "Volunteer role removed.")}>Remove</button></div>)}
              </section>
              <section className="sl-card">
                <span className="mini-label">ALL REPORTS</span><h3>Latest {d.admin.reports.length}</h3>
                {d.admin.reports.map((r) => <div className="sl-row" key={r.id}><div><strong>{r.title}</strong><br /><small>{r.reporter} · {when(r.created_at)}</small></div><div style={{ display: "flex", gap: 6, alignItems: "center" }}><Pill status={r.status} />{statusColor(r.status) === "red" && <button className="btn btn-light btn-small" onClick={run(() => fns.reject({ data: { reportId: r.id } }), "Report closed.")}>Close</button>}</div></div>)}
              </section>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

type Dash = Awaited<ReturnType<typeof getDashboard>>;
function ProfileCard({ d, onSave }: { d: Dash; onSave: (v: { display_name: string; city: string; home?: { lat: number; lng: number } | null }) => void }) {
  const [name, setName] = useState(d.profile?.display_name ?? "");
  const [city, setCity] = useState(d.profile?.city ?? "");
  const [home, setHome] = useState<{ lat: number; lng: number } | null>(null);
  return (
    <form className="sl-card sl-form" onSubmit={(e) => { e.preventDefault(); onSave({ display_name: name, city, ...(home ? { home } : {}) }); }}>
      <span className="mini-label">MY PROFILE</span>
      <label htmlFor="pname">Display name</label><input id="pname" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="pcity">City</label><input id="pcity" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} />
      <label>Home area (for nearby alerts)</label>
      <p className="sl-muted">{home ? "New location ready to save." : d.profile?.home_lat != null ? "Home area saved." : "Not set."}</p>
      <button type="button" className="btn btn-light btn-small" onClick={async () => { try { const f = await getFix(); setHome({ lat: f.lat, lng: f.lng }); } catch { /* permission denied */ } }}>◎ Use current location as home</button>
      <button className="btn btn-primary full-width" style={{ marginTop: 14 }}>Save profile</button>
    </form>
  );
}

function TaskRow({ t, onStart, onCancel, onDone, onErr }: { t: Dash["tasks"][number]; onStart: () => void; onCancel: () => void; onDone: (m: string) => void; onErr: (m: string) => void }) {
  const send = useServerFn(submitCleanup);
  const [open, setOpen] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [kg, setKg] = useState("");
  const [notes, setNotes] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      if (!shot) throw new Error("Take the after photo first.");
      const f = await getFix();
      return send({ data: { taskId: t.taskId, lat: f.lat, lng: f.lng, accuracy: f.accuracy, capturedAt: shot.capturedAt, photo: shot.photo, wasteKg: Number(kg) || 0, ...(notes ? { notes } : {}) } });
    },
    onSuccess: (r) => { setOpen(false); onDone(r.verified ? "Cleanup verified automatically — credits awarded!" : "After photo sent. An admin will verify it."); },
    onError: (e) => onErr(errText(e)),
  });
  const label = t.taskStatus === "completed" ? "Cleared" : t.taskStatus === "cancelled" ? "Released" : t.verification === "pending" ? "Verification pending" : t.taskStatus === "in_progress" ? "In progress" : "Accepted";
  return (
    <div className="sl-row" style={{ alignItems: "start" }}>
      <div style={{ flex: "1 1 260px" }}>
        <strong>{t.title}</strong><br /><small>{label}{t.verification === "rejected" ? " · last photo rejected" : ""} · <a href={`https://www.google.com/maps?q=${t.lat},${t.lng}`} target="_blank" rel="noreferrer">Directions</a></small>
        {t.before && <div className="sl-photos" style={{ gridTemplateColumns: "1fr", marginTop: 8 }}><img src={t.before} alt="Before photo" /></div>}
        {open && (
          <div className="sl-form" style={{ marginTop: 10 }}>
            <label>After photo — live camera</label><LiveCamera onShot={setShot} />
            <label htmlFor={`kg-${t.taskId}`}>Waste collected (kg)</label><input id={`kg-${t.taskId}`} type="number" min="0" step="0.1" value={kg} onChange={(e) => setKg(e.target.value)} />
            <label htmlFor={`n-${t.taskId}`}>Notes</label><textarea id={`n-${t.taskId}`} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <button className="btn btn-primary full-width" style={{ marginTop: 12 }} disabled={m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Checking location…" : "Submit cleanup proof"}</button>
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {t.taskStatus === "open" && <button className="task-action" onClick={onStart}>Start cleanup →</button>}
        {t.taskStatus === "in_progress" && t.verification !== "pending" && <button className="task-action" onClick={() => setOpen(!open)}>{open ? "Close" : "Submit after photo →"}</button>}
        {(t.taskStatus === "open" || (t.taskStatus === "in_progress" && t.verification !== "pending")) && <button className="btn btn-light btn-small" onClick={onCancel}>Release</button>}
      </div>
    </div>
  );
}
