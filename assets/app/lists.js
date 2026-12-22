// Lists a person chose to keep. They are stored in this browser only, and the label and envelope tools share them.

const KEY = 'yomokit-lists-v1';
export const MAX_LISTS = 30;
export const MAX_CHARS = 400000; // about 5,000 addresses: more than that does not belong in a browser's small store

const storeOf = (store) => store || (typeof localStorage === 'undefined' ? null : localStorage);

/** The saved lists, newest first. Anything that is not a list is left out. */
export function readLists(store) {
  try {
    const v = JSON.parse(storeOf(store).getItem(KEY));
    return Array.isArray(v) ? v.filter((l) => l && typeof l.name === 'string' && l.name && typeof l.data === 'string') : [];
  } catch { return []; }
}

/** How many lines of a list hold something. */
export const countRows = (data) => String(data).split('\n').filter((l) => l.trim()).length;

/**
 * Keeps a list under a name; the same name again replaces the earlier one.
 * Returns { ok: true } or { ok: false, reason: 'empty' | 'name' | 'big' | 'many' | 'full' }.
 */
export function saveList(name, data, store, now = Date.now()) {
  const title = String(name || '').trim().slice(0, 40);
  const text = String(data || '');
  if (!text.trim()) return { ok: false, reason: 'empty' };
  if (!title) return { ok: false, reason: 'name' };
  if (text.length > MAX_CHARS) return { ok: false, reason: 'big' };
  const rest = readLists(store).filter((l) => l.name !== title);
  if (rest.length >= MAX_LISTS) return { ok: false, reason: 'many' };
  try {
    storeOf(store).setItem(KEY, JSON.stringify([{ name: title, data: text, at: now }, ...rest]));
    return { ok: true, name: title };
  } catch { return { ok: false, reason: 'full' }; }
}

/** Removes the list with this name. */
export function removeList(name, store) {
  try { storeOf(store).setItem(KEY, JSON.stringify(readLists(store).filter((l) => l.name !== name))); } catch { /* nothing to do */ }
}

/**
 * Wires the "saved lists" block of a tool page.
 * `t` gives the wording, `getData` the list on the page, `setData(text)` puts a saved one back, `toast` reports.
 */
export function wireLists({ $, t, getData, setData, toast }) {
  const box = $('lists-box');
  if (!box) return;
  const ul = $('lists');
  const show = () => {
    const all = readLists();
    $('lists-count').textContent = all.length ? `(${all.length})` : '';
    ul.textContent = '';
    for (const l of all) {
      const li = document.createElement('li');
      const text = document.createElement('span');
      text.className = 'what';
      const name = document.createElement('strong');
      name.textContent = l.name;
      const info = document.createElement('small');
      const when = Number.isFinite(l.at) ? new Date(l.at).toLocaleDateString(document.documentElement.lang || undefined) : '';
      info.textContent = [t('listRows', { n: countRows(l.data) }), when].filter(Boolean).join(' · ');
      text.append(name, info);
      const load = document.createElement('button');
      load.type = 'button';
      load.className = 'btn';
      load.textContent = t('listLoad');
      load.addEventListener('click', () => { setData(l.data); $('list-name').value = l.name; toast(t('listLoaded', { name: l.name })); });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn link';
      del.textContent = t('listDelete');
      // no pop-up: the button asks once more in its own place
      del.addEventListener('click', () => {
        if (del.dataset.sure) { removeList(l.name); show(); toast(t('listDeleted', { name: l.name })); return; }
        del.dataset.sure = '1';
        del.textContent = t('listDeleteSure');
        setTimeout(() => { delete del.dataset.sure; del.textContent = t('listDelete'); }, 4000);
      });
      li.append(text, load, del);
      ul.append(li);
    }
    $('lists-none').hidden = all.length > 0;
  };
  const save = () => {
    const got = saveList($('list-name').value, getData());
    if (got.ok) { show(); toast(t('listSaved', { name: got.name })); return; }
    toast(t({ empty: 'listEmpty', name: 'listNeedName', big: 'listBig', many: 'listMany', full: 'listFull' }[got.reason]));
    if (got.reason === 'name') $('list-name').focus();
  };
  $('list-save').addEventListener('click', save);
  $('list-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  // another tab or the other tool may have saved one meanwhile
  box.addEventListener('toggle', () => { if (box.open) show(); });
  show();
}
