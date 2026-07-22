import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CR Statsbot — Clash Royale companion",
    short_name: "CR Statsbot",
    description: "Clash Royale card stats, matchups & one-shot math, tuned to your deck.",
    start_url: "/app",
    display: "standalone",
    background_color: "#0e1220",
    theme_color: "#0e1220",
    icons: [
      { src: "/assets/img/logo.png", sizes: "256x256", type: "image/png", purpose: "any" },
      { src: "/assets/img/logo-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
