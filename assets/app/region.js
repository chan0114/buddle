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

const US_ZONES = /^(America\/(New_York|Detroit|Kentucky\/|Indiana\/|Indianapolis|Louisville|Chicago|Menominee|North_Dakota\/|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak)|US\/|Pacific\/Honolulu$)/;
const GB_ZONES = /^(Europe\/(London|Belfast)$|GB)/;

/** 'us', 'gb' or '' (somewhere else, or unknown): which country's public holidays a calendar should start with. */
export function countryOf(timeZone, language) {
  if (timeZone) return US_ZONES.test(timeZone) ? 'us' : GB_ZONES.test(timeZone) ? 'gb' : '';
  const m = /-(us|gb)\b/i.exec(String(language || ''));
  return m ? m[1].toLowerCase() : '';
}

/** The same question for the browser the page is open in. */
export function countryHere() {
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* no zone: fall back to the language */ }
  return countryOf(zone, typeof navigator === 'undefined' ? '' : navigator.language);
}

/** The same question for the browser the page is open in. */
export function letterHere() {
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* no zone: fall back to the language */ }
  return usesLetterPaper(zone, typeof navigator === 'undefined' ? '' : navigator.language);
}
