// Settings carried in a link, so a bookmark, another program or an AI assistant can open the tool
// already set up. Content (the list itself) belongs in the part after "#": browsers never send that
// part to a server, so the list still stays on the visitor's device.

const norm = (s) => String(s).toLowerCase().replace(/[\s_®]+/g, '').replace(/×/g, 'x');

/** Finds a sheet by its id, product number or an equivalent product number. Returns the id or null. */
export function resolveSheet(value, catalog) {
  if (!value) return null;
  const v = norm(value);
  const byId = catalog.find((l) => norm(l.id) === v);
  if (byId) return byId.id;
  const bare = v.replace(/^(avery|formtec|폼텍|zweckform)-?/, '');
  const hit = catalog.find((l) => norm(l.code) === bare)
    || catalog.find((l) => (l.aliases || []).some((a) => norm(a) === bare))
    || catalog.find((l) => (l.aliases || []).some((a) => norm(a).replace(/^[a-z-]+/, '') === bare));
  return hit ? hit.id : null;
}

/** Reads settings from the query string and the fragment; the fragment wins. Keys are lower-cased. */
export function parseLink(search, hash) {
  const out = {};
  for (const src of [search, hash]) {
    const params = new URLSearchParams(String(src || '').replace(/^[?#]/, ''));
    for (const [k, v] of params) out[k.toLowerCase()] = v;
  }
  return out;
}

/** Builds a link that reopens the tool with the given settings. Empty values are left out. */
export function buildLink(base, settings) {
  const parts = [];
  for (const [k, v] of Object.entries(settings)) {
    if (v === '' || v == null || v === false) continue;
    parts.push(`${k}=${encodeURIComponent(v === true ? '1' : v)}`);
  }
  return parts.length ? `${base}#${parts.join('&')}` : base;
}
