import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Lilita_One, Nunito } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

const lilita = Lilita_One({ weight: "400", subsets: ["latin"], variable: "--font-lilita" });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

// Set NEXT_PUBLIC_SITE_URL in production (e.g. https://your-app.vercel.app).
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const TITLE = "CR Statsbot — Clash Royale companion";
const DESC =
  "Card stats, matchups, and one-shot math for Clash Royale — computed from current game data and tuned to your own deck. Unofficial fan project.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: "%s · CR Statsbot" },
  description: DESC,
  applicationName: "CR Statsbot",
  keywords: ["Clash Royale", "card stats", "deck", "matchup", "one-shot", "DPS", "companion", "chatbot"],
  authors: [{ name: "CR Statsbot" }],
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    url: SITE,
    siteName: "CR Statsbot",
    title: TITLE,
    description: DESC,
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC },
  robots: { index: true, follow: true },
  icons: { apple: "/assets/img/logo.png" }, // favicon auto-served from app/icon.png
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dfe4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1220" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const themeScript = `(function(){try{var t=localStorage.getItem('crown_theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();`;
  return (
    <html lang="en" className={`${lilita.variable} ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
