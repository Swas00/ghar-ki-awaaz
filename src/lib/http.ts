import "server-only";
import { DbError, type Identity } from "./db";
import { SarvamError } from "./sarvam";

/** Members identify themselves with two headers stored on their device. */
export function identityFrom(req: Request): Identity {
  const memberId = req.headers.get("x-member-id") ?? "";
  const token = req.headers.get("x-member-token") ?? "";
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(memberId) || !uuid.test(token)) throw new DbError(401, "Not signed in to a family");
  return { memberId, token };
}

export function fail(e: unknown): Response {
  if (e instanceof DbError) return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof SarvamError) {
    const status = e.status === 402 ? 402 : e.status === 429 ? 429 : 502;
    const msg =
      e.status === 402
        ? "Sarvam credits are used up for now."
        : e.status === 429
          ? "Too many requests to Sarvam. Try again in a moment."
          : "A Sarvam AI request failed. Please try again.";
    console.error(e.message);
    return Response.json({ error: msg }, { status });
  }
  console.error(e);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

/** Translate one text into every distinct family language (skipping the source). */
export function uniqueLangs(langs: string[], source: string): string[] {
  return [...new Set(langs)].filter((l) => l !== source);
}
