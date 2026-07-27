"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PROVIDERS, type ProviderId } from "@/lib/providers";
import { LINKS } from "@/lib/links";

// Assistant replies are Markdown. Same strategy the major chat apps use: react-markdown +
// remark-gfm (GitHub-Flavored Markdown) so tables, task lists, strikethrough and autolinks
// render. react-markdown does NOT render raw HTML by default (no rehype-raw), so this stays
// XSS-safe; links are forced to open safely in a new tab.
function BotMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}

const APP_NAME = "CR Statsbot";
const APP_ICON = "/assets/img/logo.png";

type Msg = { role: "user" | "assistant"; content: string };
type Settings = { enabled: boolean; provider: ProviderId; model: string; apiKey: string };
const DEFAULT_SETTINGS: Settings = { enabled: false, provider: "groq", model: PROVIDERS.groq.models[0], apiKey: "" };

type Account = {
  tag: string; name: string; kingLevel: number; trophies: number; bestTrophies: number;
  wins: number; losses: number; arena: string | null; clan: string | null;
  favoriteCard: string | null; deck: { name: string; level: number; maxLevel: number }[];
};
type ChatMeta = { id: string; title: string; updatedAt: number };

async function fetchProfile(tag: string): Promise<Account> {
  const res = await fetch("/api/player", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tag }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Lookup failed.");
  return data.profile as Account;
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

export default function Page({ searchParams }: { searchParams?: { guest?: string; onboard?: string } }) {
  const { data: session, status } = useSession();
  const authed = status === "authenticated";

  const [ready, setReady] = useState(false);
  const [guest, setGuest] = useState(false);
  const [forceOnboard, setForceOnboard] = useState(false);
  // Capture landing-page intent from the framework-provided searchParams prop (correct for
  // both SSR and client-side Link nav — unlike window.location, which can lag). Once, stable.
  const [intent] = useState(() => ({ guest: searchParams?.guest === "1", onboard: searchParams?.onboard === "1" }));
  const [account, setAccount] = useState<Account | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tagModal, setTagModal] = useState(false);

  useEffect(() => {
    const t = (document.documentElement.getAttribute("data-theme") as "light" | "dark") || "light";
    setTheme(t);
    try {
      const s = localStorage.getItem("crown_settings");
      if (s) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(s) });
      const a = localStorage.getItem("crown_account");
      if (a) setAccount(JSON.parse(a));
      // ?guest=1 enters guest; ?onboard=1 forces the choice screen (from stable `intent`).
      let g = localStorage.getItem("crown_guest") === "1";
      if (intent.guest) { g = true; localStorage.setItem("crown_guest", "1"); }
      setGuest(g);
      setForceOnboard(intent.onboard);
    } catch {}
    if (intent.guest || intent.onboard) window.history.replaceState({}, "", "/app"); // clean the URL
    setReady(true);
  }, [intent]);

  // "Try as guest" while signed in → leave the account and become a guest (chats stay saved in Redis).
  useEffect(() => {
    if (intent.guest && authed) signOut({ redirect: false });
  }, [intent.guest, authed]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("crown_theme", next); } catch {}
  }
  function saveSettings(s: Settings) {
    setSettings(s);
    try { localStorage.setItem("crown_settings", JSON.stringify(s)); } catch {}
    setSettingsOpen(false);
  }
  const saveAccount = useCallback((a: Account | null) => {
    setAccount(a);
    try { a ? localStorage.setItem("crown_account", JSON.stringify(a)) : localStorage.removeItem("crown_account"); } catch {}
  }, []);
  function continueAsGuest() {
    setGuest(true);
    setForceOnboard(false);
    try { localStorage.setItem("crown_guest", "1"); } catch {}
  }

  if (!ready || status === "loading") return null;

  // Guest and signed-in are mutually exclusive. A signed-in user is in — UNLESS they explicitly
  // chose "try as guest" (intent.guest), which signs them out (below) and enters guest.
  const entered = (authed && !intent.guest) || (guest && !forceOnboard);
  const themeBtn = (
    <button className="iconbtn" onClick={toggleTheme} aria-label="Toggle theme">
      {theme === "dark" ? (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" /></svg>
      ) : (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></svg>
      )}
    </button>
  );

  if (!entered) {
    return <Onboarding onGuest={continueAsGuest} onAccount={saveAccount} themeBtn={themeBtn} />;
  }

  return (
    <ChatApp
      authed={authed}
      user={session?.user as { name?: string; image?: string } | undefined}
      account={account}
      settings={settings}
      onLinkTag={() => setTagModal(true)}
      onUnlinkTag={() => saveAccount(null)}
      themeBtn={themeBtn}
      settingsOpen={settingsOpen}
      openSettings={() => setSettingsOpen(true)}
      closeSettings={() => setSettingsOpen(false)}
      onSaveSettings={saveSettings}
      tagModal={tagModal}
      openTag={() => setTagModal(true)}
      closeTag={() => setTagModal(false)}
      onAccount={(a) => { saveAccount(a); setTagModal(false); }}
    />
  );
}

