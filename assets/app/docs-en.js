// The English paper forms.
import { run } from './docs-core.js?v=ea27baa3';
import { DOCS } from './doc-forms-en.js?v=ea27baa3';
import { amountWords, formatMoney, parseAmount } from './money-en.js?v=ea27baa3';

run(DOCS, {
  textLayer: true,
  read: (text, v) => { const n = parseAmount(text); return n == null ? '' : `${amountWords(n, v.currency)} (${formatMoney(n, v.currency)})`; },
});
