const LIGATURES: Record<string, string> = {
  "\uFB00": "ff",
  "\uFB01": "fi",
  "\uFB02": "fl",
  "\uFB03": "ffi",
  "\uFB04": "ffl",
  "\uFB05": "st",
  "\uFB06": "st",
};

function stripControlCharacters(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || (code >= 32 && code !== 127)) out += ch;
  }
  return out;
}

/** Cleans extracted text: unicode form, ligatures, invisible characters and whitespace. */
export function normalizeText(raw: string): string {
  let text = raw.normalize("NFC").replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c] ?? c);
  text = text
    .replace(/\u00ad/g, "") // soft hyphen
    .replace(/[\u200b-\u200d\u2060\uFEFF]/g, "") // zero-width characters and BOM
    .replace(/[\u00a0\u2007\u202f]/g, " ") // non-breaking spaces
    .replace(/\r\n?/g, "\n");
  text = stripControlCharacters(text)
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

/** Joins words that a line break split with a hyphen ("exam-\nple" becomes "example"). */
export function dehyphenate(text: string): string {
  return text.replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2");
}
