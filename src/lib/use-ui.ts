"use client";

import { useEffect, useState } from "react";
import { UI_EN, UI_VERSION, type UiStrings } from "./ui-strings";

const KEY = (lang: string) => `gka.ui.v${UI_VERSION}f1.${lang}`;

/** Interface text in the member's language, falling back to English while it loads. */
export function useUi(lang: string): UiStrings {
  const [strings, setStrings] = useState<UiStrings>(() => {
    if (typeof window === "undefined" || lang === "en-IN") return UI_EN;
    try {
      const saved = localStorage.getItem(KEY(lang));
      if (saved) return { ...UI_EN, ...JSON.parse(saved) };
    } catch {}
    return UI_EN;
  });

  useEffect(() => {
    let cancelled = false;
    if (lang === "en-IN") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStrings(UI_EN);
      return;
    }
    try {
      const saved = localStorage.getItem(KEY(lang));
      if (saved) {
        setStrings({ ...UI_EN, ...JSON.parse(saved) });
        return;
      }
    } catch {}
    fetch(`/api/ui?lang=${encodeURIComponent(lang)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.strings) return;
        const { _src, ...strings } = d.strings;
        void _src;
        setStrings({ ...UI_EN, ...strings });
        if (!d.failed) {
          try {
            localStorage.setItem(KEY(lang), JSON.stringify(d.strings));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lang]);

  return strings;
}
