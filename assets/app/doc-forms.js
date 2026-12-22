// The paper forms (Korean): what to ask for each one and how the page is set.
// Used by the site builder (to write the form) and by the tool (to draw the page), so it must not touch the page itself.
import { amountLine, commas, dateText, hangulAmount, parseMoney, taxOf } from './money.js?v=bce65ec4';

const s = (x) => String(x ?? '').trim();
const H = (text, more = {}) => ({ text, head: true, ...more });
const rowsOf = (list, cols, least) => {
  const filled = (list || []).filter((r) => cols.some((c) => s(r[c])));
  const out = filled.map((r) => cols.map((c) => s(r[c])));
  while (out.length < least) out.push(cols.map(() => ''));
  return out;
};
const person = (v, p) => [
  [H('성명'), s(v[`${p}_name`]), H('생년월일'), s(v[`${p}_birth`]) ? dateText(v[`${p}_birth`], s(v[`${p}_birth`])) : ''],
  [H('주소'), { text: s(v[`${p}_addr`]), cs: 3 }],
];
const signLine = (role, name) => ({ t: 'p', align: 'right', size: 12, text: `${role}:  ${s(name) || '                    '}  (서명 또는 인)`, after: 10 });
const PERSON_COLS = [16, 34, 16, 34];

const personFields = (p, who) => [
  { id: `${p}_name`, label: `${who} 성명`, half: true, auto: 'off' },
  { id: `${p}_birth`, label: '생년월일', type: 'date', half: true },
  { id: `${p}_addr`, label: '주소', auto: 'off' },
  { id: `${p}_tel`, label: '연락처', type: 'tel', ph: '010-0000-0000' },
];

