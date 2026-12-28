// Thin server-side client for the Sarvam AI REST APIs used by Ghar Ki Awaaz.
//   Saaras  -> speech-to-text          POST /speech-to-text
//   Mayura  -> translation             POST /translate
//   Bulbul  -> text-to-speech          POST /text-to-speech
//   Sarvam 105B -> chat completions    POST /v1/chat/completions
//   Sarvam Prism -> decisions          POST /v2/systemone
//   Dictate -> clean written text      POST /v2/dictate
//   Document AI -> read a photo/PDF    POST /doc-ai/v1/job/parse
//   Token Factory -> embeddings        POST /v2/embeddings (EmbeddingGemma 2)
//   Content Studio -> video dubbing    POST /dubbing/jobs
// Docs: https://docs.sarvam.ai
import "server-only";
import { unzipSync, strFromU8 } from "fflate";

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
  forceFormal = false, // letters: stay close to the page, no chatty rewording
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
  const mode = target === "en-IN" && !forceFormal ? "modern-colloquial" : "formal";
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

/* ------------------------------------------------------------------ */
/* Dictate: speech -> clean, punctuated text for the message box       */
/* ------------------------------------------------------------------ */
export async function dictate(audio: Blob, filename: string, languageCode: string, names: string[]): Promise<string> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("language_code", languageCode);
  form.append("style", JSON.stringify({ preset: "clean" }));
  // Family names as vocabulary, so "Nani" or "Meena" come out spelled right.
  if (names.length) form.append("vocabulary", JSON.stringify(names.map((word) => ({ word }))));
  const res = await fetch(`${BASE}/v2/dictate`, { method: "POST", headers: { "api-subscription-key": key() }, body: form });
  await check(res, "Dictate");
  const data = await res.json();
  return String(data.text ?? "").trim();
}

/* ------------------------------------------------------------------ */
/* Document AI (Sarvam Vision): read a photographed letter             */
/* ------------------------------------------------------------------ */
const DOC = `${BASE}/doc-ai/v1`;

export async function startParse(file: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append("file", file, filename);
  form.append("output_format", "md");
  form.append("content_type", "mixed"); // printed and handwritten
  const res = await fetch(`${DOC}/job/parse`, { method: "POST", headers: { "api-subscription-key": key() }, body: form });
  await check(res, "Document AI parse");
  return (await res.json()).job_id as string;
}

/** Returns null while the job is running, else the document as plain text. */
export async function parseResult(jobId: string): Promise<string | null> {
  const headers = { "api-subscription-key": key() };
  const res = await fetch(`${DOC}/job/${encodeURIComponent(jobId)}/status`, { headers, cache: "no-store" });
  await check(res, "Document AI status");
  const { status } = await res.json();
  if (status === "failed" || status === "rejected") throw new SarvamError(502, `Document AI job ${status}`);
  if (status !== "completed" && status !== "partially_completed") return null;

  const dl = await fetch(`${DOC}/job/${encodeURIComponent(jobId)}/download-url`, { headers, cache: "no-store" });
  await check(dl, "Document AI download-url");
  const zip = await fetch((await dl.json()).url, { cache: "no-store" });
  await check(zip, "Document AI download");
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const md = Object.keys(files)
    .filter((n) => n.endsWith(".md"))
    .sort()
    .map((n) => strFromU8(files[n]))
    .join("\n\n");
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // embedded images
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, "") // table rules
    .replace(/[#*_`|>]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Token Factory: EmbeddingGemma 2, to search family memories          */
/* ------------------------------------------------------------------ */
export async function embed(input: string[]): Promise<number[][]> {
  const res = await fetch(`${BASE}/v2/embeddings`, {
    method: "POST",
    headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
    body: JSON.stringify({ model: "embeddinggemma-2", input }),
  });
  await check(res, "Token Factory embeddings");
  const data = await res.json();
  const out: number[][] = [];
  for (const d of data.data ?? []) out[d.index] = d.embedding;
  if (out.length !== input.length) throw new SarvamError(502, "Token Factory returned too few embeddings");
  return out;
}

/* ------------------------------------------------------------------ */
/* Content Studio: dub a video wish into a family member's language    */
/* ------------------------------------------------------------------ */
const DUB = `${BASE}/dubbing/jobs`;
// The live API wants language names here, although its docs show codes.
const DUB_LANG: Record<string, string> = {
  "en-IN": "English", "hi-IN": "Hindi", "bn-IN": "Bengali", "ta-IN": "Tamil", "te-IN": "Telugu",
  "kn-IN": "Kannada", "ml-IN": "Malayalam", "mr-IN": "Marathi", "gu-IN": "Gujarati", "pa-IN": "Punjabi", "od-IN": "Odia",
};

export async function startDub(video: Blob, mime: string, from: string, to: string): Promise<string> {
  const headers = { "api-subscription-key": key(), "Content-Type": "application/json" };
  const created = await fetch(DUB, {
    method: "POST",
    headers,
    body: JSON.stringify({ src_lang: DUB_LANG[from], target_langs: [DUB_LANG[to]], num_speakers: 1, job_name: "ghar-ki-awaaz-wish" }),
  });
  await check(created, "Content Studio dubbing create");
  const { data } = await created.json();
  // The upload URL is signed; the API key must not be sent to it.
  const put = await fetch(data.upload_url, {
    method: "PUT",
    headers: { "Content-Type": mime, "x-ms-blob-type": "BlockBlob" },
    body: video,
  });
  await check(put, "Content Studio upload");
  const started = await fetch(`${DUB}/${data.job_id}/start`, { method: "POST", headers });
  await check(started, "Content Studio dubbing start");
  return data.job_id as string;
}

export async function dubStatus(jobId: string): Promise<{ done: boolean; url: string | null }> {
  const headers = { "api-subscription-key": key() };
  const id = encodeURIComponent(jobId);
  const res = await fetch(`${DUB}/${id}/export-status`, { headers, cache: "no-store" });
  if (res.ok) {
    const exports: { export_type: string; status: string; download_url?: string }[] = (await res.json()).data?.exports ?? [];
    const video = exports.find((e) => e.export_type === "video");
    if (video?.status === "completed" && video.download_url) return { done: true, url: video.download_url };
    if (video?.status === "failed") throw new SarvamError(502, "Dubbing export failed");
  }
  const live = await fetch(`${DUB}/${id}/live-status`, { headers, cache: "no-store" });
  await check(live, "Content Studio dubbing status");
  const body = await live.json();
  if ((body.data?.status ?? body.status) === "failed") throw new SarvamError(502, "Dubbing failed");
  return { done: false, url: null };
}
