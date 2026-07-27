"use client";
// Root error boundary — a crashed component tree shows a recoverable screen
// instead of a white page.
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
      <h1 className="lilita" style={{ fontSize: 26 }}>Something broke</h1>
      <p style={{ color: "var(--muted)", fontWeight: 600, maxWidth: 420 }}>
        An unexpected error occurred{error.digest ? ` (ref ${error.digest})` : ""}. Your saved chats are safe.
      </p>
      <button className="btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
