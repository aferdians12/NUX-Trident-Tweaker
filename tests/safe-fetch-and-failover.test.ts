import { describe, it, expect, afterEach } from "vitest";
import { createBlankPreset } from "@core/index";
import {
  CloudProxyLlmProvider,
  LocalLlmProvider,
  LlmProviderError,
  maskApiKey,
  planToneWithLlm,
  redactSecrets,
  safeFetch,
} from "@matching/index";

describe("safeFetch, Cloud/Local LLM Error Classification, Failover & Secret Masking", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("never triggers Illegal invocation when globalThis.fetch enforces strict Window receiver", async () => {
    // Simulate browser Window.fetch that throws Illegal invocation if `this !== globalThis`
    globalThis.fetch = function strictWindowFetch(
      this: unknown,
      _input: RequestInfo | URL,
      _init?: RequestInit
    ): Promise<Response> {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            content: JSON.stringify({
              summary: "Reduced high-end fizz slightly via Gemini",
              confidence: "HIGH",
              toolCalls: [
                {
                  tool: "setParameter",
                  args: { blockId: "AMP", paramKey: "knob6", value: 38 },
                  reason: "Lower presence to reduce fizz",
                },
              ],
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    } as typeof fetch;

    // Direct safeFetch call works
    const rawRes = await safeFetch("http://127.0.0.1:8787/health");
    expect(rawRes.ok).toBe(true);

    // CloudProxyLlmProvider without custom fetchImpl uses safeFetch -> no Illegal invocation!
    const provider = new CloudProxyLlmProvider({ vendor: "gemini", model: "gemini-2.5-flash" });
    const preset = createBlankPreset(0);
    const result = await planToneWithLlm("kurangi fizz sedikit", preset, { provider });

    expect(result.valid).toBe(true);
    expect(result.fallbackNotice).toBeUndefined();
    expect(result.providerUsed).toBe("cloud (gemini)");
    expect(result.diffs.length).toBeGreaterThanOrEqual(1);

    // LocalLlmProvider checkHealth also invokes safeFetch without Illegal invocation
    const localProvider = new LocalLlmProvider({ model: "qwen2.5:3b" });
    const health = await localProvider.checkHealth();
    expect(typeof health.available).toBe("boolean");
  });

  it("distinguishes invalid API key (401/403), rate limit (429), timeout/network, and invalid model output with clean failover", async () => {
    const preset = createBlankPreset(0);

    // (a) No API key
    const noKeyProvider = new CloudProxyLlmProvider({
      vendor: "gemini",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ code: "no_api_key", error: "No API key configured for gemini" }), {
          status: 401,
        })) as typeof fetch,
    });
    const noKeyRes = await planToneWithLlm("kurangi fizz sedikit", preset, { provider: noKeyProvider });
    expect(noKeyRes.fallbackNotice).toMatch(/no API key/i);
    expect(noKeyRes.providerUsed).toContain("offline RAG/keyword");
    expect(noKeyRes.diffs.length).toBeGreaterThan(0);

    // (b) Invalid API key (401 / 403)
    const badKeyProvider = new CloudProxyLlmProvider({
      vendor: "gemini",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ code: "invalid_api_key", error: "Invalid GEMINI API key (****9999)" }),
          { status: 403 }
        )) as typeof fetch,
    });
    const badKeyRes = await planToneWithLlm("kurangi fizz sedikit", preset, { provider: badKeyProvider });
    expect(badKeyRes.fallbackNotice).toMatch(/invalid API key/i);
    expect(badKeyRes.fallbackNotice).toMatch(/Offline RAG\/keyword engine took over/i);
    expect(badKeyRes.providerUsed).toContain("invalid API key");

    // (c) Rate limit (429)
    const rateLimitProvider = new CloudProxyLlmProvider({
      vendor: "gemini",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ code: "rate_limit", error: "Rate limit exceeded" }), {
          status: 429,
        })) as typeof fetch,
    });
    const rateRes = await planToneWithLlm("kurangi fizz sedikit", preset, { provider: rateLimitProvider });
    expect(rateRes.fallbackNotice).toMatch(/rate limit \(429\)/i);
    expect(rateRes.providerUsed).toContain("rate limit (429)");

    // (d) Network / timeout error
    const timeoutProvider = new CloudProxyLlmProvider({
      vendor: "gemini",
      fetchImpl: (async () => {
        throw new TypeError("Failed to fetch (timeout)");
      }) as typeof fetch,
    });
    const netRes = await planToneWithLlm("kurangi fizz sedikit", preset, { provider: timeoutProvider });
    expect(netRes.fallbackNotice).toMatch(/network\/CORS error/i);
    expect(netRes.providerUsed).toContain("network/CORS error");

    // (e) Invalid model output (non-JSON after retry)
    const badJsonProvider = new CloudProxyLlmProvider({
      vendor: "gemini",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ content: "not valid json {" }), { status: 200 })) as typeof fetch,
    });
    const jsonRes = await planToneWithLlm("kurangi fizz sedikit", preset, { provider: badJsonProvider });
    expect(jsonRes.fallbackNotice).toMatch(/invalid model output/i);
    expect(jsonRes.providerUsed).toContain("invalid model output");
  });

  it("masks API keys to last 4 chars and never leaks raw keys in errors or notices", async () => {
    const fakeGeminiKey = "AIzaSyFakeSecretTestKey9876543210ABCD";
    const fakeOpenAiKey = "sk-proj-FakeOpenAiSecretKey1234567890WXYZ";

    expect(maskApiKey(fakeGeminiKey)).toBe("****ABCD");
    expect(maskApiKey(fakeOpenAiKey)).toBe("****WXYZ");
    expect(maskApiKey("abc")).toBe("****");

    const redactedUrl = redactSecrets(
      `Upstream failed for https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=${fakeGeminiKey} with ${fakeOpenAiKey}`
    );
    expect(redactedUrl).not.toContain(fakeGeminiKey);
    expect(redactedUrl).not.toContain(fakeOpenAiKey);
    expect(redactedUrl).toContain("****ABCD");
    expect(redactedUrl).toContain("****WXYZ");

    const err = new LlmProviderError(
      "invalid_api_key",
      `Bad key ${fakeGeminiKey} on ?key=${fakeGeminiKey}`,
      "gemini",
      401
    );
    expect(err.message).not.toContain(fakeGeminiKey);
    expect(err.message).toContain("****ABCD");
  });
});
