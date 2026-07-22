import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "CR Statsbot — Clash Royale companion";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Dynamically generated social preview (no static asset to maintain).
export default function OG() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg,#1b2138,#0e1220)",
          color: "#e9edf9",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 120 }}>👑</div>
        <div style={{ fontSize: 84, fontWeight: 800, letterSpacing: 2, marginTop: 8 }}>CR Statsbot</div>
        <div style={{ fontSize: 32, color: "#9aa4c4", marginTop: 12, maxWidth: 820, textAlign: "center" }}>
          Clash Royale card stats, matchups & one-shot math — grounded in current data
        </div>
        <div style={{ fontSize: 22, color: "#6f78a0", marginTop: 26 }}>Unofficial fan project · not endorsed by Supercell</div>
      </div>
    ),
    { ...size }
  );
}
