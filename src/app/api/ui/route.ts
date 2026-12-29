import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail } from "@/lib/http";
import { LANG_CODES } from "@/lib/langs";
import { translate } from "@/lib/sarvam";
import { UI_EN, UI_FIXES, UI_VERSION, type UiKey } from "@/lib/ui-strings";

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
      const { _src, ...strings } = cached;
      void _src;
      return Response.json({ lang, strings: { ...strings, ...UI_FIXES[lang] }, cached: true }, { headers: { "Cache-Control": "public, max-age=3600" } });
    }

    const keys = Object.keys(UI_EN) as UiKey[];
    const out: Partial<Record<UiKey, string>> = {};

    // Reuse the previous version's translations for strings whose English hasn't changed,
    // so adding a few new strings doesn't re-translate the whole interface.
    const previous = UI_VERSION > 1 ? await db.getUiStrings(lang, UI_VERSION - 1) : null;
    if (previous) {
      const src = (previous._src ?? null) as unknown as Record<string, string> | null;
      for (const k of keys) {
        const same = src ? src[k] === UI_EN[k] : true;
        if (same && typeof previous[k] === "string" && previous[k]) out[k] = previous[k];
      }
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const run = async (todo: UiKey[], batch: number, pause: number) => {
      for (let i = 0; i < todo.length; i += batch) {
        const slice = todo.slice(i, i + batch);
        const results = await Promise.allSettled(slice.map((k) => translate(UI_EN[k], "en-IN", lang)));
        results.forEach((r, j) => {
          const k = slice[j];
          if (r.status === "rejected") {
            console.error(`ui translate failed (${lang}/${k}):`, String(r.reason).slice(0, 200));
            return;
          }
          let text = r.value.text.trim();
          // Button-style labels have no full stop in English; drop the one translation adds (. or ।).
          if (text && !/[.?…!]$/.test(UI_EN[k])) text = text.replace(/[\s.।]+$/u, "");
          if (text) out[k] = text;
        });
        if (i + batch < todo.length) await sleep(pause);
      }
    };

    // Small batches with pauses stay under Sarvam's rate limit; then retry whatever failed, slower.
    await run(keys.filter((k) => !out[k]), 4, 250);
    for (const pause of [1000, 2500]) {
      const missing = keys.filter((k) => !out[k]);
      if (!missing.length) break;
      await sleep(pause);
      await run(missing, 2, pause);
    }

    const failed = keys.filter((k) => !out[k]).length;
    for (const k of keys) if (!out[k]) out[k] = UI_EN[k]; // English for anything still missing

    // Only cache a complete translation; partial results are retried next time.
    // _src records the English each translation came from, for the next version's reuse check.
    if (failed === 0) await db.putUiStrings(lang, UI_VERSION, { ...(out as Record<string, string>), _src: UI_EN } as unknown as Record<string, string>);
    return Response.json({ lang, strings: { ...out, ...UI_FIXES[lang] }, cached: false, failed });
  } catch (e) {
    return fail(e);
  }
}
