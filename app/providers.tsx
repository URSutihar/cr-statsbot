"use client";
import { SessionProvider } from "next-auth/react";
import posthog from "posthog-js";
import { PostHogProvider } from "posthog-js/react";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";

const PH_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;

// Cookieless analytics: `persistence: "memory"` stores no cookies or localStorage, so no
// consent banner is required. Autocapture still records clicks + pageviews (anonymous, per-session).
if (typeof window !== "undefined" && PH_KEY) {
  posthog.init(PH_KEY, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
    persistence: "memory",
    capture_pageview: false, // captured manually below (App Router)
    autocapture: true,
    disable_session_recording: true,
  });
}

function PageviewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useEffect(() => {
    if (PH_KEY) posthog.capture("$pageview", { $current_url: window.location.href });
  }, [pathname, searchParams]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const inner = PH_KEY ? (
    <PostHogProvider client={posthog}>
      <Suspense fallback={null}>
        <PageviewTracker />
      </Suspense>
      {children}
    </PostHogProvider>
  ) : (
    children
  );
  return <SessionProvider>{inner}</SessionProvider>;
}
