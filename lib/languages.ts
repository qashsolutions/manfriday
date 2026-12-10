/** Language UX (docs/language-ux.md): detect, chip, combobox, multiply.
 *  Shared by the web app; the Python worker mirrors the codes in slots.py. */

export type LanguageStyle = "code-mixed" | "native" | "roman";

export type LanguageMeta = {
  code: string;
  name: string;
  native: string;
  /** Sarvam Bulbul covers these; they get the "how it sounds" control. */
  indic: boolean;
  /** What code-mixing with English is called for this language. */
  mixedLabel?: string;
  /** Extra search terms (lowercase). */
  aliases: string[];
  /** Sensible "also in" suggestions when the brief has no markets. */
  suggests: string[];
};

export const LANGUAGE_META: readonly LanguageMeta[] = [
  { code: "en", name: "English", native: "English", indic: false, aliases: ["eng"], suggests: ["es", "hi", "pt-BR"] },
  { code: "es", name: "Spanish", native: "Español", indic: false, aliases: ["espanol", "castellano", "mx", "latam"], suggests: ["en", "pt-BR"] },
  { code: "pt-BR", name: "Portuguese (Brazil)", native: "Português", indic: false, aliases: ["portugues", "brasil", "brazil", "pt"], suggests: ["es", "en"] },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia", indic: false, aliases: ["bahasa", "indonesia"], suggests: ["en"] },
  { code: "hi", name: "Hindi", native: "हिन्दी", indic: true, mixedLabel: "Hinglish", aliases: ["hinglish", "hindi"], suggests: ["en", "ta", "te"] },
  { code: "bn", name: "Bengali", native: "বাংলা", indic: true, mixedLabel: "Benglish", aliases: ["bangla", "benglish"], suggests: ["en", "hi"] },
  { code: "ta", name: "Tamil", native: "தமிழ்", indic: true, mixedLabel: "Tanglish", aliases: ["tanglish"], suggests: ["en", "te", "hi"] },
  { code: "te", name: "Telugu", native: "తెలుగు", indic: true, mixedLabel: "Tenglish", aliases: ["tenglish"], suggests: ["en", "ta", "hi"] },
  { code: "mr", name: "Marathi", native: "मराठी", indic: true, mixedLabel: "Marathi-English", aliases: [], suggests: ["en", "hi"] },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", indic: true, mixedLabel: "Kanglish", aliases: ["kanglish"], suggests: ["en", "hi", "ta"] },
  { code: "ml", name: "Malayalam", native: "മലയാളം", indic: true, mixedLabel: "Manglish", aliases: ["manglish"], suggests: ["en", "ta", "hi"] },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", indic: true, mixedLabel: "Gujarati-English", aliases: [], suggests: ["en", "hi"] },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", indic: true, mixedLabel: "Punjabi-English", aliases: ["panjabi"], suggests: ["en", "hi"] },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ", indic: true, mixedLabel: "Odia-English", aliases: ["oriya"], suggests: ["en", "hi"] },
] as const;

export const LANGUAGE_CODES = LANGUAGE_META.map((l) => l.code);

export function languageMeta(code: string): LanguageMeta {
  return LANGUAGE_META.find((l) => l.code === code) ?? LANGUAGE_META[0];
}

/** Type-ahead in any script: native name, English name, code, aliases. */
export function searchLanguages(query: string): LanguageMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...LANGUAGE_META];
  // Rank: code/name/native starts-with beats alias contains, so "ta" is Tamil first.
  const score = (l: LanguageMeta): number => {
    if (l.code.toLowerCase() === q) return 0;
    if (l.native.toLowerCase().startsWith(q) || l.name.toLowerCase().startsWith(q) || l.code.toLowerCase().startsWith(q)) return 1;
    if (l.aliases.some((a) => a.startsWith(q))) return 2;
    if (l.native.toLowerCase().includes(q) || l.name.toLowerCase().includes(q)) return 3;
    if (l.aliases.some((a) => a.includes(q))) return 4;
    return 9;
  };
  return LANGUAGE_META.map((l) => [score(l), l] as const)
    .filter(([sc]) => sc < 9)
    .sort((a, b) => a[0] - b[0])
    .map(([, l]) => l);
}

/** Labels for the "how it sounds" control, per language. */
export function styleOptions(code: string): Array<{ value: LanguageStyle; label: string; hint: string }> {
  const m = languageMeta(code);
  if (!m.indic) return [];
  return [
    { value: "code-mixed", label: m.mixedLabel ?? "Mixed", hint: "How most creators actually talk — English mixed in." },
    { value: "native", label: m.native, hint: `Pure ${m.name}, native script.` },
    { value: "roman", label: "Roman script", hint: `${m.name} written in Latin letters.` },
  ];
}

export function styleLabel(code: string, style?: LanguageStyle | null): string | null {
  if (!style) return null;
  return styleOptions(code).find((o) => o.value === style)?.label ?? null;
}

/** Up to three "also in" suggestions, never the primary language. */
export function suggestMarkets(primary: string, markets?: readonly string[] | null): LanguageMeta[] {
  const pool = (markets && markets.length ? markets : languageMeta(primary).suggests).filter((c) => c !== primary);
  const seen = new Set<string>();
  const out: LanguageMeta[] = [];
  for (const c of pool) {
    if (seen.has(c) || !LANGUAGE_CODES.includes(c)) continue;
    seen.add(c);
    out.push(languageMeta(c));
    if (out.length === 3) break;
  }
  return out;
}

/** Places and languages a brief's audience may name, and the language that
 *  market speaks. Deterministic: the "Reach other markets" goal proposes these
 *  as the brand's markets; the founder edits them in Settings. */
const MARKET_WORDS: readonly [RegExp, string][] = [
  [/\b(mexic\w*|latam|latin america\w*|spain|spanish|argentin\w*|colombia\w*|chile\w*|peru\w*|hispanic|español|spanish-speaking)\b/i, "es"],
  [/\b(brazil\w*|brasil\w*|portugal|portuguese|português)\b/i, "pt-BR"],
  [/\b(indonesia\w*|jakarta|bahasa)\b/i, "id"],
  [/\b(hindi|hinglish|delhi|mumbai|north india\w*)\b/i, "hi"],
  [/\b(bengal\w*|bangla\w*|kolkata|dhaka)\b/i, "bn"],
  [/\b(tamil\w*|chennai)\b/i, "ta"],
  [/\b(telugu|hyderabad|andhra|telangana)\b/i, "te"],
  [/\b(marathi|maharashtra|pune)\b/i, "mr"],
  [/\b(kannada|karnataka|bengaluru|bangalore)\b/i, "kn"],
  [/\b(malayal\w*|kerala)\b/i, "ml"],
  [/\b(gujarat\w*|ahmedabad)\b/i, "gu"],
  [/\b(punjab\w*)\b/i, "pa"],
  [/\b(odia|odisha|oriya)\b/i, "or"],
  [/\b(us|usa|uk|united states|united kingdom|america\w*|canad\w*|australia\w*|english-speaking)\b/i, "en"],
  [/\b(india|indian)\b/i, "hi"],
];

export function marketsFromAudience(audience: readonly string[], primary: string): string[] {
  const text = audience.join(" · ");
  const out: string[] = [];
  for (const [re, code] of MARKET_WORDS) {
    if (code !== primary && !out.includes(code) && re.test(text)) out.push(code);
  }
  return out.slice(0, 3);
}
