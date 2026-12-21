export interface CompletionRequest {
  systemInstruction: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface AIProvider {
  readonly name: string;
  readonly configured: boolean;
  complete(request: CompletionRequest): Promise<string>;
}

export interface AIProviderConfig {
  provider: "gemini" | "groq" | "openrouter" | "none";
  apiKey?: string;
  /** Optional rotated / fallback keys tried automatically on 401, 403, or 429. */
  apiKeys?: string[];
  model?: string;
  timeoutMs?: number;
}

export class NoopAIProvider implements AIProvider {
  readonly name = "none";
  readonly configured = false;

  async complete(): Promise<string> {
    throw new Error("AI provider is not configured");
  }
}

function collectKeys(config: AIProviderConfig): string[] {
  const raw = [...(config.apiKeys ?? []), config.apiKey ?? ""];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function isRotatableStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function createAIProvider(config: AIProviderConfig): AIProvider {
  const keys = collectKeys(config);
  const defaultTimeout = config.timeoutMs ?? 5000;

  if (keys.length === 0 || config.provider === "none") {
    return new NoopAIProvider();
  }

  if (config.provider === "gemini") {
    const model = config.model?.trim() || "gemini-2.0-flash";
    return {
      name: "gemini",
      configured: true,
      async complete(req: CompletionRequest): Promise<string> {
        let lastError: Error | null = null;
        for (let i = 0; i < keys.length; i += 1) {
          const apiKey = keys[i]!;
          // Key is passed only server-side; never include URL or key in thrown error messages.
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await fetchWithTimeout(
            url,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: req.systemInstruction }] },
                contents: [{ role: "user", parts: [{ text: req.userPrompt }] }],
                generationConfig: {
                  temperature: req.temperature ?? 0.2,
                  maxOutputTokens: req.maxOutputTokens ?? 180
                }
              })
            },
            req.timeoutMs ?? defaultTimeout
          );
          if (!res.ok) {
            lastError = new Error(`Gemini API error: HTTP ${res.status}`);
            if (isRotatableStatus(res.status) && i < keys.length - 1) {
              continue;
            }
            throw lastError;
          }
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (!text) throw new Error("Gemini returned empty response");
          return text;
        }
        throw lastError ?? new Error("Gemini request failed");
      }
    };
  }

  if (config.provider === "groq" || config.provider === "openrouter") {
    const isGroq = config.provider === "groq";
    const endpoint = isGroq
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
    const model =
      config.model?.trim() || (isGroq ? "llama-3.1-8b-instant" : "meta-llama/llama-3.1-8b-instruct");
    return {
      name: config.provider,
      configured: true,
      async complete(req: CompletionRequest): Promise<string> {
        let lastError: Error | null = null;
        for (let i = 0; i < keys.length; i += 1) {
          const apiKey = keys[i]!;
          const res = await fetchWithTimeout(
            endpoint,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${apiKey}`
              },
              body: JSON.stringify({
                model,
                temperature: req.temperature ?? 0.2,
                max_tokens: req.maxOutputTokens ?? 180,
                messages: [
                  { role: "system", content: req.systemInstruction },
                  { role: "user", content: req.userPrompt }
                ]
              })
            },
            req.timeoutMs ?? defaultTimeout
          );
          if (!res.ok) {
            lastError = new Error(`${config.provider} API error: HTTP ${res.status}`);
            if (isRotatableStatus(res.status) && i < keys.length - 1) {
              continue;
            }
            throw lastError;
          }
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (!text) throw new Error(`${config.provider} returned empty response`);
          return text;
        }
        throw lastError ?? new Error(`${config.provider} request failed`);
      }
    };
  }

  return new NoopAIProvider();
}
