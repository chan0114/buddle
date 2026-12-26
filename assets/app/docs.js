// The Korean paper forms.
import { run } from './docs-core.js?v=ea27baa3';
import { DOCS } from './doc-forms.js?v=ea27baa3';
import { hangulAmount, parseMoney } from './money.js?v=ea27baa3';

run(DOCS, { read: (text) => { const n = parseMoney(text); return n == null ? '' : `${hangulAmount(n)} 원`; } });
