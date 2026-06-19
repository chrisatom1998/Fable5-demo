/**
 * LLM provider adapters. Each provider exposes:
 *   stream({ apiKey, model, system, messages, signal, onText })
 * where messages is [{role: "user"|"assistant", content: string}, ...] and
 * onText is called with each text delta. Resolves when the stream ends.
 *
 * All calls go directly from the browser to the provider's API.
 */
const PROVIDERS = {
  anthropic: {
    label: "Anthropic (Claude)",
    keyHint: "Get a key at console.anthropic.com. Requests use the official CORS-enabled browser access header.",
    models: [
      { id: "claude-opus-4-8", label: "Claude Opus 4.8 (recommended)" },
      { id: "claude-fable-5", label: "Claude Fable 5 (most powerful)" },
      { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
      { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
    ],
    defaultModel: "claude-opus-4-8",

    async stream({ apiKey, model, system, messages, signal, onText }) {
      const body = {
        model,
        max_tokens: 64000,
        stream: true,
        system,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      };
      // Adaptive thinking is the supported mode on Opus 4.6+, Sonnet 4.6,
      // and Fable 5; older models reject it, so gate by model id.
      if (/(opus-4-[678]|sonnet-4-6|fable)/.test(model)) {
        body.thinking = { type: "adaptive" };
      }

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw await apiError("Anthropic", res);

      await readSSE(res, (data) => {
        if (data.type === "content_block_delta" && data.delta?.type === "text_delta") {
          onText(data.delta.text);
        }
        if (data.type === "error") {
          throw new Error(`Anthropic stream error: ${data.error?.message || "unknown"}`);
        }
      });
    },
  },

  openai: {
    label: "OpenAI",
    keyHint: "Get a key at platform.openai.com.",
    models: [
      { id: "gpt-5.1", label: "GPT-5.1" },
      { id: "gpt-5", label: "GPT-5" },
      { id: "gpt-4.1", label: "GPT-4.1" },
      { id: "gpt-4o", label: "GPT-4o" },
    ],
    defaultModel: "gpt-5.1",

    async stream({ apiKey, model, system, messages, signal, onText }) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: "system", content: system },
            ...messages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      });
      if (!res.ok) throw await apiError("OpenAI", res);

      await readSSE(res, (data) => {
        if (data.error) {
          throw new Error(`OpenAI stream error: ${data.error.message || "unknown"}`);
        }
        const delta = data.choices?.[0]?.delta?.content;
        if (delta) onText(delta);
      });
    },
  },

  gemini: {
    label: "Google Gemini",
    keyHint: "Get a key at aistudio.google.com.",
    models: [
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
    defaultModel: "gemini-2.5-pro",

    async stream({ apiKey, model, system, messages, signal, onText }) {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/` +
        `${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(url, {
        method: "POST",
        signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: { maxOutputTokens: 65536 },
        }),
      });
      if (!res.ok) throw await apiError("Gemini", res);

      await readSSE(res, (data) => {
        if (data.error) {
          throw new Error(`Gemini stream error: ${data.error.message || "unknown"}`);
        }
        const blockReason = data.promptFeedback?.blockReason;
        if (blockReason) {
          throw new Error(`Gemini blocked the request: ${blockReason}`);
        }
        const parts = data.candidates?.[0]?.content?.parts;
        if (parts) {
          for (const p of parts) if (p.text) onText(p.text);
        }
      });
    },
  },
};

/** Read a Server-Sent Events response body, invoking onData per JSON event. */
async function readSSE(res, onData) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      return; // ignore malformed keep-alives
    }
    onData(data);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop(); // keep the trailing partial line in the buffer
    for (const line of lines) processLine(line);
  }

  // Flush any bytes the decoder was still holding, then process whatever final
  // event remained in the buffer (a last event without a trailing newline would
  // otherwise be dropped).
  buffer += decoder.decode();
  for (const line of buffer.split("\n")) processLine(line);
}

async function apiError(provider, res) {
  let detail = "";
  try {
    const body = await res.json();
    detail = body.error?.message || body.message || JSON.stringify(body);
  } catch {
    detail = await res.text().catch(() => "");
  }
  const hints = {
    401: " — check your API key in Settings.",
    403: " — your key lacks permission for this model.",
    404: " — model not found; check the model ID in Settings.",
    429: " — rate limited; wait a moment and retry.",
    529: " — provider overloaded; retry shortly.",
  };
  return new Error(`${provider} API error ${res.status}${hints[res.status] || ""}\n${detail}`);
}
