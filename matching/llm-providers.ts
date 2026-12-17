import { z } from "zod";
import { getModelParameters, Preset, SignalBlockId } from "@core/index";
import { FetchLike, redactSecrets, wrapFetch } from "./safe-fetch";

export type LlmProviderErrorCode =
  | "no_api_key"
  | "invalid_api_key"
  | "rate_limit"
  | "network_cors"
  | "invalid_model_output";

export class LlmProviderError extends Error {
  readonly code: LlmProviderErrorCode;
  readonly vendor: string;
  readonly status?: number;

  constructor(code: LlmProviderErrorCode, message: string, vendor: string, status?: number) {
    super(redactSecrets(message));
    this.name = "LlmProviderError";
    this.code = code;
    this.vendor = vendor;
    this.status = status;
  }
}

export const LlmProviderModeSchema = z.enum(["local", "cloud", "keyword"]);
export type LlmProviderMode = z.infer<typeof LlmProviderModeSchema>;

export const CloudVendorSchema = z.enum(["gemini", "openai", "claude"]);
export type CloudVendor = z.infer<typeof CloudVendorSchema>;

export interface LlmProviderConfig {
  mode: LlmProviderMode;
  /** Local Ollama / llama.cpp endpoint (default http://localhost:11434) */
  localEndpoint: string;
  localModel: string;
  /** Cloud vendor routed strictly through server-side proxy (never direct from renderer) */
  cloudVendor: CloudVendor;
  cloudModel: string;
  proxyBaseUrl: string;
  hasCloudApiKey: boolean;
  experimentalUnverified: boolean;
}

export const DEFAULT_LLM_CONFIG: LlmProviderConfig = {
  mode: "keyword",
  localEndpoint: "http://localhost:11434",
  localModel: "qwen2.5:3b",
  cloudVendor: "gemini",
  cloudModel: "gemini-3.5-flash-lite",
  proxyBaseUrl: "http://127.0.0.1:8787",
  hasCloudApiKey: false,
  experimentalUnverified: false,
};

export interface LlmHealthStatus {
  available: boolean;
  badgeText: string;
  fixHint?: string;
}

export interface LlmJsonCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface LlmProvider {
  readonly mode: LlmProviderMode;
  readonly label: string;
  checkHealth(signal?: AbortSignal): Promise<LlmHealthStatus>;
  completeJson(req: LlmJsonCompletionRequest): Promise<string>;
}

export const RECOMMENDED_LOCAL_MODELS = [
  {
    id: "qwen2.5:3b",
    label: "Qwen 2.5 3B Instruct (Fast)",
    downloadSizeGb: 1.9,
    minRamGb: 4,
    command: "ollama pull qwen2.5:3b",
  },
  {
    id: "llama3.2:3b",
    label: "Llama 3.2 3B Instruct",
    downloadSizeGb: 2.0,
    minRamGb: 4,
    command: "ollama pull llama3.2:3b",
  },
  {
    id: "qwen2.5:7b",
    label: "Qwen 2.5 7B Instruct (Best Accuracy)",
    downloadSizeGb: 4.7,
    minRamGb: 8,
    command: "ollama pull qwen2.5:7b",
  },
] as const;

/**
 * Generate a compact JSON Schema for constrained decoding (Ollama / llama.cpp / Cloud)
 * containing ONLY the relevant blocks and their real parameters from parameters.json.
 */
export function buildConstrainedToolSchema(
  preset: Preset,
  relevantBlocks: SignalBlockId[]
): Record<string, unknown> {
  const blocks = relevantBlocks.length > 0 ? relevantBlocks : (["AMP", "CAB", "EQ"] as SignalBlockId[]);
  const paramKeys = new Set<string>();
  for (const b of blocks) {
    const specs = getModelParameters(b, preset.blocks[b].modelId);
    for (const s of specs) paramKeys.add(s.key);
  }

  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "confidence", "toolCalls"],
    properties: {
      summary: { type: "string" },
      confidence: { type: "string", enum: ["HIGH", "MEDIUM", "LOW"] },
      clarifyingQuestion: { type: "string" },
      clarifyingOptions: { type: "array", items: { type: "string" }, maxItems: 4 },
      toolCalls: {
        type: "array",
        items: {
          type: "object",
          required: ["tool", "args", "reason"],
          properties: {
            tool: { type: "string", enum: ["setParameter", "setModel", "toggleBlock"] },
            reason: { type: "string" },
            args: {
              type: "object",
              properties: {
                blockId: { type: "string", enum: blocks },
                paramKey: { type: "string", enum: Array.from(paramKeys) },
                value: { type: "number" },
                modelId: { type: "integer" },
                enabled: { type: "boolean" },
              },
              required: ["blockId"],
            },
          },
        },
      },
    },
  };
}

