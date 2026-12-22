// Money and dates as they are written on Korean paper forms.

const DIGIT = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL = ['', '십', '백', '천'];
const BIG = ['', '만', '억', '조', '경'];

/** A whole number from what someone typed: "1,200,000원" → 1200000. Empty or unreadable → null. */
export function parseMoney(text) {
  const digits = String(text ?? '').replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** 12345000 → "12,345,000" */
export const commas = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 12345000 → "일천이백삼십사만오천" (the way an amount is spelled out on a contract, every 1 written). */
export function hangulAmount(value) {
  let n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return '';
  if (n === 0) return '영';
  let out = '';
  for (let unit = 0; n > 0; unit++) {
    const part = n % 10000;
    n = Math.floor(n / 10000);
    if (!part) continue;
    let s = '';
    for (let i = 3; i >= 0; i--) {
      const d = Math.floor(part / 10 ** i) % 10;
      if (d) s += DIGIT[d] + SMALL[i];
    }
    out = s + BIG[unit] + out;
  }
  return out;
}

/** "금 일천만 원정 (₩10,000,000)"; an empty amount leaves room to write by hand. */
export const amountLine = (n) => (n == null ? '금                              원정 (₩                    )' : `금 ${hangulAmount(n)} 원정 (₩${commas(n)})`);

/** "2027-01-05" → "2027년 1월 5일"; empty → room to write by hand. */
export function dateText(iso, blank = '        년      월      일') {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(iso || '').trim());
  return m ? `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일` : blank;
}

/** Tax on a line of a quotation. mode: 'add' (10% on top), 'in' (price already includes it), 'none'. */
export function taxOf(amount, mode) {
  if (mode === 'add') return { supply: amount, tax: Math.round(amount * 0.1) };
  if (mode === 'in') { const supply = Math.round(amount / 1.1); return { supply, tax: amount - supply }; }
  return { supply: amount, tax: 0 };
}