/* ---------------- Onboarding ---------------- */
function Onboarding({ onGuest, onAccount, themeBtn }: { onGuest: () => void; onAccount: (a: Account) => void; themeBtn: React.ReactNode }) {
  const [tag, setTag] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function guestContinue() {
    if (loading) return;
    setError("");
    if (tag.trim()) {
      setLoading(true);
      try { onAccount(await fetchProfile(tag)); } catch (e) { setError(e instanceof Error ? e.message : "Lookup failed."); setLoading(false); return; }
    }
    onGuest();
  }

  return (
    <div className="onboarding">
      <div style={{ position: "absolute", top: 16, right: 16, zIndex: 2 }}>{themeBtn}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ob-char left" src="/assets/img/char-bandit.png" alt="" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ob-char right" src="/assets/img/char-queen.png" alt="" />
      <div className="ob-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ob-icon" src={APP_ICON} alt="" />
        <h1 className="lilita">{APP_NAME}</h1>
        <p className="ob-sub">Your Clash Royale companion. Sign in to save your chats, or jump in as a guest.</p>

        <button className="btn-google" onClick={() => signIn("google")}>
          <GoogleG /> Sign in with Google
        </button>
        <div className="ob-note">Saves your chat history across devices.</div>

        <div className="ob-or"><span>or continue as guest</span></div>

        <label className="ob-label">Player tag <span style={{ fontWeight: 600, color: "var(--muted-2)" }}>(optional — for tailored answers)</span></label>
        <input className="tag-input" value={tag} placeholder="#2PP0LLGR"
          onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") guestContinue(); }} />
        {error && <div className="err" style={{ marginTop: 12 }}>{error}</div>}
        <button className="btn-ghost" style={{ width: "100%", marginTop: 14 }} disabled={loading} onClick={guestContinue}>
          {loading ? "Looking up…" : "Continue as guest"}
        </button>

        <div className="ob-foot">
          Reads public profile data via the official Clash Royale API. Unofficial — not endorsed by Supercell; see the{" "}
          <a href="https://supercell.com/en/fan-content-policy/" target="_blank" rel="noopener noreferrer">Fan Content Policy</a>.
        </div>
      </div>
    </div>
  );
}

