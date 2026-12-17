/**
 * Shared browser-safe fetch wrapper & secret-masking utilities.
 *
 * Prevents `TypeError: Failed to execute 'fetch' on 'Window': Illegal invocation`
 * by never invoking `window.fetch` / `globalThis.fetch` with a detached `this` binding.
 */

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Invokes `globalThis.fetch` with the proper global receiver (`globalThis`),
 * avoiding `Illegal invocation` in browsers when passed or stored on a class instance.
 */
export function safeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const fn = globalThis.fetch;
  if (typeof fn !== "function") {
    return Promise.reject(new Error("Global fetch is not available in this environment."));
  }
  return fn.call(globalThis, input, init);
}

/**
 * Returns a bound fetch function: uses a provided custom mock/fetch when supplied
 * (bound safely if it is `globalThis.fetch`), otherwise defaults to `safeFetch`.
 */
export function wrapFetch(customFetch?: typeof fetch): FetchLike {
  if (!customFetch || customFetch === globalThis.fetch) {
    return safeFetch;
  }
  return (input: RequestInfo | URL, init?: RequestInit) => customFetch(input, init);
}

/**
 * Masks an API key so only the last 4 characters are shown (e.g. `****a1b2`).
 */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "(empty)";
  if (trimmed.length <= 4) return "****";
  return `****${trimmed.slice(-4)}`;
}

/**
 * Redacts raw API keys (Gemini `AIza...`, OpenAI/Claude `sk-...`, URL `?key=...`,
 * and any explicitly passed secret strings) from logs and error messages.
 */
export function redactSecrets(text: string, knownSecrets: string[] = []): string {
  let out = String(text ?? "");
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join(maskApiKey(secret));
    }
  }
  // Redact query-string ?key=... or &key=...
  out = out.replace(/([?&]key=)([^&\s"']+)/gi, (_m, prefix, val) => `${prefix}${maskApiKey(val)}`);
  // Redact Gemini keys (AIza...)
  out = out.replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, (m) => maskApiKey(m));
  // Redact OpenAI / Anthropic keys (sk-...)
  out = out.replace(/\bsk-(?:ant-|proj-)?[0-9A-Za-z_-]{10,}\b/g, (m) => maskApiKey(m));
  return out;
}
