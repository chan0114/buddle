// The paper forms (English): what to ask for each one and how the page is set.
// Used by the site builder (to write the form) and by the tool (to draw the page), so it must not touch the page itself.
// `v._dates` is 'mdy' (January 15, 2027) or 'dmy' (15 January 2027); day-first also switches to British spelling.
import { CURRENCIES, amountWords, dateLong, formatMoney, parseAmount } from './money-en.js?v=41c4e230';

const s = (x) => String(x ?? '').trim();
const linesOf = (x) => s(x).split('\n').map((l) => l.trim()).filter(Boolean);
const blank = (n = 24) => '_'.repeat(n);
const H = (text, more = {}) => ({ text, head: true, ...more });
/** A cell without a border, for setting text in columns. */
const O = (text, more = {}) => ({ text, open: true, valign: 'top', ...more });
const day = (v, iso, room = 20) => dateLong(iso, v._dates, blank(room));
const british = (v) => v._dates === 'dmy';
const filled = (list, cols) => (list || []).filter((r) => cols.some((c) => s(r[c])));
const round2 = (n) => Math.round(n * 100) / 100;
const FAINT = '#9aa0a8';
const OPEN = { pad: 0, minH: 0, lead: 1.45 };

const CURRENCY_FIELD = { id: 'currency', label: 'Currency', type: 'select', options: [['usd', 'US dollar ($)'], ['gbp', 'Pound sterling (£)'], ['eur', 'Euro (€)'], ['cad', 'Canadian dollar ($)'], ['aud', 'Australian dollar ($)'], ['nzd', 'New Zealand dollar ($)'], ['none', 'Other (no symbol)']] };

/** The signature lines of two people side by side. */
const signatures = (left, right, v) => ({ t: 'table', cols: [47, 6, 47], size: 11, ...OPEN, lead: 2, rows: [
  [O(left.role, { bold: true }), O(''), O(right.role, { bold: true })],
  [O(`Signature: ${blank(22)}`), O(''), O(`Signature: ${blank(22)}`)],
  [O(`Name: ${s(left.name) || blank(26)}`), O(''), O(`Name: ${s(right.name) || blank(26)}`)],
  [O(`Date: ${blank(27)}`), O(''), O(`Date: ${blank(27)}`)],
] });

// ---------- quote and invoice share one layout ----------

function billForm(kind) {
  const invoice = kind === 'invoice';
  return [
    { title: 'Your business', fields: [
      { id: 's_name', label: 'Business or your name', auto: 'organization' },
      { id: 's_addr', label: 'Address', type: 'area' },
      { id: 's_contact', label: 'Email or phone', half: true },
      { id: 's_tax', label: 'Tax number (optional)', ph: 'VAT, GST or EIN number', half: true },
    ] },
    { title: invoice ? 'Who you are billing' : 'Who the quote is for', fields: [
      { id: 'c_name', label: 'Customer name' },
      { id: 'c_addr', label: 'Customer address', type: 'area' },
      { id: 'number', label: invoice ? 'Invoice number' : 'Quote number', ph: invoice ? 'INV-1001' : 'Q-1001', half: true, hint: invoice ? 'Give every invoice its own number.' : '' },
      { id: 'date', label: invoice ? 'Invoice date' : 'Quote date', type: 'date', def: 'today', half: true },
      ...(invoice
        ? [{ id: 'supply', label: 'Supply date (optional)', type: 'date', half: true }, { id: 'due', label: 'Payment due', type: 'date', half: true }]
        : [{ id: 'valid', label: 'Valid until', type: 'date' }]),
    ] },
    { title: 'What you are charging for', fields: [
      CURRENCY_FIELD,
      { id: 'items', type: 'rows', label: 'Items', start: 3, max: 40, add: 'Add an item', cols: [
        { id: 'desc', label: 'Description', wide: true },
        { id: 'qty', label: 'Quantity', mode: 'decimal' },
        { id: 'price', label: 'Unit price', mode: 'decimal' },
      ] },
      { id: 'taxname', label: 'Tax name (optional)', ph: 'Sales tax, VAT or GST', half: true },
      { id: 'taxrate', label: 'Tax rate (%)', type: 'rate', ph: '0', half: true },
      { id: 'taxmode', label: 'The prices above', type: 'select', options: [['add', 'do not include the tax (add it on top)'], ['in', 'already include the tax']], hint: 'Leave the rate empty if you do not charge tax.' },
      ...(invoice ? [{ id: 'pay', label: 'How to pay', type: 'area', ph: 'Bank transfer to: account name, bank, account number' }] : []),
      { id: 'note', label: invoice ? 'Notes (optional)' : 'Terms and notes (optional)', type: 'area', ph: invoice ? 'Thank you for your business.' : '50% deposit to start. Work begins within two weeks of acceptance.' },
    ] },
  ];
}