/**
 * Local LLM Provider (Ollama / llama.cpp OpenAI-compatible endpoint).
 * Supports constrained JSON schema decoding so small 3B-8B models always emit valid JSON.
 */
export class LocalLlmProvider implements LlmProvider {
  readonly mode = "local" as const;
  readonly label: string;
  private endpoint: string;
  private model: string;
  private fetchImpl: FetchLike;

  constructor(options: { endpoint?: string; model?: string; fetchImpl?: typeof fetch }) {
    this.endpoint = (options.endpoint ?? DEFAULT_LLM_CONFIG.localEndpoint).replace(/\/+$/, "");
    this.model = options.model ?? DEFAULT_LLM_CONFIG.localModel;
    this.label = `local (${this.model})`;
    this.fetchImpl = wrapFetch(options.fetchImpl);
  }

  async checkHealth(signal?: AbortSignal): Promise<LlmHealthStatus> {
    try {
      const res = await this.fetchImpl(`${this.endpoint}/api/tags`, { signal });
      if (!res.ok) {
        return {
          available: false,
          badgeText: `AI: local offline (keyword mode)`,
          fixHint: `Local server at ${this.endpoint} returned HTTP ${res.status}. Start Ollama or switch to Keyword mode.`,
        };
      }
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const installed = (data.models ?? []).map((m) => (m.name ?? "").toLowerCase());
      const want = this.model.toLowerCase();
      const found = installed.some((n) => n === want || n.startsWith(`${want}:`) || want.startsWith(n.split(":")[0]));
      if (!found) {
        return {
          available: false,
          badgeText: `AI: local model missing (keyword mode)`,
          fixHint: `Model "${this.model}" not found in Ollama. Run: ollama pull ${this.model}`,
        };
      }
      return {
        available: true,
        badgeText: `AI: local (${this.model})`,
      };
    } catch {
      return {
        available: false,
        badgeText: `AI: local unreachable (keyword mode)`,
        fixHint: `Cannot reach local LLM at ${this.endpoint}. Start Ollama ("ollama serve") or configure a Cloud provider.`,
      };
    }
  }

  async completeJson(req: LlmJsonCompletionRequest): Promise<string> {
    const res = await this.fetchImpl(`${this.endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: req.jsonSchema,
        options: { temperature: 0.15 },
        messages: [
          { role: "system", content: req.systemPrompt },
          { role: "user", content: req.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Local LLM error (HTTP ${res.status}): ${text.slice(0, 140) || "Check Ollama server"}`);
    }

    const data = (await res.json()) as {
      message?: { content?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.message?.content ?? data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("Local LLM returned an empty response.");
    }
    return content;
  }
}

/**
 * Cloud LLM Provider routed strictly through the local server-side proxy (/api/llm)
 * so API keys are never exposed in client code or bundles.
 */
export class CloudProxyLlmProvider implements LlmProvider {
  readonly mode = "cloud" as const;
  readonly label: string;
  private proxyBaseUrl: string;
  private vendor: CloudVendor;
  private model: string;
  private fetchImpl: FetchLike;

  constructor(options: {
    proxyBaseUrl?: string;
    vendor?: CloudVendor;
    model?: string;
    fetchImpl?: typeof fetch;
  }) {
    this.proxyBaseUrl = (options.proxyBaseUrl ?? DEFAULT_LLM_CONFIG.proxyBaseUrl).replace(/\/+$/, "");
    this.vendor = options.vendor ?? DEFAULT_LLM_CONFIG.cloudVendor;
    this.model = options.model ?? DEFAULT_LLM_CONFIG.cloudModel;
    this.label = `cloud (${this.vendor})`;
    this.fetchImpl = wrapFetch(options.fetchImpl);
  }

