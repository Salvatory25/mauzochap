import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { reportAppError } from "../lib/app-error-reporting";
import { supabase } from "@/integrations/supabase/client";
import { AuthProvider } from "@/lib/use-auth";
import { PwaInstallPrompt } from "@/components/PwaInstallPrompt";
import { FestiveLightsAndSnowOverlay } from "@/components/FestiveSeasonDecor";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportAppError(error instanceof Error ? error : new Error(String(error)), { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error instanceof Error ? error.message : String(error)}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Try again
          </button>
          <a href="/" className="rounded-md border border-input bg-background px-4 py-2 text-sm">
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "google-site-verification", content: "google1573a499851838be" },
      { title: "Mauzo & POS — MauzoChap | Mfumo wa Mauzo na Biashara Tanzania" },
      {
        name: "description",
        content:
          "MauzoChap ni mfumo wa kisasa wa mauzo (POS) na usimamizi wa stoo kwa maduka ya rejareja, maduka ya dawa, na biashara nchini Tanzania. Fuatilia mauzo ya kila siku na faida kwa urahisi.",
      },
      {
        name: "keywords",
        content:
          "mauzo, mauzochap, mauzo chap, mfumo wa mauzo, app ya mauzo, programu ya mauzo, pos tanzania, duka la rejareja, usimamizi wa stoo",
      },
      // Open Graph (Social Sharing)
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://www.mauzochap.co.tz/" },
      { property: "og:site_name", content: "MauzoChap — Mfumo wa Mauzo" },
      { property: "og:title", content: "Mauzo & POS — MauzoChap | Mfumo wa Mauzo Tanzania" },
      {
        property: "og:description",
        content:
          "MauzoChap: Simamia mauzo ya kila siku, stoo ya duka, risiti za WhatsApp na pata ripoti za mauzo kila siku saa 4:00 usiku (22:00).",
      },
      { property: "og:image", content: "https://www.mauzochap.co.tz/og-image.png" },
      // Twitter Cards
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Mauzo & POS — MauzoChap | Mfumo wa Mauzo Tanzania" },
      {
        name: "twitter:description",
        content:
          "MauzoChap: Simamia mauzo ya kila siku, stoo ya duka, risiti za WhatsApp na ripoti za biashara Tanzania.",
      },
      { name: "twitter:image", content: "https://www.mauzochap.co.tz/og-image.png" },
      // PWA / iOS meta tags
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "MauzoChap" },
      { name: "theme-color", content: "#0f172a" },
      { name: "application-name", content: "MauzoChap" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/images/logo.png" },
      // PWA manifest
      { rel: "manifest", href: "/manifest.json" },
      // iOS touch icon
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    // Register PWA service worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => console.log("[SW] Registered:", reg.scope))
        .catch((err) => console.error("[SW] Registration failed:", err));
    }
  }, []);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => sub.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FestiveLightsAndSnowOverlay />
        <Outlet />
        <Toaster position="top-right" richColors />
        <PwaInstallPrompt />
      </AuthProvider>
    </QueryClientProvider>
  );
}
