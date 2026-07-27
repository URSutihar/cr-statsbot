// OpenAI-compatible providers. BYO key routes here; host default uses Groq.
// (Both endpoints speak the same /chat/completions + tools format, so the
// tool-calling loop works unchanged regardless of which one is used.)
export const PROVIDERS = {
  groq: {
    label: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    // gpt-oss-120b first: strongest tool-calling + instruction-following of the Groq lineup.
    models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "qwen/qwen3.6-27b", "llama-3.1-8b-instant"],
    keyHint: "gsk_… — free key at console.groq.com",
  },
  openai: {
    label: "OpenAI",
    url: "https://api.openai.com/v1/chat/completions",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o4-mini"],
    keyHint: "sk-… — from platform.openai.com",
  },
} as const;

export type ProviderId = keyof typeof PROVIDERS;

export const HOST_PROVIDER: ProviderId = "groq";
export const HOST_MODEL = "openai/gpt-oss-120b";

export function isProvider(x: unknown): x is ProviderId {
  return typeof x === "string" && x in PROVIDERS;
}
