import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import spotlessCss from "../legacy/spotless.css?url";
import appCss from "../components/spotless/app.css?url";
import leafletCss from "leaflet/dist/leaflet.css?url";
import { spotlessMarkup } from "../legacy/markup";
import { runSpotlessScript } from "../legacy/legacy-script";
import { supabase } from "@/integrations/supabase/client";
import { getOverview, submitReport } from "@/lib/spotless.functions";

const title = "SpotLess — Spot the Mess. Make it SpotLess.";
const description =
  "Report garbage spots, connect with nearby volunteers and watch your community get cleaner.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "theme-color", content: "#123d2b" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap",
      },
      { rel: "stylesheet", href: spotlessCss },
      { rel: "stylesheet", href: leafletCss },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: Index,
});

function Index() {
  const started = useRef(false);
  const navigate = useNavigate();
  const overview = useServerFn(getOverview);
  const submit = useServerFn(submitReport);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    runSpotlessScript({
      overview: () => overview(),
      submit: (data: unknown) => submit({ data }),
      signedIn: async () => !!(await supabase.auth.getSession()).data.session,
      go: (to: string) => navigate({ to }),
      leaflet: async () => (await import("leaflet")).default,
    });
  }, [navigate, overview, submit]);
  return <div dangerouslySetInnerHTML={{ __html: spotlessMarkup }} />;
}
