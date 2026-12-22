// The English paper forms.
import { run } from './docs-core.js?v=41c4e230';
import { DOCS } from './doc-forms-en.js?v=41c4e230';
import { amountWords, formatMoney, parseAmount } from './money-en.js?v=41c4e230';

run(DOCS, {
  textLayer: true,
  read: (text, v) => { const n = parseAmount(text); return n == null ? '' : `${amountWords(n, v.currency)} (${formatMoney(n, v.currency)})`; },
});
