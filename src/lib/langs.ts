// The 11 languages supported by all three Sarvam speech/text models we use:
// Saaras (speech-to-text), Mayura (translation) and Bulbul (text-to-speech).
export type Lang = {
  code: string; // BCP-47 code used by Sarvam APIs
  name: string; // English name
  native: string; // Name in its own script
};

export const LANGS: Lang[] = [
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ" },
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", name: "Marathi", native: "मराठी" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "en-IN", name: "English", native: "English" },
];

export const LANG_CODES = new Set(LANGS.map((l) => l.code));

export function langName(code: string | null | undefined): string {
  const l = LANGS.find((x) => x.code === code);
  return l ? l.name : code ?? "Unknown";
}

export function langNative(code: string | null | undefined): string {
  const l = LANGS.find((x) => x.code === code);
  return l ? l.native : code ?? "";
}

/** Saaras sometimes returns codes like "or-IN" for Odia; normalise to our list. */
export function normaliseLang(code: string | null | undefined, fallback: string): string {
  if (!code) return fallback;
  if (code === "or-IN") return "od-IN";
  return LANG_CODES.has(code) ? code : fallback;
}
