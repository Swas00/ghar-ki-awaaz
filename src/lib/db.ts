// Database access through Supabase Postgres functions (RPC).
// Tables have row-level security with no policies, so the only way in is through
// these functions, and each one checks the member's secret token.
import "server-only";

export type Identity = { memberId: string; token: string };

export type Member = {
  id: string;
  name: string;
  relation: string | null;
  language_code: string;
  voice_gender: "female" | "male";
};

export type Family = { id: string; code: string; name: string; members: Member[] };

export type Message = {
  id: string;
  sender_id: string;
  kind: "voice" | "text";
  original_text: string;
  original_lang: string;
  audio_id: string | null;
  translations: Record<string, string>;
  insight: { concern: number; topic: string; urgency: number } | null;
  created_at: string;
};

export class DbError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anon) throw new Error("SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY are not set");
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    if (text.includes("not_authorized")) throw new DbError(401, "Not authorised");
    if (text.includes("family_not_found")) throw new DbError(404, "No family with that code");
    if (text.includes("family_full")) throw new DbError(409, "This family is full");
    if (text.includes("audio_too_large")) throw new DbError(413, "Audio is too large");
    throw new DbError(500, `Database error: ${text.slice(0, 300)}`);
  }
  const body = await res.text();
  return (body ? JSON.parse(body) : null) as T;
}

const auth = (id: Identity) => ({ p_member: id.memberId, p_token: id.token });

export type JoinResult = { family_id: string; code: string; member_id: string; token: string };

export const db = {
  createFamily: (familyName: string, name: string, relation: string, lang: string, gender: string) =>
    rpc<JoinResult>("create_family", {
      p_family_name: familyName,
      p_name: name,
      p_relation: relation,
      p_lang: lang,
      p_gender: gender,
    }),
  joinFamily: (code: string, name: string, relation: string, lang: string, gender: string) =>
    rpc<JoinResult>("join_family", { p_code: code, p_name: name, p_relation: relation, p_lang: lang, p_gender: gender }),
  getFamily: (id: Identity) => rpc<Family>("get_family", auth(id)),
  updateMember: (id: Identity, lang: string | null, gender: string | null) =>
    rpc<null>("update_member", { ...auth(id), p_lang: lang, p_gender: gender }),
  addMessage: (
    id: Identity,
    m: { kind: "voice" | "text"; text: string; lang: string; audioB64?: string; mime?: string; translations: Record<string, string> },
  ) =>
    rpc<string>("add_message", {
      ...auth(id),
      p_kind: m.kind,
      p_text: m.text,
      p_lang: m.lang,
      p_audio_b64: m.audioB64 ?? null,
      p_mime: m.mime ?? null,
      p_translations: m.translations,
    }),
  listMessages: (id: Identity, limit = 200) => rpc<Message[]>("list_messages", { ...auth(id), p_limit: limit }),
  getMessage: (id: Identity, messageId: string) => rpc<Message | null>("get_message", { ...auth(id), p_message: messageId }),
  getAudio: (id: Identity, audioId: string) =>
    rpc<{ mime: string; b64: string } | null>("get_audio", { ...auth(id), p_audio: audioId }),
  getTts: (id: Identity, messageId: string, lang: string, gender: string) =>
    rpc<string | null>("get_tts", { ...auth(id), p_message: messageId, p_lang: lang, p_gender: gender }),
  putTts: (id: Identity, messageId: string, lang: string, gender: string, b64: string, mime: string) =>
    rpc<string>("put_tts", { ...auth(id), p_message: messageId, p_lang: lang, p_gender: gender, p_audio_b64: b64, p_mime: mime }),
  getUiStrings: (lang: string, version: number) =>
    rpc<Record<string, string> | null>("get_ui_strings", { p_lang: lang, p_version: version }),
  putUiStrings: (lang: string, version: number, strings: Record<string, string>) =>
    rpc<null>("put_ui_strings", { p_lang: lang, p_version: version, p_strings: strings }),
  setInsight: (id: Identity, messageId: string, insight: Record<string, unknown>) =>
    rpc<null>("set_insight", { ...auth(id), p_message: messageId, p_insight: insight }),
  setTranslation: (id: Identity, messageId: string, lang: string, text: string) =>
    rpc<null>("set_translation", { ...auth(id), p_message: messageId, p_lang: lang, p_text: text }),
};
