// Which paper a visitor most likely has in the printer, so the English pages can start with a sheet that fits.

const LETTER_LANGS = /^(en|es|fr)-(us|ca|mx)\b/i;

/**
 * True where US Letter is the everyday paper: the United States, Canada and their neighbours.
 * Everywhere else gets A4. The time zone says where the computer is; the language is used when no zone is known.
 */
export function usesLetterPaper(timeZone, language) {
  if (timeZone) return /^(America\/|US\/|Canada\/|Pacific\/Honolulu$)/.test(timeZone);
  const lang = String(language || '');
  if (!/-/.test(lang)) return true; // nothing to go by: keep the page's own default
  return LETTER_LANGS.test(lang);
}

/** The same question for the browser the page is open in. */
export function letterHere() {
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* no zone: fall back to the language */ }
  return usesLetterPaper(zone, typeof navigator === 'undefined' ? '' : navigator.language);
}
