// What was typed stays on the page when the visitor switches language: it is handed to the next page
// inside the browser (session storage) and removed again as soon as that page has read it.

const KEY = 'yomokit-carry';

/** Before the language link is followed, keeps what `collect()` returns (or nothing when it returns null). */
export function carryOnLanguageSwitch(tool, collect) {
  for (const a of document.querySelectorAll('.lang a, #lang-hint a')) {
    a.addEventListener('click', () => {
      try {
        const kept = collect();
        if (kept) sessionStorage.setItem(KEY, JSON.stringify({ tool, at: Date.now(), ...kept }));
        else sessionStorage.removeItem(KEY);
      } catch { /* storage unavailable or full: the list is simply not carried over */ }
    });
  }
}

/** What the page before left for this tool, once; null when there is nothing or it is not fresh. */
export function takeCarried(tool) {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const kept = JSON.parse(raw);
    return kept && kept.tool === tool && Date.now() - kept.at < 5 * 60 * 1000 ? kept : null;
  } catch { return null; }
}
