// Money and dates as they are written on English paper forms.

export const CURRENCIES = {
  usd: { sym: '$', code: 'USD', one: 'dollar', many: 'dollars', sub1: 'cent', subN: 'cents', and: false },
  gbp: { sym: '£', code: 'GBP', one: 'pound', many: 'pounds', sub1: 'penny', subN: 'pence', and: true },
  eur: { sym: '€', code: 'EUR', one: 'euro', many: 'euros', sub1: 'cent', subN: 'cents', and: true },
  cad: { sym: '$', code: 'CAD', one: 'dollar', many: 'dollars', sub1: 'cent', subN: 'cents', and: false },
  aud: { sym: '$', code: 'AUD', one: 'dollar', many: 'dollars', sub1: 'cent', subN: 'cents', and: true },
  nzd: { sym: '$', code: 'NZD', one: 'dollar', many: 'dollars', sub1: 'cent', subN: 'cents', and: true },
  none: { sym: '', code: '', one: '', many: '', sub1: '', subN: '', and: false },
};

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const round2 = (n) => Math.round(n * 100) / 100;

/** An amount from what someone typed: "$1,234.50" → 1234.5. Empty or unreadable → null. A point is the decimal mark. */
export function parseAmount(text) {
  const clean = String(text ?? '').replace(/[^\d.]/g, '');
  if (!/\d/.test(clean)) return null;
  const [whole, ...rest] = clean.split('.');
  const n = Number(`${whole || 0}.${rest.join('') || 0}`);
  return Number.isFinite(n) && n <= 999999999999 ? round2(n) : null;
}

/** 1234.5 → "$1,234.50" */
export function formatMoney(n, currency = 'usd') {
  const cur = CURRENCIES[currency] || CURRENCIES.usd;
  const cents = Math.round(Math.abs(n) * 100);
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}${cur.sym}${whole}.${String(cents % 100).padStart(2, '0')}`;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const GROUPS = ['', 'thousand', 'million', 'billion'];

const under100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const under1000 = (n, and) => {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (!h) return under100(rest);
  return `${ONES[h]} hundred${rest ? `${and ? ' and ' : ' '}${under100(rest)}` : ''}`;
};

/** 1205 → "one thousand two hundred five"; with `and`, the British way: "one thousand two hundred and five". */
export function numberWords(value, and = false) {
  let n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0 || n > 999999999999) return '';
  if (n === 0) return 'zero';
  const parts = [];
  for (let g = 0; n > 0; g++) {
    const part = n % 1000;
    n = Math.floor(n / 1000);
    if (part) parts.unshift({ part, g });
  }
  return parts.map(({ part, g }, i) => {
    // "one thousand and five": the last group takes "and" when it is under a hundred and something comes before it
    const lead = and && i > 0 && g === 0 && part < 100 ? 'and ' : '';
    return `${lead}${under1000(part, and)}${GROUPS[g] ? ` ${GROUPS[g]}` : ''}`;
  }).join(' ');
}

/** 10000.5 → "Ten thousand dollars and fifty cents". Without a currency: "Ten thousand and 50/100". */
export function amountWords(n, currency = 'usd') {
  if (n == null || !Number.isFinite(n) || n < 0) return '';
  const cur = CURRENCIES[currency] || CURRENCIES.usd;
  const cents = Math.round(n * 100);
  const whole = Math.floor(cents / 100);
  const part = cents % 100;
  const words = numberWords(whole, cur.and);
  const head = words.charAt(0).toUpperCase() + words.slice(1);
  if (!cur.one) return part ? `${head} and ${String(part).padStart(2, '0')}/100` : head;
  return `${head} ${whole === 1 ? cur.one : cur.many}${part ? ` and ${numberWords(part, cur.and)} ${part === 1 ? cur.sub1 : cur.subN}` : ''}`;
}

/** "2027-01-15" → "January 15, 2027" (style mdy) or "15 January 2027" (style dmy); empty → room to write by hand. */
export function dateLong(iso, style = 'mdy', blank = '____________________') {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(iso || '').trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return blank;
  const month = MONTHS[Number(m[2]) - 1];
  return style === 'dmy' ? `${Number(m[3])} ${month} ${Number(m[1])}` : `${month} ${Number(m[3])}, ${Number(m[1])}`;
}
