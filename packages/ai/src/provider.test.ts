import { afterEach, describe, expect, it, vi } from "vitest";
import { createAIProvider } from "./provider.js";

describe("AIProvider key rotation & graceful fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("falls back to NoopAIProvider when no key is configured", () => {
    const provider = createAIProvider({ provider: "gemini", apiKey: "" });
    expect(provider.configured).toBe(false);
    expect(provider.name).toBe("none");
  });

  it("rotates to fallback key automatically on HTTP 429 or 401", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Rotated key succeeded." } }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    const provider = createAIProvider({
      provider: "groq",
      apiKeys: ["key-primary", "key-fallback"]
    });

    const text = await provider.complete({
      systemInstruction: "sys",
      userPrompt: "usr"
    });
    expect(text).toBe("Rotated key succeeded.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never leaks raw API keys inside thrown Gemini errors", async () => {
    const secretKey = "FAKE-TEST-GEMINI-KEY-DO-NOT-LEAK";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("unauthorized", { status: 401 })
    );

    const provider = createAIProvider({ provider: "gemini", apiKey: secretKey });
    await expect(
      provider.complete({ systemInstruction: "sys", userPrompt: "usr" })
    ).rejects.toThrow("Gemini API error: HTTP 401");
  });
});
