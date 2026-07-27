import Link from "next/link";

export const metadata = {
  title: "Privacy",
  description: "How CR Statsbot handles your data. Short version: it stays in your browser.",
};

export default function Privacy() {
  return (
    <div className="legal">
      <Link href="/" className="legal-back">← CR Statsbot</Link>
      <h1 className="lilita">Privacy</h1>
      <p className="legal-lead">Short version: guest data stays in your browser; if you sign in, your chats are saved to our database under your Google account. No ad trackers, no cookies.</p>

      <h2>If you use it as a guest</h2>
      <ul>
        <li><strong>Player tag &amp; profile, API key, theme &amp; settings</strong> are stored only in your browser (localStorage). Your tag is sent to our server solely to fetch your public Clash Royale profile; nothing is saved server-side.</li>
      </ul>

      <h2>If you sign in with Google</h2>
      <ul>
        <li><strong>Account:</strong> We receive your name, email, and avatar from Google to identify you. We store no password.</li>
        <li><strong>Chat history:</strong> Your conversations are saved in our database (Upstash Redis), keyed to your Google account, so they sync across devices.</li>
        <li><strong>Your API key</strong> still stays in your browser only — never saved server-side.</li>
      </ul>

      <h2>Third parties your requests reach</h2>
      <ul>
        <li><strong>Clash Royale API</strong> (via a fixed-IP proxy) — to read public profile/clan data.</li>
        <li><strong>The model provider</strong> (Groq by default, or your chosen provider) — receives your questions to generate answers.</li>
        <li><strong>Google</strong> — only if you choose to sign in.</li>
      </ul>

      <h2>Analytics</h2>
      <p>We use PostHog for <strong>cookieless</strong> product analytics — anonymous, per-session usage (pageviews, clicks) with no cookies, no cross-site tracking, and no persistent identifier. That&apos;s why there&apos;s no cookie banner. We don&apos;t sell data or run ad trackers.</p>

      <h2>Deleting your data</h2>
      <p>
        Guest: clear this site&apos;s browser storage. Signed in: open <strong>Settings → “Delete all my saved chats”</strong> in the app
        to erase everything stored for your account instantly, then sign out and clear storage. Questions or manual deletion requests:{" "}
        <a href="mailto:uraj2800@gmail.com">uraj2800@gmail.com</a>.
      </p>

      <h2>Unofficial fan project</h2>
      <p>
        This material is unofficial and is not endorsed by Supercell. For more information see Supercell&apos;s{" "}
        <a href="https://supercell.com/en/fan-content-policy/" target="_blank" rel="noopener noreferrer">Fan Content Policy</a>.
        {" "}Card statistics are sourced from the community-maintained{" "}
        <a href="https://clashroyale.fandom.com" target="_blank" rel="noopener noreferrer">Clash Royale Wiki</a>{" "}
        (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC-BY-SA</a>).
      </p>

      <p className="legal-foot"><Link href="/app">Open app →</Link></p>
    </div>
  );
}
