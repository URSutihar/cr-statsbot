/** @type {import('next').NextConfig} */

// Hosts the browser is allowed to talk to / load images from.
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
const POSTHOG_ASSETS = POSTHOG_HOST.replace("us.i.", "us-assets.i."); // remote-config assets

// script-src needs 'unsafe-inline' for Next's inline runtime + the theme snippet; going
// nonce-based would require middleware. Still blocks all external script origins, which is
// the main XSS→localStorage-key-theft path this defends.
// 'unsafe-eval' is dev-only: next dev's webpack runtime uses eval for source maps.
const isDev = process.env.NODE_ENV === "development";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: https://lh3.googleusercontent.com https://*.googleusercontent.com`,
  "font-src 'self' data:",
  // ws: is dev-only for the webpack HMR socket ('self' doesn't cover the ws scheme).
  `connect-src 'self' ${POSTHOG_HOST} ${POSTHOG_ASSETS}${isDev ? " ws:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig = {
  // Security headers applied to every response.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
export default nextConfig;
