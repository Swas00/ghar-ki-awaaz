// Thin server-side client for the Sarvam AI REST APIs used by Ghar Ki Awaaz.
//   Saaras  -> speech-to-text          POST /speech-to-text
//   Mayura  -> translation             POST /translate
//   Bulbul  -> text-to-speech          POST /text-to-speech
//   Sarvam 105B -> chat completions    POST /v1/chat/completions
// Docs: https://docs.sarvam.ai
import "server-only";

const BASE = "https://api.sarvam.ai";

function key(): string {
  const k = process.env.SARVAM_API_KEY;
  if (!k) throw new Error("SARVAM_API_KEY is not set");
  return k;
}

export class SarvamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function check(res: Response, what: string) {
  if (res.ok) return;
  let detail = "";
  try {
    detail = await res.text();
  } catch {}
  throw new SarvamError(res.status, `${what} failed (${res.status}): ${detail.slice(0, 400)}`);
}

/* ------------------------------------------------------------------ */
/* Saaras: speech-to-text                                              */
/* ------------------------------------------------------------------ */
export async function transcribe(
  audio: Blob,
  filename: string,
  languageCode: string | "unknown" = "unknown",
): Promise<{ transcript: string; languageCode: string | null }> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", "saaras:v4");
  form.append("mode", "transcribe");
  form.append("language_code", languageCode);

  const res = await fetch(`${BASE}/speech-to-text`, {
    method: "POST",
    headers: { "api-subscription-key": key() },
    body: form,
  });
  await check(res, "Saaras speech-to-text");
  const data = await res.json();
  return { transcript: (data.transcript ?? "").trim(), languageCode: data.language_code ?? null };
}

/* ------------------------------------------------------------------ */
/* Mayura: translation                                                 */
/* ------------------------------------------------------------------ */
export async function translate(
  input: string,
  source: string | "auto",
  target: string,
): Promise<{ text: string; source: string | null }> {
  if (source === target) return { text: input, source };
  const body = (mode: string) =>
    JSON.stringify({
      input: input.slice(0, 1000),
      source_language_code: source,
      target_language_code: target,
      model: "mayura:v1",
      mode,
    });

  // Into English, everyday colloquial reads naturally. Into Indian languages, "formal"
  // keeps native words and full meaning (colloquial modes left English words like
  // "knee" in Odia and dropped details in Tamil during testing) and elders read it best.
  const mode = target === "en-IN" ? "modern-colloquial" : "formal";
  let res = await fetch(`${BASE}/translate`, {
    method: "POST",
    headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
    body: body(mode),
  });
  if (mode !== "formal" && (res.status === 400 || res.status === 422)) {
    res = await fetch(`${BASE}/translate`, {
      method: "POST",
      headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
      body: body("formal"),
    });
  }
  await check(res, "Mayura translate");
  const data = await res.json();
  return { text: data.translated_text ?? "", source: data.source_language_code ?? null };
}

/* ------------------------------------------------------------------ */
/* Bulbul: text-to-speech                                              */
/* ------------------------------------------------------------------ */
const VOICES = {
  "bulbul:v4-flash": { female: "ishita_enhi_companion", male: "shubh_enhi_ads" },
  "bulbul:v3": { female: "ishita", male: "shubh" },
} as const;

export async function speak(
  text: string,
  languageCode: string,
  gender: "female" | "male",
): Promise<{ b64: string; mime: string }> {
  const attempt = async (model: keyof typeof VOICES, codec: "mp3" | "wav") => {
    const res = await fetch(`${BASE}/text-to-speech`, {
      method: "POST",
      headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
      body: JSON.stringify({
        text: text.slice(0, 2500),
        // Docs name this field both ways across versions; send both for compatibility.
        language_code: languageCode,
        target_language_code: languageCode,
        model,
        speaker: VOICES[model][gender],
        pace: 1.0,
        speech_sample_rate: 24000,
        output_audio_codec: codec,
      }),
    });
    await check(res, `Bulbul ${model}`);
    const data = await res.json();
    const audios: string[] = data.audios ?? [];
    if (!audios.length) throw new SarvamError(500, "Bulbul returned no audio");
    return { b64: audios.join(""), mime: codec === "mp3" ? "audio/mpeg" : "audio/wav" };
  };

  // Prefer the newest model; fall back gracefully if a voice/codec is rejected.
  const plan: [keyof typeof VOICES, "mp3" | "wav"][] = [
    ["bulbul:v4-flash", "mp3"],
    ["bulbul:v4-flash", "wav"],
    ["bulbul:v3", "wav"],
  ];
  let lastErr: unknown;
  for (const [model, codec] of plan) {
    try {
      return await attempt(model, codec);
    } catch (e) {
      lastErr = e;
      if (e instanceof SarvamError && e.status !== 400 && e.status !== 422) throw e;
    }
  }
  throw lastErr;
}

/* ------------------------------------------------------------------ */
/* Sarvam 105B: chat completions (JSON output)                         */
/* ------------------------------------------------------------------ */
export async function chatJSON<T>(
  system: string,
  user: string,
  maxTokens = 1500,
  schema?: { name: string; schema: Record<string, unknown> },
): Promise<T> {
  // The model occasionally adds text after the JSON; parse the first complete object, retry once if needed.
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const content = await chatRaw(system, user, maxTokens, attempt === 0 ? schema : undefined);
    try {
      return extractJSON<T>(content);
    } catch (e) {
      lastErr = e;
      console.error("Sarvam 105B returned unparsable JSON:", content.slice(0, 300));
    }
  }
  throw lastErr;
}

async function chatRaw(
  system: string,
  user: string,
  maxTokens: number,
  schema?: { name: string; schema: Record<string, unknown> },
): Promise<string> {
  const res = await fetch(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "sarvam-105b",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      reasoning_effort: "low",
      max_tokens: maxTokens,
      response_format: schema
        ? { type: "json_schema", json_schema: { name: schema.name, strict: true, schema: schema.schema } }
        : { type: "json_object" },
    }),
  });
  await check(res, "Sarvam 105B chat");
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

/** Parse the first balanced {...} object in the text, ignoring anything around it. */
function extractJSON<T>(raw: string): T {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const start = text.indexOf("{");
  if (start < 0) throw new SarvamError(502, "Sarvam 105B did not return JSON");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(text.slice(start, i + 1)) as T;
  }
  throw new SarvamError(502, "Sarvam 105B returned incomplete JSON");
}

/* ------------------------------------------------------------------ */
/* Sarvam Prism: Decisions API (calibrated yes/no, choice, score)      */
/* ------------------------------------------------------------------ */
type Question =
  | { type: "noul"; instructions: string; criteria?: { true: string; false: string } }
  | { type: "choice"; instructions?: string; criteria: Record<string, string> }
  | { type: "score"; instructions?: string; criteria: string[] };

export type Answer =
  | { type: "noul"; noul: number }
  | { type: "choice"; choice: string; probabilities: Record<string, number>; confidence?: number }
  | { type: "score"; score: number; probabilities: Record<string, number>; legend?: Record<string, string> };

export async function decide(state: string | Record<string, unknown>, questions: Record<string, Question>) {
  const res = await fetch(`${BASE}/v2/systemone`, {
    method: "POST",
    headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
    body: JSON.stringify({ model: "sarvam-prism", state, questions }),
  });
  await check(res, "Sarvam Prism decision");
  const data = await res.json();
  return (data.answers ?? {}) as Record<string, Answer>;
}