function billBlocks(kind, v) {
  const invoice = kind === 'invoice';
  const cur = CURRENCIES[v.currency] || CURRENCIES.usd;
  const money = (n) => formatMoney(n, v.currency);
  const items = filled(v.items, ['desc', 'qty', 'price']);
  let sum = 0;
  const rows = items.map((r) => {
    const typed = Number(s(r.qty).replace(/[^\d.]/g, ''));
    const qty = s(r.qty) === '' ? 1 : typed;
    const price = parseAmount(r.price);
    const amount = price != null && Number.isFinite(qty) && qty > 0 ? round2(qty * price) : null;
    if (amount != null) sum = round2(sum + amount);
    return [s(r.desc), { text: s(r.qty), align: 'center' }, { text: price == null ? '' : money(price), align: 'right' }, { text: amount == null ? '' : money(amount), align: 'right' }];
  });
  while (rows.length < 6) rows.push(['', '', '', '']);
  const any = items.length > 0 && sum > 0;
  const rate = Number(s(v.taxrate));
  const taxed = s(v.taxrate) !== '' && rate > 0;
  const included = taxed && v.taxmode === 'in';
  const tax = !taxed ? 0 : included ? round2(sum - sum / (1 + rate / 100)) : round2((sum * rate) / 100);
  const net = included ? round2(sum - tax) : sum;
  const total = taxed && !included ? round2(sum + tax) : sum;
  const taxName = s(v.taxname) || 'Tax';
  const show = (n) => (any ? money(n) : '');
  const label = (text, bold = false) => ({ text, cs: 3, align: 'right', bold });
  const sender = [...linesOf(v.s_addr), s(v.s_contact), s(v.s_tax)].filter(Boolean);
  const meta = [
    `${invoice ? 'Invoice' : 'Quote'} no. ${s(v.number) || blank(12)}`,
    `Date: ${day(v, v.date, 14)}`,
    ...(invoice ? [...(s(v.supply) ? [`Date of supply: ${day(v, v.supply, 14)}`] : []), `Payment due: ${day(v, v.due, 14)}`] : [`Valid until: ${day(v, v.valid, 14)}`]),
  ];
  const customer = [s(v.c_name), ...linesOf(v.c_addr)].filter(Boolean);
  return [
    { t: 'table', cols: [58, 42], ...OPEN, size: 10.5, rows: [
      [O(s(v.s_name) || blank(26), { bold: true, size: 15 }), O(invoice ? 'INVOICE' : 'QUOTE', { bold: true, size: 22, align: 'right' })],
      [O(sender.length ? sender.join('\n') : `${blank(34)}\n${blank(34)}`), O(meta.join('\n'), { align: 'right' })],
    ], after: 18 },
    { t: 'p', size: 9.5, bold: true, color: '#555b66', after: 0, text: invoice ? 'BILL TO' : 'QUOTE FOR' },
    { t: 'p', size: 11, lead: 1.45, after: 14, text: customer.length ? customer.join('\n') : `${blank(34)}\n${blank(34)}` },
    { t: 'table', cols: [52, 10, 18, 20], size: 10.5, minH: 24, rows: [
      [H('Description'), H('Qty'), H('Unit price'), H('Amount')],
      ...rows,
      ...(taxed
        ? [[label(included ? 'Subtotal (before tax)' : 'Subtotal'), { text: show(net), align: 'right' }], [label(`${taxName} (${s(v.taxrate)}%)${included ? ', included' : ''}`), { text: show(tax), align: 'right' }]]
        : []),
      [label(`Total${cur.code ? ` (${cur.code})` : ''}`, true), { text: show(total), align: 'right', bold: true }],
    ], after: 14 },
    ...(invoice ? [{ t: 'table', cols: [18, 82], size: 10.5, rows: [[H('How to pay'), { text: s(v.pay), minH: 44, valign: 'top' }]], after: 8 }] : []),
    { t: 'table', cols: [18, 82], size: 10.5, rows: [[H(invoice ? 'Notes' : 'Terms'), { text: s(v.note), minH: 44, valign: 'top' }]] },
    ...(invoice ? [] : [{ t: 'p', size: 10.5, before: 26, text: `Accepted by (name and signature): ${blank(30)}     Date: ${blank(16)}` }]),
  ];
}