/* ---------------- Chat app ---------------- */
function ChatApp(props: {
  authed: boolean;
  user?: { name?: string; image?: string };
  account: Account | null;
  settings: Settings;
  onLinkTag: () => void;
  onUnlinkTag: () => void;
  themeBtn: React.ReactNode;
  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  onSaveSettings: (s: Settings) => void;
  tagModal: boolean;
  openTag: () => void;
  closeTag: () => void;
  onAccount: (a: Account) => void;
}) {
  const { authed, user, account, settings, onLinkTag, onUnlinkTag, themeBtn, settingsOpen, openSettings, closeSettings, onSaveSettings, tagModal, closeTag, onAccount } = props;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [chatId, setChatId] = useState<string>(() => newId());
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  // Tracks the active chat so an in-flight reply can't overwrite a chat the user has left.
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;

  const active = input.trim().length > 0 && !loading;
  const usingOwnKey = settings.enabled && settings.apiKey.trim().length > 0;

  const loadChatList = useCallback(async () => {
    if (!authed) return;
    try {
      const res = await fetch("/api/chats");
      if (res.ok) setChats((await res.json()).chats ?? []);
    } catch {}
  }, [authed]);

  useEffect(() => { loadChatList(); }, [loadChatList]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, loading]);
  useEffect(() => {
    const ta = taRef.current; if (!ta) return;
    if (!input) { ta.style.height = "52px"; return; }
    ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 180) + "px";
  }, [input]);

  async function persist(id: string, msgs: Msg[]) {
    if (!authed || msgs.length === 0) return;
    try {
      await fetch("/api/chats", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat: { id, title: msgs[0].content, messages: msgs } }),
      });
      loadChatList();
    } catch {}
  }

  async function openChat(id: string) {
    setNavOpen(false);
    try {
      const res = await fetch(`/api/chats/${id}`);
      if (!res.ok) return;
      const { chat } = await res.json();
      setChatId(chat.id); setMessages(chat.messages); setError("");
    } catch {}
  }
  async function removeChat(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!window.confirm("Delete this chat? This can't be undone.")) return;
    setChats((c) => c.filter((x) => x.id !== id));
    try { await fetch(`/api/chats/${id}`, { method: "DELETE" }); } catch {}
    if (id === chatId) newChat();
  }
  async function removeAllChats() {
    if (!window.confirm("Delete ALL saved chats from the server? This can't be undone.")) return;
    setChats([]);
    try { await fetch("/api/chats", { method: "DELETE" }); } catch {}
    newChat();
  }
  function newChat() { setChatId(newId()); setMessages([]); setError(""); setNavOpen(false); }

  async function send(text: string) {
    const q = text.trim();
    if (!q || loading) return;
    setError("");
    const idAtSend = chatId;
    const next: Msg[] = [...messages, { role: "user", content: q }];
    setMessages(next); setInput(""); setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.slice(-11),
          ...(account && { account: { tag: account.tag, name: account.name, trophies: account.trophies, arena: account.arena, clan: account.clan, deck: account.deck } }),
          ...(usingOwnKey && { settings: { apiKey: settings.apiKey, provider: settings.provider, model: settings.model } }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed.");
      const done = [...next, { role: "assistant" as const, content: data.reply }];
      persist(idAtSend, done); // save under the chat the question belonged to
      // Only update the view if the user is still on that chat (didn't hit "New chat" / switch).
      if (chatIdRef.current === idAtSend) setMessages(done);
    } catch (e) {
      if (chatIdRef.current === idAtSend) setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  const starters = account
    ? ["Which cards can a P.E.K.K.A one-shot that a Mini P.E.K.K.A can't?", "Which cards in my deck should I upgrade first?", "How many flying cards are there?", "Who did I lose to in my last battle?"]
    : ["Which cards can a P.E.K.K.A one-shot that a Mini P.E.K.K.A can't?", "How many flying cards are there?", "Musketeer DPS at level 14?", "Does Mega Knight out-DPS Prince?"];
  const winRate = account && account.wins + account.losses > 0 ? Math.round((account.wins / (account.wins + account.losses)) * 100) : null;
  const greeting = account?.name || user?.name?.split(" ")[0] || "there";

  return (
    <div className="app">
      <div className={`scrim ${navOpen ? "show" : ""}`} onClick={() => setNavOpen(false)} />

      <aside className={`sidebar ${navOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={APP_ICON} alt="" width={20} height={20} /></div>
          <div style={{ lineHeight: 1 }}>
            <div className="lilita" style={{ fontSize: 16 }}>{APP_NAME}</div>
            <div className="brand-tag">UNOFFICIAL · FAN MADE</div>
          </div>
        </div>

        <button className="newbtn" onClick={newChat}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          New chat
        </button>

        {/* saved chats (signed-in only) */}
        {authed && chats.length > 0 && (
          <>
            <div className="sec-label">RECENT</div>
            <div className="reclist">
              {chats.map((c) => (
                <div key={c.id} className={`recitem ${c.id === chatId ? "active" : ""}`}>
                  <button className="recopen" onClick={() => openChat(c.id)}>
                    <span className="dot" /><span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</span>
                  </button>
                  <button className="recdel" onClick={(e) => removeChat(c.id, e)} aria-label={`Delete chat: ${c.title}`}>×</button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* CR profile card (optional tag) */}
        {account ? (
          <div className="acct-card" style={{ marginTop: "auto" }}>
            <div className="acct-top">
              <div className="acct-badge lilita">{account.kingLevel}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="acct-name">{account.name}</div>
                <div className="acct-tag">{account.tag}</div>
              </div>
              <button className="unlink" onClick={onUnlinkTag} aria-label="Unlink tag">×</button>
            </div>
            <div className="acct-stats">
              <div><span>🏆 {account.trophies.toLocaleString()}</span><small>Best {account.bestTrophies.toLocaleString()}</small></div>
              <div><span>{account.arena ?? "—"}</span><small>{account.clan ? `Clan ${account.clan}` : "No clan"}</small></div>
              {winRate != null && <div><span>{winRate}% win</span><small>{account.wins.toLocaleString()} wins</small></div>}
            </div>
          </div>
        ) : (
          <button className="byo-pill" style={{ marginTop: "auto" }} onClick={onLinkTag}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l7 4v6c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z" /></svg>
            <div><div className="t">Link your player tag</div><div className="s">Tailor answers to your deck</div></div>
          </button>
        )}

        {/* identity */}
        {authed ? (
          <div className="idrow">
            {user?.image
              ? // eslint-disable-next-line @next/next/no-img-element
                <img className="idav" src={user.image} alt="" referrerPolicy="no-referrer" />
              : <div className="idav idav-fallback">{(user?.name || "U")[0]}</div>}
            <div style={{ minWidth: 0, flex: 1, lineHeight: 1.2 }}>
              <div className="acct-name">{user?.name || "Signed in"}</div>
              <div className="acct-tag">Chats saved</div>
            </div>
            <button className="signout" style={{ margin: 0, padding: "7px 9px" }} onClick={() => signOut()} aria-label="Sign out">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 17l5-5-5-5M21 12H9M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" /></svg>
            </button>
          </div>
        ) : (
          <button className="signin-cta" onClick={() => signIn("google")}>
            <GoogleG /> Sign in to save chats
          </button>
        )}

        <div className="os-links">
          <a href={LINKS.github} target="_blank" rel="noopener noreferrer" title="GitHub">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2A10 10 0 002 12c0 4.42 2.87 8.17 6.84 9.5.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 015 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0022 12 10 10 0 0012 2z" /></svg>
          </a>
          <a href={LINKS.coffee} target="_blank" rel="noopener noreferrer" title="Buy me a coffee">☕</a>
          <a href={LINKS.website} target="_blank" rel="noopener noreferrer" title="Website">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 010 18M12 3a15 15 0 000 18" /></svg>
          </a>
          <a href={LINKS.linkedin} target="_blank" rel="noopener noreferrer" title="LinkedIn">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M6.94 5a2 2 0 11-4 0 2 2 0 014 0zM3.5 8.5h3v12h-3zM10 8.5h2.87v1.64h.04c.4-.76 1.38-1.56 2.84-1.56 3.04 0 3.6 2 3.6 4.6v6.82h-3v-6.05c0-1.44-.03-3.3-2-3.3-2 0-2.31 1.56-2.31 3.18v6.17H10z" /></svg>
          </a>
        </div>
      </aside>

      <main className="main">
        <header className="chdr">
          <button className="hamburger" onClick={() => setNavOpen((v) => !v)} aria-label="Menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="acct-badge lilita" style={{ width: 38, height: 38 }}>{account ? account.kingLevel : "🙂".slice(0, 2)}</div>
          <div style={{ lineHeight: 1.2, minWidth: 0 }}>
            <div className="lilita" style={{ fontSize: 17 }}>{account?.name || user?.name || "Guest"}</div>
            <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>
              {account ? `🏆 ${account.trophies.toLocaleString()} · ${account.arena ?? ""}` : authed ? "Signed in · card data" : "Guest · card data"}
            </div>
          </div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            {themeBtn}
            <button className="iconbtn" onClick={openSettings} aria-label="Settings">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7.7 1.6 1.6 0 01-3.2 0 1.6 1.6 0 00-2.7-.7l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00-.7-2.7 1.6 1.6 0 010-3.2 1.6 1.6 0 00.7-2.7l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 002.7-.7 1.6 1.6 0 013.2 0 1.6 1.6 0 002.7.7l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00.7 2.7 1.6 1.6 0 010 3.2z" /></svg>
            </button>
          </div>
        </header>

        <div className="messages" ref={scrollRef}>
          {messages.length === 0 && !loading && (
            <div className="empty">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="empty-icon" src={APP_ICON} alt="" />
              <h2 className="lilita">Hey {greeting} 👋</h2>
              <div>Ask about card stats, matchups, one-shot math{account ? ", or your own deck" : ""} — grounded in current data.</div>
              <div className="starters">{starters.map((s) => <button key={s} className="starter" onClick={() => send(s)}>{s}</button>)}</div>
              {!authed && <div className="hero-byo">Guest mode — <button onClick={() => signIn("google")}>sign in with Google</button> to save your chats.</div>}
              <div className="support-note">
                ⚡ Runs on a free shared model. <button className="linklike" onClick={openSettings}>Use your own API key</button> for higher limits &amp; better models — or{" "}
                <a href={LINKS.coffee} target="_blank" rel="noopener noreferrer">buy me a coffee ☕</a> to keep the AI &amp; database free for everyone.
              </div>
            </div>
          )}

          {messages.map((m, i) => m.role === "user" ? (
            <div key={i} className="row-user"><div className="bubble-user">{m.content}</div></div>
          ) : (
            <div key={i} className="row-bot">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="bot-av" src={APP_ICON} alt="" /><div className="bubble-bot md"><BotMarkdown text={m.content} /></div></div>
          ))}

          {loading && (
            <div className="row-bot">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="bot-av" src={APP_ICON} alt="" />
              <div className="bubble-bot typing"><span style={{ fontWeight: 700, color: "var(--muted)" }}>Thinking</span><span className="dots"><span /><span /><span /></span></div>
            </div>
          )}
          {error && <div className="row-bot"><div className="err">{error}</div></div>}
        </div>

        <div className="composer">
          <div className="inputwrap">
            <textarea ref={taRef} value={input} maxLength={600} placeholder="Ask about any card, matchup, or your deck…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
            <div className="composer-actions">
              <button className={`sendbtn ${active ? "active" : ""}`} disabled={!active} onClick={() => send(input)}>
                Send
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
            </div>
          </div>
        </div>

        <div className="disclaimer">
          Unofficial — not endorsed by Supercell. See the{" "}
          <a href="https://supercell.com/en/fan-content-policy/" target="_blank" rel="noopener noreferrer">Fan Content Policy</a>.
          {" "}· Player data via the official Clash Royale API · Card stats from the{" "}
          <a href="https://clashroyale.fandom.com" target="_blank" rel="noopener noreferrer">Clash Royale Wiki</a> (CC-BY-SA).
        </div>
      </main>

      {settingsOpen && <SettingsModal initial={settings} onClose={closeSettings} onSave={onSaveSettings} authed={authed} onDeleteAll={() => { removeAllChats(); closeSettings(); }} />}
      {tagModal && <LinkTagModal onClose={closeTag} onAccount={onAccount} />}
    </div>
  );
}

/* ---------------- Link tag modal ---------------- */
function LinkTagModal({ onClose, onAccount }: { onClose: () => void; onAccount: (a: Account) => void }) {
  const [tag, setTag] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (!tag.trim() || loading) return;
    setLoading(true); setError("");
    try { onAccount(await fetchProfile(tag)); } catch (e) { setError(e instanceof Error ? e.message : "Lookup failed."); setLoading(false); }
  }
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="lilita">Link your player tag</h3>
        <div className="sub">Get answers tailored to your deck, levels, and trophies. Your tag is public game data — it doesn&apos;t sign you in.</div>
        <div className="field">
          <label>Player tag</label>
          <input className="tag-input" autoFocus value={tag} placeholder="#2PP0LLGR"
            onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
        </div>
        {error && <div className="err">{error}</div>}
        <div className="modal-actions">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={loading || !tag.trim()} onClick={submit}>{loading ? "Looking up…" : "Link"}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Settings modal ---------------- */
function SettingsModal({ initial, onClose, onSave, authed, onDeleteAll }: { initial: Settings; onClose: () => void; onSave: (s: Settings) => void; authed: boolean; onDeleteAll: () => void }) {
  const [draft, setDraft] = useState<Settings>(initial);
  const models = PROVIDERS[draft.provider].models as readonly string[];
  const modelValid = models.includes(draft.model) ? draft.model : models[0];
  function setProvider(p: ProviderId) { setDraft((d) => ({ ...d, provider: p, model: PROVIDERS[p].models[0] })); }
  function apply() { onSave({ ...draft, model: modelValid, enabled: draft.apiKey.trim().length > 0 }); }
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="lilita">Use your own API key</h3>
        <div className="sub">The free model is fine for quick checks. For sharper answers, plug in your own key — you pay your provider directly, and the host&apos;s limits don&apos;t apply.</div>
        <div className="field"><label>Provider</label>
          <select value={draft.provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
            {Object.entries(PROVIDERS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
          </select>
        </div>
        <div className="field"><label>Model</label>
          <select value={modelValid} onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}>
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div className="field"><label>API key</label>
          <input type="password" autoComplete="off" spellCheck={false} value={draft.apiKey} placeholder={PROVIDERS[draft.provider].keyHint}
            onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))} />
          <div className="hint">{PROVIDERS[draft.provider].keyHint}</div>
        </div>
        <div className="privacy">🔒 Your key is stored only in this browser and sent directly with each request. Never saved on the server.</div>
        {authed && (
          <div className="privacy" style={{ marginTop: 8 }}>
            🗑️ <button className="linklike" onClick={onDeleteAll}>Delete all my saved chats</button> — erases everything stored for your account.
          </div>
        )}
        <div className="modal-actions">
          {initial.enabled && <button className="btn-ghost" onClick={() => onSave({ ...DEFAULT_SETTINGS })}>Remove key</button>}
          <button className="btn-primary" onClick={apply}>{draft.apiKey.trim() ? "Save & use my key" : "Use free model"}</button>
        </div>
      </div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.3h12.1c-.2 1.9-1.6 4.8-4.5 6.7l6.5 5c3.9-3.6 6.9-8.9 6.9-15z" />
      <path fill="#34A853" d="M24 46c5.9 0 10.9-1.9 14.5-5.3l-6.5-5c-1.8 1.2-4.1 2.1-8 2.1-6.1 0-11.3-4.1-13.2-9.7l-6.7 5.2C7.6 40.7 15.2 46 24 46z" />
      <path fill="#FBBC05" d="M10.8 27.9c-.5-1.4-.8-2.9-.8-4.4s.3-3 .7-4.4l-6.7-5.2C2.5 16.9 1.8 20.3 1.8 23.5s.7 6.6 2.2 9.6l6.8-5.2z" />
      <path fill="#EA4335" d="M24 9.9c3.4 0 5.7 1.5 7 2.7l5.7-5.6C33.3 3.7 28.9 1.8 24 1.8 15.2 1.8 7.6 7.1 4.1 13.9l6.7 5.2C12.7 13.9 17.9 9.9 24 9.9z" />
    </svg>
  );
}
