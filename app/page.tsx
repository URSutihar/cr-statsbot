import Link from "next/link";
import { LINKS } from "@/lib/links";

const STEPS = [
  { n: 1, title: "Link or guest", body: "Enter your player tag, or jump in as a guest to ask about any card." },
  { n: 2, title: "Ask anything", body: "Card stats, matchups, one-shot math, or how to upgrade your deck." },
  { n: 3, title: "Get exact answers", body: "Tool-computed numbers from current game data — not a guess." },
];

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/img/logo.png" alt="" width={26} height={26} />
          <span className="lilita">CR Statsbot</span>
          <span className="lp-tag">UNOFFICIAL · FAN MADE</span>
        </div>
        <Link href="/app" className="lp-btn lp-btn-sm">Open app</Link>
      </header>

      <section className="lp-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="lp-hero-icon" src="/assets/img/logo.png" alt="" />
        <h1 className="lilita">Your Clash Royale<br />brain, on tap</h1>
        <p>Card stats, matchups, and one-shot math — computed from current game data and tuned to your own deck. Not another chatbot that makes numbers up.</p>
        <div className="lp-cta">
          <Link href="/app?onboard=1" className="lp-btn lp-btn-primary">Sign in / link account</Link>
          <Link href="/app?guest=1" className="lp-btn lp-btn-ghost">Try as guest</Link>
        </div>
        <div className="lp-hero-cards">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/img/char-bandit.png" alt="" style={{ transform: "rotate(-12deg)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/img/char-ronin.png" alt="" style={{ transform: "translateY(-14px)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/img/char-queen.png" alt="" style={{ transform: "rotate(12deg)" }} />
        </div>
      </section>

      <section className="lp-section">
        <h2 className="lilita">How it works</h2>
        <div className="lp-steps">
          {STEPS.map((s) => (
            <div key={s.n} className="lp-step">
              <div className="lp-step-n lilita">{s.n}</div>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-band">
        <h2 className="lilita">Ready when you are</h2>
        <p>Free to start. No sign-up, no card.</p>
        <Link href="/app" className="lp-btn lp-btn-primary lp-btn-lg">Open CR Statsbot →</Link>
        <div className="lp-support">
          Open-source &amp; free — the AI + database run on donations.{" "}
          <a href={LINKS.coffee} target="_blank" rel="noopener noreferrer" className="coffee-link">☕ Buy me a coffee</a>{" "}
          to keep it free, or add your own API key in-app.
        </div>
      </section>

      <footer className="lp-foot">
        <div>
          This material is unofficial and is not endorsed by Supercell. For more information see Supercell&apos;s{" "}
          <a href="https://supercell.com/en/fan-content-policy/" target="_blank" rel="noopener noreferrer">Fan Content Policy</a>.
        </div>
        <div className="lp-foot-links">
          <a href={LINKS.github} target="_blank" rel="noopener noreferrer">GitHub</a>
          <a href={LINKS.website} target="_blank" rel="noopener noreferrer">Website</a>
          <a href={LINKS.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>
          <a href={LINKS.coffee} target="_blank" rel="noopener noreferrer">☕ Coffee</a>
          <Link href="/privacy">Privacy</Link>
        </div>
      </footer>
    </div>
  );
}