const BILL_SAMPLE = { s_name: 'Maple Street Design', s_addr: '12 Maple Street\nSpringfield', s_contact: 'hello@example.com', c_name: 'Riverside Bakery', c_addr: '48 River Road\nSpringfield', date: '2027-01-15', currency: 'usd',
  items: [{ desc: 'Logo design', qty: '1', price: '450' }, { desc: 'Menu layout (per page)', qty: '4', price: '60' }, { desc: 'Printed menus', qty: '200', price: '0.85' }], taxname: 'Sales tax', taxrate: '8', taxmode: 'add' };

export const DOCS = {
  resume: {
    file: 'resume',
    margin: 54,
    form: [
      { title: 'About you', fields: [
        { id: 'name', label: 'Full name', half: true, auto: 'name' },
        { id: 'headline', label: 'Headline (optional)', ph: 'Sales Manager', half: true },
        { id: 'email', label: 'Email', type: 'email', half: true, auto: 'email' },
        { id: 'tel', label: 'Phone', type: 'tel', half: true, auto: 'tel' },
        { id: 'place', label: 'City and state or country', ph: 'Austin, TX', half: true },
        { id: 'link', label: 'Link (optional)', ph: 'linkedin.com/in/yourname', half: true },
        { id: 'summary', label: 'Summary (optional)', type: 'area', ph: 'Two or three lines: what you do, your best results, what you are looking for.' },
      ] },
      { title: 'Experience', fields: [
        { id: 'jobs', type: 'rows', label: 'Experience', start: 2, max: 15, add: 'Add a job', cols: [
          { id: 'role', label: 'Job title', wide: true },
          { id: 'company', label: 'Employer', wide: true },
          { id: 'period', label: 'Dates', ph: 'Mar 2021 – Present' },
          { id: 'where', label: 'Location', ph: 'Austin, TX' },
          { id: 'points', label: 'What you did and achieved (put ; between points)', wide: true, ph: 'Grew repeat orders by 32%; Trained four new hires' },
        ] },
      ] },
      { title: 'Education', fields: [
        { id: 'edu', type: 'rows', label: 'Education', start: 1, max: 8, add: 'Add a school', cols: [
          { id: 'degree', label: 'Degree or course', wide: true, ph: 'B.A. in Economics' },
          { id: 'school', label: 'School', wide: true },
          { id: 'period', label: 'Dates', ph: '2015 – 2019' },
          { id: 'note', label: 'Grade or honours (optional)' },
        ] },
      ] },
      { title: 'Skills and more', fields: [
        { id: 'skills', label: 'Skills', type: 'area', ph: 'Account management, Salesforce, Excel, Spanish (fluent)' },
        { id: 'more', label: 'Certifications, languages, awards (optional)', type: 'area', ph: 'One per line', hint: 'Start with the newest job and the newest school. One page is enough for most people.' },
      ] },
    ],
    sample: { name: 'Jordan Lee', headline: 'Sales Manager', email: 'jordan.lee@example.com', tel: '(555) 010-0199', place: 'Austin, TX', link: 'linkedin.com/in/example',
      summary: 'Sales manager with eight years in wholesale food distribution. Grew a regional account base by a third and built a team of six. Looking for a regional sales role.',
      jobs: [
        { role: 'Sales Manager', company: 'Yomo Trading', period: 'Mar 2021 – Present', where: 'Austin, TX', points: 'Grew repeat orders by 32% in two years; Hired and trained a team of six; Introduced a weekly pipeline review that cut quote time from three days to one' },
        { role: 'Account Executive', company: 'Riverside Foods', period: 'Jun 2018 – Feb 2021', where: 'Dallas, TX', points: 'Managed 45 restaurant accounts; Won 18 new accounts in the first year' },
      ],
      edu: [{ degree: 'B.A. in Economics', school: 'State University', period: '2014 – 2018', note: '' }],
      skills: 'Account management, negotiation, Salesforce, Excel, Spanish (fluent)', more: 'Certified Sales Professional, 2022\nVolunteer treasurer, Springfield Food Bank' },
    blocks: (v) => {
      const contact = [s(v.email), s(v.tel), s(v.place), s(v.link)].filter(Boolean).join('   |   ');
      const jobs = filled(v.jobs, ['role', 'company', 'period', 'where', 'points']);
      const edu = filled(v.edu, ['degree', 'school', 'period', 'note']);
      const more = linesOf(v.more);
      if (!s(v.name) && !s(v.headline) && !contact && !s(v.summary) && !jobs.length && !edu.length && !s(v.skills) && !more.length) {
        return [
          { t: 'p', align: 'center', size: 24, bold: true, lead: 1.35, after: 2, color: FAINT, text: 'Your Name' },
          { t: 'p', align: 'center', size: 10.5, color: FAINT, text: 'email   |   phone   |   city' },
          { t: 'rule', h: 14, w: 0.8 },
          { t: 'p', size: 11, color: FAINT, text: 'Fill in the form and your résumé appears here. “Fill with an example” shows how a finished one looks.' },
        ];
      }
      const entry = (head, right, sub, points) => ({ t: 'group', blocks: [
        { t: 'table', cols: [72, 28], ...OPEN, size: 11, rows: [[O(head, { bold: true }), O(right, { align: 'right', size: 10.5 })]] },
        sub ? { t: 'p', size: 10.5, lead: 1.45, after: 2, text: sub } : null,
        points.length ? { t: 'table', cols: [3.5, 96.5], ...OPEN, size: 10.5, rows: points.map((p) => [O('•'), O(p)]) } : null,
        { t: 'gap', h: 8 },
      ].filter(Boolean) });
      // a heading stays with the first thing under it, so it is never left alone at the foot of a page
      const section = (title, [first, ...rest]) => [{ t: 'group', blocks: [{ t: 'h', text: title, size: 10.5, before: 10, after: 0 }, { t: 'rule', h: 9, w: 0.8 }, first] }, ...rest];
      return [
        { t: 'p', align: 'center', size: 24, bold: true, lead: 1.35, after: 0, text: s(v.name) || ' ' },
        s(v.headline) ? { t: 'p', align: 'center', size: 12, after: 2, lead: 1.5, text: s(v.headline) } : null,
        contact ? { t: 'p', align: 'center', size: 10.5, after: 2, text: contact } : null,
        ...(s(v.summary) ? section('SUMMARY', [{ t: 'p', size: 10.5, lead: 1.5, text: s(v.summary) }]) : []),
        ...(jobs.length ? section('EXPERIENCE', jobs.map((j) => entry(s(j.role) || s(j.company), s(j.period), (s(j.role) ? [s(j.company), s(j.where)] : [s(j.where)]).filter(Boolean).join(', '), s(j.points).split(';').map((p) => p.trim()).filter(Boolean)))) : []),
        ...(edu.length ? section('EDUCATION', edu.map((e) => entry(s(e.degree) || s(e.school), s(e.period), (s(e.degree) ? [s(e.school), s(e.note)] : [s(e.note)]).filter(Boolean).join(', '), []))) : []),
        ...(s(v.skills) ? section('SKILLS', [{ t: 'p', size: 10.5, lead: 1.5, text: s(v.skills) }]) : []),
        ...(more.length ? section('ADDITIONAL', [{ t: 'table', cols: [3.5, 96.5], ...OPEN, size: 10.5, rows: more.map((p) => [O('•'), O(p)]) }]) : []),
      ];
    },
  },

  resign: {
    file: 'resignation-letter',
    margin: 72,
    form: [
      { title: 'You', fields: [
        { id: 'name', label: 'Your name', auto: 'name' },
        { id: 'addr', label: 'Your address (optional)', type: 'area' },
        { id: 'contact', label: 'Phone or email (optional)' },
      ] },
      { title: 'Your employer', fields: [
        { id: 'manager', label: 'Manager’s name', ph: 'Jordan Lee', half: true },
        { id: 'mtitle', label: 'Their job title (optional)', half: true },
        { id: 'company', label: 'Company' },
        { id: 'caddr', label: 'Company address (optional)', type: 'area' },
      ] },
      { title: 'Your notice', fields: [
        { id: 'position', label: 'Your job title', ph: 'Sales Associate' },
        { id: 'date', label: 'Date of the letter', type: 'date', def: 'today', half: true },
        { id: 'last', label: 'Your last day of work', type: 'date', half: true, hint: 'Count the notice period in your contract from the date you hand the letter in.' },
        { id: 'thanks', label: 'Closing paragraph (optional)', type: 'area', def: 'Thank you for the opportunities and support during my time here. I will do everything I can to hand over my work before I leave.' },
        { id: 'closing', label: 'Sign-off', type: 'select', options: [['Sincerely,', 'Sincerely,'], ['Yours sincerely,', 'Yours sincerely,'], ['Kind regards,', 'Kind regards,'], ['Best regards,', 'Best regards,']] },
      ] },
    ],
    sample: { name: 'Sam Carter', addr: '27 Oak Avenue\nSpringfield', contact: 'sam.carter@example.com', manager: 'Jordan Lee', mtitle: 'Sales Director', company: 'Yomo Trading', caddr: '100 Market Street\nSpringfield', position: 'Sales Associate', date: '2027-01-15', last: '2027-01-29', closing: 'Sincerely,' },
    blocks: (v) => {
      const P = (text, more = {}) => ({ t: 'p', size: 11.5, lead: 1.6, after: 0, text, ...more });
      const gap = (h) => ({ t: 'gap', h });
      const from = [s(v.name), ...linesOf(v.addr), s(v.contact)].filter(Boolean);
      const to = [s(v.manager), s(v.mtitle), s(v.company), ...linesOf(v.caddr)].filter(Boolean);
      return [
        P(from.length ? from.join('\n') : `${blank(30)}\n${blank(30)}`),
        gap(18),
        P(day(v, v.date)),
        gap(18),
        P(to.length ? to.join('\n') : `${blank(30)}\n${blank(30)}`),
        gap(24),
        P(`Dear ${s(v.manager) || blank(20)},`),
        gap(12),
        P('Notice of resignation', { bold: true }),
        gap(12),
        P(`Please accept this letter as formal notice of my resignation from my position as ${s(v.position) || blank(20)} at ${s(v.company) || blank(20)}. My last day of work will be ${day(v, v.last)}.`),
        gap(12),
        ...(s(v.thanks) ? [P(s(v.thanks)), gap(12)] : []),
        { t: 'group', blocks: [gap(6), P(v.closing || 'Sincerely,'), gap(48), P(s(v.name) || blank(26))] },
      ];
    },
  },

  invoice: {
    file: 'invoice',
    form: billForm('invoice'),
    sample: { ...BILL_SAMPLE, number: 'INV-1001', due: '2027-02-14', pay: 'Bank transfer to Maple Street Design\nPlease quote the invoice number.', note: 'Thank you for your business.' },
    blocks: (v) => billBlocks('invoice', v),
  },

  quote: {
    file: 'quote',
    form: billForm('quote'),
    sample: { ...BILL_SAMPLE, number: 'Q-1001', valid: '2027-02-14', note: '50% deposit to start. Work begins within two weeks of acceptance.' },
    blocks: (v) => billBlocks('quote', v),
  },

  loan: {
    file: 'loan-agreement',
    margin: 60,
    form: [
      { title: 'The loan', fields: [
        CURRENCY_FIELD,
        { id: 'amount', label: 'Amount lent', type: 'money', decimal: true, ph: '5,000' },
        { id: 'lent', label: 'Date of the loan', type: 'date', def: 'today', half: true },
        { id: 'due', label: 'Repay in full by', type: 'date', half: true },
        { id: 'plan', label: 'Instalments (optional)', ph: '250 on the first day of each month' },
        { id: 'rate', label: 'Interest (% per year)', type: 'rate', ph: '0', hint: 'Enter 0 for no interest. Limits on interest differ from place to place, so check the rule where you live.' },
        { id: 'method', label: 'How it will be repaid', def: 'By bank transfer to the lender’s account.' },
        { id: 'late', label: 'If a payment is late (optional)', ph: 'What the two of you have agreed' },
        { id: 'law', label: 'Whose law applies (optional)', ph: 'State of Ohio, or England and Wales' },
        { id: 'extra', label: 'Other terms (optional)', type: 'area', ph: 'The borrower may repay early without a charge.' },
        { id: 'witness', label: 'Line for a witness', type: 'select', options: [['no', 'No'], ['yes', 'Yes, add one']] },
      ] },
      { title: 'Lender (the person lending the money)', fields: [
        { id: 'c_name', label: 'Lender’s full name' },
        { id: 'c_addr', label: 'Address' },
        { id: 'c_contact', label: 'Phone or email' },
      ] },
      { title: 'Borrower (the person receiving the money)', fields: [
        { id: 'd_name', label: 'Borrower’s full name' },
        { id: 'd_addr', label: 'Address' },
        { id: 'd_contact', label: 'Phone or email' },
        { id: 'date', label: 'Date of this agreement', type: 'date', def: 'today' },
      ] },
    ],
    sample: { currency: 'usd', amount: '5000', lent: '2027-01-15', due: '2028-01-14', plan: '$250 on the first day of each month, with the rest on the final date', rate: '3', method: 'By bank transfer to the lender’s account.', extra: 'The borrower may repay early without a charge.', witness: 'no',
      c_name: 'Alex Morgan', c_addr: '27 Oak Avenue, Springfield', c_contact: 'alex.morgan@example.com', d_name: 'Sam Carter', d_addr: '9 Hill Lane, Springfield', d_contact: 'sam.carter@example.com', date: '2027-01-15' },
    blocks: (v) => {
      const amount = parseAmount(v.amount);
      const rate = s(v.rate);
      const party = (p) => [s(v[`${p}_name`]), s(v[`${p}_addr`]), s(v[`${p}_contact`])].filter(Boolean).join('\n');
      const terms = [
        [H('Amount'), amount == null ? `${blank(40)} (${blank(12)})` : `${amountWords(amount, v.currency)} (${formatMoney(amount, v.currency)})`],
        [H('Date of the loan'), day(v, v.lent)],
        [H('Interest'), rate === '' ? `${blank(6)} % per year` : Number(rate) === 0 ? 'None. This loan is interest-free.' : `${rate}% per year, simple interest, on the amount still owed.`],
        [H('Repayment'), [`In full by ${day(v, v.due)}.`, s(v.plan) ? `Instalments: ${s(v.plan)}` : ''].filter(Boolean).join('\n')],
        [H('How it is repaid'), s(v.method)],
        ...(s(v.late) ? [[H('Late payment'), s(v.late)]] : []),
        ...(s(v.law) ? [[H('Governing law'), `This agreement is governed by the law of ${s(v.law)}.`]] : []),
        [H('Other terms'), { text: s(v.extra), minH: 34, valign: 'top' }],
      ];
      return [
        { t: 'title', text: 'Loan Agreement', size: 24, after: 10 },
        { t: 'p', size: 11, text: `This agreement is made on ${day(v, v.date)} between the lender and the borrower named below.` },
        { t: 'table', cols: [22, 78], size: 10.5, minH: 26, rows: [
          [H('Lender'), { text: party('c'), minH: 46, valign: 'top' }],
          [H('Borrower'), { text: party('d'), minH: 46, valign: 'top' }],
        ], after: 6 },
        { t: 'h', text: 'Terms' },
        { t: 'table', cols: [22, 78], size: 10.5, minH: 26, rows: terms, after: 12 },
        { t: 'p', size: 11, text: 'The lender agrees to lend the amount above to the borrower, and the borrower promises to repay it on these terms. Each of us has read this agreement and keeps a signed copy.' },
        { t: 'group', blocks: [
          { t: 'gap', h: 14 },
          signatures({ role: 'Lender', name: v.c_name }, { role: 'Borrower', name: v.d_name }, v),
          ...(v.witness === 'yes' ? [{ t: 'gap', h: 12 }, { t: 'p', size: 11, lead: 2, text: `Witness\nSignature: ${blank(22)}     Name: ${blank(26)}     Date: ${blank(14)}` }] : []),
        ] },
      ];
    },
  },

  auth: {
    file: 'authorization-letter',
    margin: 66,
    form: [
      { title: 'You (the person giving permission)', fields: [
        { id: 'p_name', label: 'Your full name', auto: 'name' },
        { id: 'p_addr', label: 'Your address', type: 'area' },
        { id: 'p_contact', label: 'Phone or email', half: true },
        { id: 'p_id', label: 'Your ID document (optional)', ph: 'Passport, number …', half: true },
      ] },
      { title: 'The person acting for you', fields: [
        { id: 'a_name', label: 'Their full name' },
        { id: 'a_rel', label: 'Who they are to you (optional)', ph: 'my sister, my colleague', half: true },
        { id: 'a_id', label: 'Their ID document (optional)', ph: 'Driving licence, number …', half: true },
      ] },
      { title: 'What they may do', fields: [
        { id: 'to', label: 'Who the letter is for', ph: 'Riverside Bank, Main Street branch', hint: 'Leave empty for “To whom it may concern”.' },
        { id: 'task', label: 'What they may do for you', type: 'area', ph: 'Collect my replacement bank card and sign for it.', hint: 'Be specific. One clear task is safer than “all matters”.' },
        { id: 'from', label: 'Valid from', type: 'date', def: 'today', half: true },
        { id: 'until', label: 'Valid until', type: 'date', half: true },
        { id: 'attach', label: 'Enclosed (optional)', ph: 'A copy of my passport' },
        { id: 'date', label: 'Date of the letter', type: 'date', def: 'today' },
      ] },
    ],
    sample: { p_name: 'Alex Morgan', p_addr: '27 Oak Avenue\nSpringfield', p_contact: 'alex.morgan@example.com', a_name: 'Sam Carter', a_rel: 'my brother', to: 'Riverside Bank, Main Street branch', task: 'Collect my replacement bank card and sign for it.', from: '2027-01-15', until: '2027-01-29', attach: 'A copy of my passport', date: '2027-01-15' },
    blocks: (v) => {
      const z = british(v);
      const verb = z ? 'authorise' : 'authorize';
      const noun = z ? 'authorisation' : 'authorization';
      const P = (text, more = {}) => ({ t: 'p', size: 11.5, lead: 1.6, after: 0, text, ...more });
      const gap = (h) => ({ t: 'gap', h });
      const me = s(v.p_name) || blank(26);
      const them = s(v.a_name) || blank(26);
      const addr = linesOf(v.p_addr).join(', ');
      const ids = [...(s(v.p_id) ? [[H('My ID document'), s(v.p_id)]] : []), ...(s(v.a_id) ? [[H('Their ID document'), s(v.a_id)]] : [])];
      return [
        { t: 'title', text: z ? 'Letter of Authorisation' : 'Letter of Authorization', size: 22, after: 14 },
        P(`Date: ${day(v, v.date)}`),
        ...(s(v.to) ? [P(`To: ${s(v.to)}`)] : []),
        gap(16),
        P(s(v.to) ? 'Dear Sir or Madam,' : 'To whom it may concern,'),
        gap(10),
        P(`I, ${me}${addr ? `, of ${addr},` : ','} ${verb} ${them}${s(v.a_rel) ? ` (${s(v.a_rel)})` : ''} to act on my behalf for the following:`),
        gap(8),
        { t: 'table', cols: [1], size: 11.5, rows: [[{ text: s(v.task), minH: 96, valign: 'top' }]] },
        gap(10),
        P(`This ${noun} is valid from ${day(v, v.from)} until ${day(v, v.until)}.`),
        gap(8),
        P(`${them} will show their own identification when acting under this letter.`),
        ...(ids.length ? [gap(10), { t: 'table', cols: [30, 70], size: 10.5, minH: 26, rows: ids }] : []),
        ...(s(v.attach) ? [gap(10), P(`Enclosed: ${s(v.attach)}`)] : []),
        { t: 'group', blocks: [
          gap(30),
          P(`Signature: ${blank(30)}`, { lead: 2 }),
          P(`Name: ${me}`, { lead: 2 }),
          P(`Contact: ${s(v.p_contact) || blank(30)}`, { lead: 2 }),
        ] },
      ];
    },
  },
};