export const DOCS = {
  resign: {
    file: '사직서',
    form: [
      { title: '누가 내나요', fields: [
        { id: 'dept', label: '소속 (부서)', ph: '영업부', half: true },
        { id: 'position', label: '직위', ph: '대리', half: true },
        { id: 'name', label: '성명', half: true, auto: 'off' },
        { id: 'joined', label: '입사일', type: 'date', half: true },
      ] },
      { title: '언제, 왜 그만두나요', fields: [
        { id: 'leave', label: '퇴직 희망일', type: 'date', hint: '마지막으로 근무하는 날의 다음 날을 적는 회사가 많습니다. 회사 규정을 확인하세요.' },
        { id: 'reason', label: '사직 사유', type: 'area', def: '일신상의 사유', hint: '자세히 적지 않아도 됩니다. 보통 “일신상의 사유”라고 씁니다.' },
        { id: 'date', label: '제출일', type: 'date', def: 'today', half: true },
        { id: 'to', label: '받는 사람', ph: '주식회사 ○○ 대표이사', half: true },
      ] },
    ],
    sample: { dept: '영업부', position: '대리', name: '홍길동', joined: '2021-03-02', leave: '2027-02-28', reason: '일신상의 사유', to: '주식회사 요모 대표이사' },
    blocks: (v) => [
      { t: 'gap', h: 30 },
      { t: 'title', text: '사 직 서', size: 28, after: 36 },
      { t: 'table', cols: PERSON_COLS, size: 11.5, minH: 36, rows: [
        [H('소속'), s(v.dept), H('직위'), s(v.position)],
        [H('성명'), s(v.name), H('입사일'), dateText(v.joined, '')],
        [H('퇴직 희망일'), { text: dateText(v.leave), cs: 3 }],
        [H('사직 사유'), { text: s(v.reason), cs: 3, minH: 170, valign: 'top' }],
      ] },
      { t: 'gap', h: 44 },
      { t: 'p', align: 'center', size: 13, text: '위와 같은 사유로 사직하고자 하오니 허락하여 주시기 바랍니다.' },
      { t: 'gap', h: 50 },
      { t: 'p', align: 'center', size: 13, text: dateText(v.date) },
      { t: 'gap', h: 30 },
      signLine('제출자', v.name),
      { t: 'gap', h: 90 },
      { t: 'p', size: 17, bold: true, text: `${s(v.to) || '                              '} 귀하` },
    ],
  },

  proxy: {
    file: '위임장',
    form: [
      { title: '위임인 (일을 맡기는 사람)', fields: personFields('p', '위임인') },
      { title: '수임인 (대신 처리하는 사람)', fields: [...personFields('a', '수임인'), { id: 'a_rel', label: '위임인과의 관계', ph: '배우자, 자녀, 직원 등' }] },
      { title: '무엇을 맡기나요', fields: [
        { id: 'task', label: '위임 내용', type: 'area', ph: '예: ○○ 증명서 발급 신청 및 수령에 관한 모든 권한', hint: '어떤 일을, 어디까지 맡기는지 구체적으로 적으세요. 범위가 넓을수록 위험합니다.' },
        { id: 'date', label: '작성일', type: 'date', def: 'today', half: true },
        { id: 'to', label: '내는 곳', ph: '○○은행 ○○지점', half: true },
        { id: 'attach', label: '첨부 서류', ph: '위임인 신분증 사본 1부' },
      ] },
    ],
    sample: { p_name: '홍길동', p_birth: '1985-04-12', p_addr: '서울특별시 중구 세종대로 110', p_tel: '010-1234-5678', a_name: '홍길순', a_birth: '1988-09-30', a_addr: '서울특별시 중구 세종대로 110', a_tel: '010-9876-5432', a_rel: '배우자', task: '통장 재발급 신청 및 수령에 관한 모든 권한', to: '○○은행 ○○지점', attach: '위임인 신분증 사본 1부' },
    blocks: (v) => [
      { t: 'title', text: '위 임 장', size: 28, after: 16 },
      { t: 'h', text: '위임인 (일을 맡기는 사람)' },
      { t: 'table', cols: PERSON_COLS, size: 11, minH: 28, rows: [...person(v, 'p'), [H('연락처'), { text: s(v.p_tel), cs: 3 }]] },
      { t: 'h', text: '수임인 (대신 처리하는 사람)' },
      { t: 'table', cols: PERSON_COLS, size: 11, minH: 28, rows: [...person(v, 'a'), [H('연락처'), s(v.a_tel), H('관계'), s(v.a_rel)]] },
      { t: 'h', text: '위임 내용' },
      { t: 'table', cols: [1], size: 11.5, rows: [[{ text: s(v.task), minH: 130, valign: 'top' }]] },
      s(v.attach) ? { t: 'p', size: 10.5, before: 8, text: `첨부: ${s(v.attach)}` } : null,
      { t: 'group', blocks: [
        { t: 'gap', h: 26 },
        { t: 'p', align: 'center', size: 13, text: '위임인은 위 수임인에게 위 내용에 관한 권한을 위임합니다.' },
        { t: 'gap', h: 26 },
        { t: 'p', align: 'center', size: 13, text: dateText(v.date) },
        { t: 'gap', h: 20 },
        signLine('위임인', v.p_name),
        { t: 'gap', h: 34 },
        { t: 'p', size: 17, bold: true, text: `${s(v.to) || '                              '} 귀중` },
      ] },
    ],
  },

  loan: {
    file: '차용증',
    form: [
      { title: '얼마를, 언제까지', fields: [
        { id: 'amount', label: '빌리는 금액 (원)', type: 'money', ph: '10,000,000' },
        { id: 'lent', label: '빌린 날', type: 'date', def: 'today', half: true },
        { id: 'due', label: '갚기로 한 날', type: 'date', half: true },
        { id: 'rate', label: '이자 (연 %)', type: 'rate', ph: '0', half: true, hint: '이자가 없으면 0을 적으세요.' },
        { id: 'payday', label: '이자 주는 때', ph: '매월 25일', half: true },
        { id: 'method', label: '갚는 방법', def: '채권자 명의의 계좌로 입금한다.' },
        { id: 'account', label: '입금 계좌', ph: '○○은행 000-00-000000 (예금주 ○○○)' },
        { id: 'late', label: '늦게 갚을 때의 지연손해금 (연 %)', type: 'rate', ph: '비워 두면 줄을 비워 둡니다' },
        { id: 'extra', label: '특약 사항', type: 'area', ph: '예: 갚는 날 전에 일부를 먼저 갚을 수 있다.' },
      ] },
      { title: '채권자 (빌려주는 사람)', fields: personFields('c', '채권자') },
      { title: '채무자 (빌리는 사람)', fields: [...personFields('d', '채무자'), { id: 'date', label: '작성일', type: 'date', def: 'today' }] },
    ],
    sample: { amount: '10000000', lent: '2027-01-15', due: '2028-01-14', rate: '5', payday: '매월 25일', account: '○○은행 000-00-000000 (예금주 김철수)', late: '12', c_name: '김철수', c_birth: '1980-02-03', c_addr: '부산광역시 연제구 중앙대로 1001', c_tel: '010-1111-2222', d_name: '이영희', d_birth: '1984-11-20', d_addr: '대구광역시 중구 공평로 88', d_tel: '010-3333-4444', date: '2027-01-15' },
    blocks: (v) => {
      const amount = parseMoney(v.amount);
      const rate = s(v.rate);
      const late = s(v.late);
      return [
        { t: 'title', text: '차 용 증', size: 28, after: 12 },
        { t: 'p', align: 'center', size: 15, bold: true, text: amountLine(amount), after: 8 },
        { t: 'p', size: 11.5, text: `채무자는 채권자에게서 위 금액을 ${dateText(v.lent)}에 빌렸으며, 아래 조건에 따라 갚을 것을 약속합니다.` },
        { t: 'h', text: '빌리는 조건' },
        { t: 'table', cols: [24, 76], size: 10.5, minH: 26, rows: [
          [H('원금'), amountLine(amount)],
          [H('이자'), rate === '' ? '연          %' : Number(rate) === 0 ? '없음 (무이자)' : `연 ${rate}%`],
          [H('이자 주는 때'), s(v.payday)],
          [H('갚기로 한 날'), dateText(v.due)],
          [H('갚는 방법'), [s(v.method), s(v.account)].filter(Boolean).join('\n')],
          [H('지연손해금'), late ? `갚기로 한 날까지 갚지 못하면, 남은 금액에 대하여 다 갚는 날까지 연 ${late}%의 비율로 계산한 지연손해금을 더하여 갚는다.` : '갚기로 한 날까지 갚지 못하면, 남은 금액에 대하여 연          %의 지연손해금을 더하여 갚는다.'],
          [H('특약 사항'), { text: s(v.extra), minH: 30, valign: 'top' }],
        ] },
        { t: 'h', text: '채권자 (빌려주는 사람)' },
        { t: 'table', cols: PERSON_COLS, size: 10.5, minH: 26, rows: [...person(v, 'c'), [H('연락처'), { text: s(v.c_tel), cs: 3 }]] },
        { t: 'h', text: '채무자 (빌리는 사람)' },
        { t: 'table', cols: PERSON_COLS, size: 10.5, minH: 26, rows: [...person(v, 'd'), [H('연락처'), { text: s(v.d_tel), cs: 3 }]] },
        { t: 'group', blocks: [
          { t: 'gap', h: 14 },
          { t: 'p', align: 'center', size: 13, text: dateText(v.date) },
          { t: 'gap', h: 8 },
          signLine('채권자', v.c_name),
          signLine('채무자', v.d_name),
        ] },
      ];
    },
  },

  quote: {
    file: '견적서',
    form: [
      { title: '받는 곳', fields: [
        { id: 'client', label: '받는 곳 (상호 또는 성함)', ph: '○○상사' },
        { id: 'subject', label: '건명', ph: '사무실 책상 납품' },
        { id: 'date', label: '견적일', type: 'date', def: 'today', half: true },
        { id: 'valid', label: '유효기간', def: '견적일로부터 30일', half: true },
      ] },
      { title: '품목', fields: [
        { id: 'items', type: 'rows', label: '품목', start: 3, max: 40, add: '품목 추가', cols: [
          { id: 'name', label: '품명', wide: true },
          { id: 'spec', label: '규격' },
          { id: 'qty', label: '수량', mode: 'decimal' },
          { id: 'price', label: '단가 (원)', mode: 'numeric' },
          { id: 'note', label: '비고' },
        ] },
        { id: 'tax', label: '부가세', type: 'select', options: [['add', '별도 (단가에 10%를 더함)'], ['in', '포함 (단가에 이미 들어 있음)'], ['none', '없음 (면세·간이과세 등)']] },
        { id: 'note', label: '비고', type: 'area', ph: '예: 납기 발주 후 7일 이내, 운송비 포함' },
      ] },
      { title: '공급자 (견적을 내는 곳)', fields: [
        { id: 's_name', label: '상호', half: true },
        { id: 's_ceo', label: '대표자', half: true, auto: 'off' },
        { id: 's_reg', label: '사업자등록번호', ph: '000-00-00000', half: true },
        { id: 's_tel', label: '전화', type: 'tel', half: true },
        { id: 's_addr', label: '주소' },
        { id: 's_type', label: '업태', half: true },
        { id: 's_kind', label: '종목', half: true },
      ] },
    ],
    sample: { client: '○○상사', subject: '사무실 책상 납품', date: '2027-01-15', valid: '견적일로부터 30일', tax: 'add', note: '납기: 발주 후 7일 이내\n운송비 포함',
      items: [{ name: '사무용 책상', spec: '1400 × 700', qty: '4', price: '185000' }, { name: '사무용 의자', spec: '메시 등판', qty: '4', price: '98000' }, { name: '설치비', spec: '', qty: '1', price: '50000', note: '현장 조립' }],
      s_name: '요모가구', s_ceo: '홍길동', s_reg: '000-00-00000', s_tel: '02-000-0000', s_addr: '서울특별시 중구 세종대로 110', s_type: '도소매', s_kind: '사무용 가구' },
    blocks: (v) => {
      const mode = v.tax || 'add';
      const lines = (v.items || []).filter((r) => ['name', 'spec', 'qty', 'price', 'note'].some((c) => s(r[c])));
      let sum = 0;
      const rows = lines.map((r, i) => {
        const qty = Number(String(r.qty ?? '').replace(/[^\d.]/g, ''));
        const price = parseMoney(r.price);
        const has = Number.isFinite(qty) && qty > 0 && price != null;
        const amount = has ? Math.round(qty * price) : null;
        if (amount != null) sum += amount;
        return [{ text: String(i + 1), align: 'center' }, s(r.name), s(r.spec), { text: s(r.qty), align: 'center' }, { text: price == null ? '' : commas(price), align: 'right' }, { text: amount == null ? '' : commas(amount), align: 'right' }, s(r.note)];
      });
      while (rows.length < 10) rows.push(['', '', '', '', '', '', '']);
      const any = lines.length > 0 && sum > 0;
      const { supply, tax } = taxOf(sum, mode);
      const total = supply + tax;
      const taxNote = mode === 'none' ? '' : mode === 'add' ? ' (부가세 포함)' : ' (부가세 포함)';
      const right = (text) => ({ text, align: 'right', cs: 2, bold: true });
      return [
        { t: 'title', text: '견 적 서', size: 28, after: 20 },
        { t: 'table', cols: [38, 5, 13, 17, 11, 16], size: 10.5, minH: 27, rows: [
          [{ text: `${s(v.client) || '                    '} 귀하\n\n${s(v.subject) ? `건명: ${s(v.subject)}\n` : ''}견적일: ${dateText(v.date)}\n유효기간: ${s(v.valid)}\n\n아래와 같이 견적합니다.`, rs: 5, size: 11 }, H('공\n급\n자', { rs: 5 }), H('등록번호'), { text: s(v.s_reg), cs: 3 }],
          [H('상호'), s(v.s_name), H('대표자'), `${s(v.s_ceo)}${s(v.s_ceo) ? ' ' : '            '}(인)`],
          [H('주소'), { text: s(v.s_addr), cs: 3 }],
          [H('업태'), s(v.s_type), H('종목'), s(v.s_kind)],
          [H('전화'), { text: s(v.s_tel), cs: 3 }],
        ], after: 12 },
        { t: 'table', cols: [22, 78], size: 13, minH: 36, rows: [[H('합계 금액'), { text: any ? `금 ${hangulAmount(total)} 원정 (₩${commas(total)})${taxNote}` : '금                              원정 (₩                    )', bold: true }]], after: 12 },
        { t: 'table', cols: [7, 28, 15, 8, 14, 15, 13], size: 10.5, minH: 26, rows: [
          [H('번호'), H('품명'), H('규격'), H('수량'), H('단가'), H('금액'), H('비고')],
          ...rows,
          [H('공급가액', { cs: 5 }), right(any ? commas(supply) : '')],
          ...(mode === 'none' ? [] : [[H('부가세', { cs: 5 }), right(any ? commas(tax) : '')]]),
          [H('합계', { cs: 5 }), right(any ? commas(total) : '')],
        ], after: 12 },
        { t: 'table', cols: [12, 88], size: 10.5, rows: [[H('비고'), { text: s(v.note), minH: 60, valign: 'top' }]] },
      ];
    },
  },

  resume: {
    file: '이력서',
    form: [
      { title: '기본 정보', fields: [
        { id: 'name', label: '성명', half: true, auto: 'off' },
        { id: 'birth', label: '생년월일', type: 'date', half: true },
        { id: 'tel', label: '연락처', type: 'tel', ph: '010-0000-0000', half: true },
        { id: 'email', label: '이메일', type: 'email', half: true },
        { id: 'addr', label: '주소', auto: 'off' },
        { id: 'apply', label: '지원 분야', ph: '예: 영업 관리' },
        { id: 'photo', label: '사진 (선택)', type: 'image', hint: '사진 칸은 사진을 넣을 때만 생깁니다. 사진은 이 기기 안에서만 쓰입니다.' },
      ] },
      { title: '학력', fields: [
        { id: 'edu', type: 'rows', label: '학력', start: 2, max: 12, add: '학력 추가', cols: [
          { id: 'period', label: '기간', ph: '2015.03 ~ 2019.02' },
          { id: 'school', label: '학교명', wide: true },
          { id: 'major', label: '전공' },
          { id: 'state', label: '구분', ph: '졸업' },
        ] },
      ] },
      { title: '경력', fields: [
        { id: 'career', type: 'rows', label: '경력', start: 2, max: 20, add: '경력 추가', cols: [
          { id: 'period', label: '기간', ph: '2019.03 ~ 2023.06' },
          { id: 'company', label: '회사명', wide: true },
          { id: 'role', label: '부서·직위' },
          { id: 'work', label: '담당 업무', wide: true },
        ] },
      ] },
      { title: '자격·기타', fields: [
        { id: 'cert', type: 'rows', label: '자격·면허', start: 1, max: 15, add: '자격·면허 추가', cols: [
          { id: 'date', label: '취득일', ph: '2020.05' },
          { id: 'name', label: '자격·면허명', wide: true },
          { id: 'issuer', label: '발급 기관' },
        ] },
        { id: 'etc', label: '기타 사항', type: 'area', ph: '어학 점수, 수상, 교육 이수, 활동 등' },
        { id: 'date', label: '작성일', type: 'date', def: 'today' },
      ] },
    ],
    sample: { name: '홍길동', birth: '1996-05-17', tel: '010-1234-5678', email: 'gildong@example.com', addr: '서울특별시 중구 세종대로 110', apply: '영업 관리',
      edu: [{ period: '2015.03 ~ 2019.02', school: '○○대학교', major: '경영학과', state: '졸업' }, { period: '2012.03 ~ 2015.02', school: '○○고등학교', major: '', state: '졸업' }],
      career: [{ period: '2021.03 ~ 2026.11', company: '주식회사 요모', role: '영업부 대리', work: '거래처 관리, 견적·납품' }, { period: '2019.03 ~ 2021.02', company: '○○상사', role: '영업부 사원', work: '신규 거래처 개척' }],
      cert: [{ date: '2019.06', name: '컴퓨터활용능력 1급', issuer: '대한상공회의소' }, { date: '2018.11', name: '운전면허 1종 보통', issuer: '경찰청' }],
      etc: 'TOEIC 850점 (2026.03)', date: '2027-01-15' },
    blocks: (v) => {
      const photo = !!v.photo;
      const top = photo
        ? { cols: [19, 13, 27, 13, 28], rows: [
          [{ img: 'photo', rs: 4, minH: 0 }, H('성명'), s(v.name), H('생년월일'), dateText(v.birth, '')],
          [H('연락처'), s(v.tel), H('이메일'), s(v.email)],
          [H('주소'), { text: s(v.addr), cs: 3 }],
          [H('지원 분야'), { text: s(v.apply), cs: 3 }],
        ], minH: 30.5 }
        : { cols: PERSON_COLS, rows: [
          [H('성명'), s(v.name), H('생년월일'), dateText(v.birth, '')],
          [H('연락처'), s(v.tel), H('이메일'), s(v.email)],
          [H('주소'), { text: s(v.addr), cs: 3 }],
          [H('지원 분야'), { text: s(v.apply), cs: 3 }],
        ], minH: 28 };
      const center = (rows, n) => rows.map((r) => r.map((c, i) => (i < n ? { text: c, align: 'center' } : c)));
      return [
        { t: 'title', text: '이 력 서', size: 28, after: 12 },
        { t: 'table', size: 10.5, ...top },
        { t: 'h', text: '학력' },
        { t: 'table', cols: [24, 34, 26, 16], size: 10.5, minH: 25, rows: [[H('기간'), H('학교명'), H('전공'), H('구분')], ...center(rowsOf(v.edu, ['period', 'school', 'major', 'state'], 3), 1)] },
        { t: 'h', text: '경력' },
        { t: 'table', cols: [24, 24, 20, 32], size: 10.5, minH: 25, rows: [[H('기간'), H('회사명'), H('부서·직위'), H('담당 업무')], ...center(rowsOf(v.career, ['period', 'company', 'role', 'work'], 3), 1)] },
        { t: 'h', text: '자격·면허' },
        { t: 'table', cols: [24, 46, 30], size: 10.5, minH: 25, rows: [[H('취득일'), H('자격·면허명'), H('발급 기관')], ...center(rowsOf(v.cert, ['date', 'name', 'issuer'], 2), 1)] },
        { t: 'h', text: '기타 사항' },
        { t: 'table', cols: [1], size: 10.5, rows: [[{ text: s(v.etc), minH: 32, valign: 'top' }]] },
        { t: 'group', blocks: [
          { t: 'gap', h: 14 },
          { t: 'p', align: 'center', size: 12, text: '위에 적은 내용은 사실과 다름이 없습니다.' },
          { t: 'gap', h: 6 },
          { t: 'p', align: 'center', size: 12, text: dateText(v.date) },
          { t: 'gap', h: 4 },
          signLine('지원자', v.name),
        ] },
      ];
    },
  },
};
