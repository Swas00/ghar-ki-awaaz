import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail } from "@/lib/http";
import { LANG_CODES } from "@/lib/langs";
import { translate } from "@/lib/sarvam";
import { UI_EN, UI_VERSION, type UiKey } from "@/lib/ui-strings";

export const maxDuration = 60;

/**
 * Interface text in one language. The first request for a language translates
 * every string with Sarvam Mayura (a few at a time, to stay under rate limits)
 * and caches the result in Supabase; later requests are served from the cache.
 */
export async function GET(req: NextRequest) {
  await connection(); // always dynamic: never prerender this route at build time
  try {
    const lang = req.nextUrl.searchParams.get("lang") ?? "en-IN";
    if (!LANG_CODES.has(lang)) return Response.json({ error: "Unknown language" }, { status: 400 });
    if (lang === "en-IN") return Response.json({ lang, strings: UI_EN, cached: true });

    const cached = await db.getUiStrings(lang, UI_VERSION);
    if (cached && Object.keys(UI_EN).every((k) => typeof cached[k] === "string" && cached[k])) {
      return Response.json({ lang, strings: cached, cached: true }, { headers: { "Cache-Control": "public, max-age=3600" } });
    }

    const keys = Object.keys(UI_EN) as UiKey[];
    const out: Record<string, string> = {};
    let failed = 0;
    const BATCH = 6;
    for (let i = 0; i < keys.length; i += BATCH) {
      const slice = keys.slice(i, i + BATCH);
      const results = await Promise.allSettled(slice.map((k) => translate(UI_EN[k], "en-IN", lang)));
      results.forEach((r, j) => {
        const k = slice[j];
        let text = r.status === "fulfilled" ? r.value.text.trim() : "";
        // Button-style labels have no full stop in English; drop the one translation adds (. or ।).
        if (text && !/[.?…!]$/.test(UI_EN[k])) text = text.replace(/[\s.।]+$/u, "");
        if (!text) failed++;
        out[k] = text || UI_EN[k]; // fall back to English for anything that failed
      });
    }

    // Only cache a complete translation; partial results are retried next time.
    if (failed === 0) await db.putUiStrings(lang, UI_VERSION, out);
    return Response.json({ lang, strings: out, cached: false, failed });
  } catch (e) {
    return fail(e);
  }
}