  async checkHealth(signal?: AbortSignal): Promise<LlmHealthStatus> {
    try {
      const res = await this.fetchImpl(`${this.proxyBaseUrl}/health`, { signal });
      if (!res.ok) {
        return {
          available: false,
          badgeText: "AI: no API key (keyword mode)",
          fixHint: `Server proxy at ${this.proxyBaseUrl} returned HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as { configuredVendors?: string[] };
      const hasKey = (data.configuredVendors ?? []).includes(this.vendor);
      if (!hasKey) {
        return {
          available: false,
          badgeText: "AI: no API key (keyword mode)",
          fixHint: `No ${this.vendor.toUpperCase()} API key configured on the server proxy. Save your key in Settings or set env var.`,
        };
      }
      return { available: true, badgeText: `AI: cloud (${this.vendor}/${this.model})` };
    } catch {
      return {
        available: false,
        badgeText: "AI: proxy offline (keyword mode)",
        fixHint: `Start the local proxy with "npm run proxy" to use cloud LLMs safely.`,
      };
    }
  }

  async completeJson(req: LlmJsonCompletionRequest): Promise<string> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.proxyBaseUrl}/api/llm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({
          vendor: this.vendor,
          model: this.model,
          systemPrompt: req.systemPrompt,
          userPrompt: req.userPrompt,
          jsonSchema: req.jsonSchema,
        }),
      });
    } catch (err) {
      if (req.signal?.aborted) throw err;
      const rawMsg = err instanceof Error ? err.message : String(err);
      throw new LlmProviderError(
        "network_cors",
        `Network/CORS error reaching ${this.vendor.toUpperCase()} proxy (${redactSecrets(rawMsg)}).`,
        this.vendor
      );
    }

    if (!res.ok) {
      let bodyJson: { code?: string; error?: string } | null = null;
      let rawText = "";
      try {
        rawText = await res.text();
        bodyJson = JSON.parse(rawText) as { code?: string; error?: string };
      } catch {
        // Non-JSON error body
      }
      const detail = redactSecrets(bodyJson?.error || rawText.slice(0, 140));

      if (res.status === 429 || bodyJson?.code === "rate_limit") {
        throw new LlmProviderError(
          "rate_limit",
          `Rate limit exceeded (HTTP 429) on ${this.vendor.toUpperCase()}. Try again shortly.`,
          this.vendor,
          429
        );
      }
      if (bodyJson?.code === "no_api_key" || /no api key configured/i.test(detail)) {
        throw new LlmProviderError(
          "no_api_key",
          `No ${this.vendor.toUpperCase()} API key configured. Add your key in Settings.`,
          this.vendor,
          res.status
        );
      }
      if (
        res.status === 401 ||
        res.status === 403 ||
        bodyJson?.code === "invalid_api_key" ||
        /api[_ ]?key[_ ]?invalid|invalid api key|unauthorized|forbidden/i.test(detail)
      ) {
        throw new LlmProviderError(
          "invalid_api_key",
          `Invalid ${this.vendor.toUpperCase()} API key (HTTP ${res.status}). Check your key in Settings.`,
          this.vendor,
          res.status
        );
      }
      throw new LlmProviderError(
        "network_cors",
        `Cloud proxy error (HTTP ${res.status}): ${detail || "Upstream request failed"}`,
        this.vendor,
        res.status
      );
    }

    const data = (await res.json()) as { content?: string };
    if (!data.content) {
      throw new LlmProviderError(
        "invalid_model_output",
        `${this.vendor.toUpperCase()} returned invalid/empty model output.`,
        this.vendor
      );
    }
    return data.content;
  }
}

export function getAiStatusBadgeText(config: LlmProviderConfig, health?: LlmHealthStatus | null): string {
  if (health) return health.badgeText;
  if (config.mode === "local") return `AI: local (${config.localModel})`;
  if (config.mode === "cloud") {
    return config.hasCloudApiKey
      ? `AI: cloud (${config.cloudVendor})`
      : "AI: no API key (keyword mode)";
  }
  return "AI: no API key (keyword mode)";
}
