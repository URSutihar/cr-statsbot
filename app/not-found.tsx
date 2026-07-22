import Link from "next/link";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <div className="onboarding">
      <div className="ob-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ob-icon" src="/assets/img/logo.png" alt="" />
        <h1 className="lilita">404</h1>
        <p className="ob-sub">This page took the enemy king tower and vanished. Nothing here.</p>
        <Link href="/" className="btn-primary" style={{ display: "block", width: "100%", textAlign: "center", padding: "12px", textDecoration: "none" }}>
          Back to home
        </Link>
      </div>
    </div>
  );
}
