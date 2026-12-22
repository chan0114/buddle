// The Korean paper forms.
import { run } from './docs-core.js?v=41c4e230';
import { DOCS } from './doc-forms.js?v=41c4e230';
import { hangulAmount, parseMoney } from './money.js?v=41c4e230';

run(DOCS, { read: (text) => { const n = parseMoney(text); return n == null ? '' : `${hangulAmount(n)} 원`; } });
