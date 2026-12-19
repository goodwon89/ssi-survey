// 미리보기 모드 백엔드: 실제 Code.gs를 메모리 시트 위에서 실행하고 localStorage에 저장합니다.
import code from '../../../apps-script/Code.gs?raw';
import { createGasRuntime, type Store } from './gasShim';
import { PRESETS } from '../seed';
import { analysisDemoRows, DEMO_SESSIONS } from './analysisDemo';
import { OO_PRESET } from '../oneonone';
import { ooDemoRoster, ooDemoRows } from './ooDemo';

const KEY = 'ssi-survey-preview-store-v5';
export const PREVIEW_ADMIN_PASSWORD = 'preview-2027';

function kstDate(offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* 새로 만듦 */ }
  return { sheets: [] };
}

const store = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* 용량 초과 등 */ } };
const runtime = createGasRuntime(store, save);
const gas = runtime.load(code);

if (!store.sheets.length) seed();

function seed() {
  gas.setup();
  const salt = 'preview-salt';
  // HR 담당자 예시 계정(가상) — 인재경영실 총괄 · 경영진 · 그룹사 HR · 가입 승인 대기
  const hash = gas.hashSecret_(PREVIEW_ADMIN_PASSWORD, salt);
  const at = new Date().toISOString();
  ([
    ['u-hr', 'hr@ssi.test', '김인사', 'GROUP_HR', '', 'ACTIVE', 'Y', 'all'],
    ['u-owner', 'owner@ssi.test', '이경영', 'GROUP_OWNER', '', 'ACTIVE', '', 'owner'],
    ['u-ssi', 'sangsangin@ssi.test', '박담당', 'AFFILIATE_MANAGER', '상상인', 'ACTIVE', '', '상상인'],
    ['u-new', 'new@ssi.test', '최신청', '', '', 'PENDING', '', '엠아이텍'],
  ] as const).forEach(([id, email, name, role, company, status, isMaster, req]) => gas.writeUser_({
    id, email, name, role, company, status, isMaster, permissions: '{}', salt, hash, failCount: '0', lockedUntil: '', createdAt: at, lastLoginAt: '', requestedCompany: req,
  }));

  const start = kstDate(-3);
  const end = kstDate(30);
  const sessions = [
    { id: 'C2027', title: '2027년 상상인그룹 조직문화 진단', ...PRESETS.조직문화 },
    { id: 'L2027', title: '2027년 상상인그룹 리더십 진단', ...PRESETS.리더십 },
  ];
  for (const s of sessions) {
    gas.sheet_('sessions').appendRow([
      s.id, s.title, s.description, s.guidanceText, s.type, s.surveyType, start, end, new Date().toISOString(),
      JSON.stringify(s.questions), JSON.stringify(s.sectionHeaders),
    ]);
  }

  // 예시 인물(가상) — 실제 임직원 정보가 아닙니다.
  const base = (사번: string, 이름: string, 그룹사명: string, 직위: string, 직책: string, 생년월일: string, 팀: string) =>
    ({ 사번, 이름, 그룹사명, '본부(실)': '경영지원본부', 팀, 직위, 직책, 입사일: '2018-03-02', 직군: '경영지원', 한국나이: '35', 성별: '남', 고용형태: '정규직', 생년월일, 이메일: `e${사번}@example.com` });
  const hong = base('2027001', '홍길동', '상상인', '과장', '팀장', '900115', '인사팀');
  const kim = base('2027002', '김철수', '상상인', '사원', '', '950302', '인사팀');
  const park = base('2027003', '박지성', '상상인', '부장', '본부장', '850707', '경영지원본부');
  const lee = base('2027004', '이영희', '엠아이텍', '대리', '', '921120', '품질팀');
  const general = [hong, kim, park, lee].map((p) => ({ ...p, '진단 구분': '일반' }));
  const multi = [
    { ...hong, '진단 구분': '다면', '피진단자와의 관계': '본인', '피진단자 성명': '홍길동', '피진단자 사번': '2027001' },
    { ...kim, '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': '홍길동', '피진단자 사번': '2027001' },
    { ...park, '진단 구분': '다면', '피진단자와의 관계': '상사', '피진단자 성명': '홍길동', '피진단자 사번': '2027001' },
    { ...hong, '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': '박지성', '피진단자 사번': '2027003' },
  ];
  const cols = ['sessionId', '사번', '이름', '그룹사명', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번', '이메일'];
  const sh = gas.sheet_('assignments');
  general.forEach((r) => sh.appendRow(cols.map((c) => (c === 'sessionId' ? 'C2027' : (r as Record<string, string>)[c] ?? ''))));
  multi.forEach((r) => sh.appendRow(cols.map((c) => (c === 'sessionId' ? 'L2027' : (r as Record<string, string>)[c] ?? ''))));

  // 진단 분석 예시(지난 진단, 가상 회사·인물)
  for (const d of DEMO_SESSIONS) {
    const p = PRESETS[d.preset];
    gas.sheet_('sessions').appendRow([d.id, d.title, p.description, p.guidanceText, p.type, p.surveyType, d.start, d.end, new Date().toISOString(), JSON.stringify(p.questions), JSON.stringify(p.sectionHeaders)]);
  }
  // SSI 1on1 예시: 이번 회차(진행 중) + 지난 회차(연도 비교용) — 가상 조직·응답
  const oo = (id: string, title: string, st: string, en: string) => gas.sheet_('sessions').appendRow([id, title, OO_PRESET.description, OO_PRESET.guidanceText, OO_PRESET.type, OO_PRESET.surveyType, st, en, new Date().toISOString(), JSON.stringify(OO_PRESET.questions), JSON.stringify(OO_PRESET.sectionHeaders)]);
  oo('O2027', '2027 SSI 1on1 진단', kstDate(-5), kstDate(8));
  oo('O2026D', '2026 SSI 1on1 진단 (예시)', '2026-03-02', '2026-03-15');
  const roster = ooDemoRoster();
  [hong, kim, lee].forEach((r) => sh.appendRow(cols.map((c) => (c === 'sessionId' ? 'O2027' : c === '진단 구분' ? '일반' : (r as Record<string, string>)[c] ?? ''))));
  roster.forEach((r) => sh.appendRow(cols.map((c) => (c === 'sessionId' ? 'O2027' : c === '진단 구분' ? '일반' : c === '생년월일' ? '900101' : (r as Record<string, string>)[c] ?? ''))));
  const cur = ooDemoRows('O2027', kstDate(-2), 27, 0.15, 0.78);
  const oos = gas.sheet_('oneonone');
  [...cur, ...ooDemoRows('O2026D', '2026-03-10', 26, -0.15)].forEach((r) => oos.appendRow(r));
  roster.slice().sort((a, b) => ((a.사번.charCodeAt(5) * 7) % 11) - ((b.사번.charCodeAt(5) * 7) % 11)).slice(0, cur.length)
    .forEach((r) => gas.sheet_('participation').appendRow(['O2027', r.사번, kstDate(-2)]));

  const rs = gas.sheet_('results');
  [...analysisDemoRows(2026, 'C2026D', 'L2026D', 0.1), ...analysisDemoRows(2025, 'C2025D', 'L2025D')].forEach((r) => rs.appendRow(r));
  save();
}

export function resetPreview() {
  try { localStorage.removeItem(KEY); } catch { /* noop */ }
}

export async function mockCall(body: Record<string, unknown>) {
  await new Promise((r) => setTimeout(r, 120)); // 네트워크 지연 흉내
  return gas.call(body);
}
