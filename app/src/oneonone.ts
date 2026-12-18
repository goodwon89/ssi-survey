// SSI 1on1 — 「1on1 운영 현황 분석 및 문화 정착 방안」(인재경영실, 2026.05.19) 그대로 구현
// 문항(p.10), 점수 산출(p.5), 팀 유형(p.6), 유형별 솔루션(p.7), 공개 원칙(p.4: 5인 이상 팀 단위)
import type { Question, SectionHeader, SurveySession } from './types';
import { isManager, ledLevelOf, normKey } from './analysis';

export const OO_TYPE = '1on1';
export const isOneOnOne = (s: Pick<SurveySession, 'type'>) => s.type === OO_TYPE;

export const OO_RULES = {
  version: '2027.1',
  /** 팀 단위 공개 최소 인원(p.4) */
  minUnit: 5,
  /** 일관성 60점 이상 = 일관성 있게 운영(p.5) */
  xCut: 60,
  /** 대화 효과성 4.0 이상 = 효과적인 1on1(p.5) */
  yCut: 4.0,
  /** X축 가중치(p.5) */
  weights: { q6: 0.4, q7: 0.4, q8: 0.2 },
  textMax: 200,
};

const SCALE = ['1', '2', '3', '4', '5', '6'];
const q = (id: string, type: Question['type'], text: string, area: string, factor: string, extra: Partial<Question> = {}): Question =>
  ({ id, type, text, area, factor, direction: type === 'score' ? '정방향' : type === 'text' ? '서술형' : '사실', ...(type === 'score' ? { options: SCALE } : {}), ...extra });

/** 보기는 문서에 없어 제안안(설계 문서 §3). 점수 환산은 OO_X_MAP */
export const OO_QUESTIONS: Question[] = [
  q('q4', 'choice', '현재 리더와 함께 일한 기간은 얼마나 되나요?', 'A. 기본 정보', '현재 리더와 함께 일한 기간', { options: ['6개월 미만', '6개월~1년', '1년~2년', '2년~3년', '3년 이상'] }),
  q('q6', 'choice', '최근 3개월 간 1on1을 몇 회 진행했습니까?', 'B. 정기성(사실)', '빈도', { options: ['0회', '1회', '2회', '3회 이상'] }),
  q('q7', 'choice', '1on1 일정이 캘린더에 정기적으로 등록되어 있습니까?', 'B. 정기성(사실)', '일정', { options: ['정기 일정으로 등록되어 있다', '일부만 등록되어 있다', '등록되어 있지 않다'] }),
  q('q8', 'choice', '가장 최근 1on1은 언제였습니까?', 'B. 정기성(사실)', '시점', { options: ['1개월 이내', '1~2개월 전', '2~3개월 전', '3개월보다 전이거나 진행한 적 없음'] }),
  q('q9', 'choice', '1회당 평균 소요 시간은?', 'B. 정기성(사실)', '소요 시간', { options: ['15분 미만', '15~30분', '30~60분', '60분 이상', '진행한 적 없음'] }),
  q('q10', 'multi', '1on1은 주로 어떤 형식으로 진행됩니까? (복수 선택 가능)', 'B. 정기성(사실)', '진행 형식', { options: ['대면', '화상(Teams 등)', '전화·메신저', '식사·티타임', '기타', '진행한 적 없음'] }),
  q('q11', 'score', '업무·관계·개인적 이슈에 대해 솔직하게 말할 수 있다', 'C. 대화의 질(체감)', '심리적 안전감'),
  q('q12', 'score', '리더는 말하기보다 듣는 시간이 더 많다', 'C. 대화의 질(체감)', '경청·코칭'),
  q('q13', 'score', '업무 외 성장·커리어·웰빙 주제도 다뤄진다', 'C. 대화의 질(체감)', '경청·코칭'),
  q('q14', 'score', '평가·지시 자리가 아니라 대화의 자리로 느껴진다', 'C. 대화의 질(체감)', '심리적 안전감'),
  q('q15', 'score', '합의된 액션 아이템은 다음 회차에 점검·후속 조치된다', 'C. 대화의 질(체감)', '경청·코칭'),
  q('q16', 'score', '리더는 내가 꺼낸 이슈에 진정성 있게 반응한다', 'C. 대화의 질(체감)', '심리적 안전감'),
  q('q17', 'score', '업무 진행과 문제 해결에 실질적으로 도움이 된다', 'D. 실질 효과(결과)', '실질 효과'),
  q('q18', 'score', '내 성장과 커리어에 도움이 된다', 'D. 실질 효과(결과)', '실질 효과'),
  q('q19', 'score', '내가 회사에 더 몰입하게 만든다', 'D. 실질 효과(결과)', '실질 효과'),
  q('q20', 'score', '리더와 더 신뢰관계가 형성되었다', 'D. 실질 효과(결과)', '실질 효과'),
  q('q21', 'text', '1on1을 더 효과적으로 만들기 위해 가장 바뀌어야 할 한 가지는?', 'E. 자유 의견(선택)', '바뀌어야 할 점', { optional: true, maxLength: 200 }),
  q('q22', 'text', '1on1 운영에서 잘 되고 있다고 느끼는 점이 있다면?', 'E. 자유 의견(선택)', '잘 되고 있는 점', { optional: true, maxLength: 200 }),
];

export const OO_HEADERS: SectionHeader[] = [
  { startIndex: 0, title: 'A. 기본 정보', subtitle: '그룹사·소속·직위·근속은 명단 정보로 자동 반영되어 묻지 않습니다.' },
  { startIndex: 1, title: 'B. 정기성 (사실)', subtitle: '최근 3개월 동안의 사실을 그대로 골라 주세요.' },
  { startIndex: 6, title: 'C. 대화의 질 (체감)', subtitle: '1on1 대화에서 느낀 정도를 6점 척도로 골라 주세요.' },
  { startIndex: 12, title: 'D. 실질 효과 (결과)', subtitle: '1on1이 실제로 어떤 도움이 되었는지 골라 주세요.' },
  { startIndex: 16, title: 'E. 자유 의견 (선택)', subtitle: '쓰지 않아도 제출할 수 있습니다. 200자 이내.' },
];

export const OO_DESCRIPTION =
  '1on1이 얼마나 꾸준히 이어지고(일관성), 대화가 실제로 도움이 되는지(대화 효과성)를 함께 살펴보는 진단입니다.\n최근 3개월의 경험을 솔직하게 골라 주세요. 5~7분 정도 걸립니다.';
export const OO_GUIDANCE =
  '이 진단은 리더 평가가 아니라 1on1 문화를 개선하기 위한 진단입니다.\n응답은 사번과 분리해 저장하고, 결과는 5명 이상 묶은 팀 단위로만 공개합니다.';

export const OO_PRESET: Pick<SurveySession, 'type' | 'surveyType' | 'description' | 'guidanceText' | 'questions' | 'sectionHeaders'> = {
  type: OO_TYPE, surveyType: '일반', description: OO_DESCRIPTION, guidanceText: OO_GUIDANCE, questions: OO_QUESTIONS, sectionHeaders: OO_HEADERS,
};

/** X축 환산(0~100): 보기 순서대로. 월 1회 권고(p.5) 기준으로 최근 3개월 3회 이상 = 100 */
export const OO_X_MAP: Record<'q6' | 'q7' | 'q8', number[]> = {
  q6: [0, 33.3, 66.7, 100],
  q7: [100, 50, 0],
  q8: [100, 66.7, 33.3, 0],
};

export const SUBSCALES = [
  { key: 'psy', name: '심리적 안전감', ids: ['q11', 'q14', 'q16'] },
  { key: 'coach', name: '경청·코칭', ids: ['q12', 'q13', 'q15'] },
  { key: 'effect', name: '실질 효과', ids: ['q17', 'q18', 'q19', 'q20'] },
] as const;

export type OoType = 'Best Practice' | '착한 면담형' | '방치형' | '형식적 카운팅';
/** 유형 정보(p.6)와 맞춤 솔루션(p.7) */
export const OO_TYPES: Record<OoType, { short: string; desc: string; key: string; solutions: string[]; priority?: boolean; tone: 'ok' | 'acc' | 'warn' | 'bad' }> = {
  'Best Practice': {
    short: '정기적 · 효과적', desc: '이상적인 운영 상태', key: '우수 사례 플레이북 제작', tone: 'ok',
    solutions: ['해당 리더의 운영 노하우를 인터뷰·정리', '그룹사 전체에 공유할 플레이북으로 제작', '우수 리더 사례를 그룹사 내부 채널에 게시'],
  },
  '착한 면담형': {
    short: '비정기 · 효과적', desc: '대화 질은 좋지만 일정이 불규칙', key: '캘린더 정기 등록', tone: 'acc',
    solutions: ['1on1 일정을 캘린더에 정기 일정으로 고정 가이드', '활용 중인 업무 Tool(Teams 등) 연동으로 접근성 개선', '성과관리 솔루션 미사용 그룹사도 간편 기록 방법(양식 등) 안내'],
  },
  방치형: {
    short: '비정기 · 비효과적', desc: '1on1이 거의 이루어지지 않음', key: '리더 솔선수범 + 포맷 다양화', tone: 'warn',
    solutions: ['해당 본부·부문장이 솔선수범하여 중요성 전파', '1:1 외에 소규모 그룹 미팅 등 포맷 다양화', '1on1 가이드 및 대화 템플릿 재배포'],
  },
  '형식적 카운팅': {
    short: '정기적 · 비효과적', desc: '횟수는 채우지만 지시·평가 위주', key: 'KPI 연계 + 어젠다 의무화', tone: 'bad', priority: true,
    solutions: ['1on1 만족도를 리더 KPI에 반영 검토', '미팅 전 어젠다(논의 주제) 사전 설정 의무화', '지시·평가 대신 격려·신뢰 기반 대화 스킬 교육', "기존 '횟수 점검' 기준을 '질 점검'으로 전환"],
  },
};
export const OO_TYPE_ORDER: OoType[] = ['형식적 카운팅', '방치형', '착한 면담형', 'Best Practice'];

export function classify(x: number | null, y: number | null): OoType | null {
  if (x === null || y === null) return null;
  const regular = x >= OO_RULES.xCut, effective = y >= OO_RULES.yCut;
  return regular ? (effective ? 'Best Practice' : '형식적 카운팅') : effective ? '착한 면담형' : '방치형';
}

/** 입사일 → 근속 구간(Q5 대신 명단 값으로 계산) */
export function tenureBand(hireDate: string, at = new Date()): string {
  const m = String(hireDate || '').match(/(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})?/);
  if (!m) return '미기재';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3] || 1));
  const y = (at.getTime() - d.getTime()) / (365.25 * 86400000);
  if (!Number.isFinite(y) || y < 0) return '미기재';
  return y < 1 ? '1년 미만' : y < 3 ? '1~3년' : y < 5 ? '3~5년' : y < 10 ? '5~10년' : '10년 이상';
}
export const TENURE_ORDER = ['1년 미만', '1~3년', '3~5년', '5~10년', '10년 이상', '미기재'];

// ---------- 응답 1건 점수 ----------
export interface OoRow {
  date: string; 그룹사명: string; '본부(실)': string; 팀: string; 직위: string; 직책: string; 직책자: string; 근속: string;
  answers: Record<string, unknown>;
}
const idx = (qid: string, v: unknown) => (OO_QUESTIONS.find((x) => x.id === qid)?.options || []).indexOf(String(v ?? ''));
const n6 = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 1 && n <= 6 ? n : null; };
const avg = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function scoreRow(a: Record<string, unknown>) {
  const parts = (['q6', 'q7', 'q8'] as const).map((k) => { const i = idx(k, a[k]); return i >= 0 ? OO_X_MAP[k][i] : null; });
  const x = parts.every((p) => p !== null) ? OO_RULES.weights.q6 * parts[0]! + OO_RULES.weights.q7 * parts[1]! + OO_RULES.weights.q8 * parts[2]! : null;
  const sub: Record<string, number | null> = {};
  SUBSCALES.forEach((s) => (sub[s.key] = avg(s.ids.map((id) => n6(a[id])))));
  const y = SUBSCALES.every((s) => sub[s.key] !== null) ? avg(SUBSCALES.map((s) => sub[s.key])) : null;
  return { x, y, sub, parts };
}

// ---------- 집계 ----------
export interface Agg {
  n: number; x: number | null; y: number | null; sub: Record<string, number | null>; items: Record<string, number | null>; type: OoType | null;
}
function aggregate(rows: OoRow[]): Agg {
  const sc = rows.map((r) => scoreRow(r.answers));
  const sub: Record<string, number | null> = {};
  SUBSCALES.forEach((s) => (sub[s.key] = avg(sc.map((x) => x.sub[s.key]))));
  const items: Record<string, number | null> = {};
  OO_QUESTIONS.filter((qq) => qq.type === 'score').forEach((qq) => (items[qq.id] = avg(rows.map((r) => n6(r.answers[qq.id])))));
  const x = avg(sc.map((s) => s.x)), y = avg(sc.map((s) => s.y));
  return { n: rows.length, x, y, sub, items, type: rows.length >= OO_RULES.minUnit ? classify(x, y) : null };
}

export interface Unit extends Agg {
  key: string; level: '팀' | '본부' | '회사'; co: string; hq: string; team: string; name: string;
  /** 합산된 내용(작은 팀, 직책자 응답 등) */
  merged: string[];
  /** 리더 리포트용 서술형(5명 이상 단위만, 가나다순으로 섞어 응답 순서를 감춤) */
  texts: { qid: string; text: string }[];
}

const TRIVIAL = /^(없(음|습니다|어요|다)?|해당\s*(사항\s*)?없음|모르겠(음|습니다|다)|n\/?a|x|[-.·…\s])[.!\s]*$/i;

function unitTexts(rows: OoRow[]) {
  const out: { qid: string; text: string }[] = [];
  for (const r of rows) for (const id of ['q21', 'q22']) {
    const t = String(r.answers[id] ?? '').trim();
    if (t.length >= 2 && !TRIVIAL.test(t)) out.push({ qid: id, text: t });
  }
  return out.sort((a, b) => a.qid.localeCompare(b.qid) || a.text.localeCompare(b.text, 'ko'));
}

const lbl = (v: string, empty: string) => (!v.trim() || /^[-–—]+$/.test(v.trim()) ? empty : v.trim());

/**
 * 응답을 '1on1을 함께하는 리더의 조직' 단위로 묶는다.
 *  - 구성원: 자기 팀(팀이 비었거나 본부와 같으면 본부)
 *  - 직책자: 자기 상위 리더의 조직(팀장 → 본부, 본부장·임원 → 회사, 대표 → 그룹 합계에만)
 *  - 5명 미만 팀 → 본부로 합산, 5명 미만 본부 → 회사로 합산, 5명 미만 회사 → 분류하지 않음(p.4)
 */
export function buildUnits(rows: OoRow[]): { units: Unit[]; unclassified: { name: string; n: number }[] } {
  type Pool = { co: string; hq: string; team: string; rows: OoRow[]; merged: string[] };
  const teams = new Map<string, Pool>(), hqs = new Map<string, Pool>(), cos = new Map<string, Pool>();
  const pool = (m: Map<string, Pool>, k: string, co: string, hq: string, team: string) => { if (!m.has(k)) m.set(k, { co, hq, team, rows: [], merged: [] }); return m.get(k)!; };
  for (const r of rows) {
    const co = r.그룹사명 || '(그룹사 없음)', hq = r['본부(실)'] || '', team = r.팀 || '';
    const coK = normKey(co), hqK = `${coK}|${normKey(hq)}`;
    const mgr = r.직책자 === 'Y' || (r.직책자 !== 'N' && isManager(r.직책));
    if (mgr) {
      const lv = ledLevelOf(r.직책 || '');
      if (lv === '팀') pool(hqs, hqK, co, hq, '').rows.push(r);
      else if (lv === '본부') pool(cos, coK, co, '', '').rows.push(r);
      continue; // 대표는 그룹 합계에만
    }
    const direct = !normKey(team) || normKey(team) === normKey(hq);
    if (direct) pool(hqs, hqK, co, hq, '').rows.push(r);
    else pool(teams, `${hqK}|${normKey(team)}`, co, hq, team).rows.push(r);
  }
  const units: Unit[] = [];
  const unclassified: { name: string; n: number }[] = [];
  for (const [k, p] of teams) {
    const name = `${p.co} ${lbl(p.hq, '(본부 없음)')} ${p.team}`;
    if (p.rows.length >= OO_RULES.minUnit) units.push({ key: k, level: '팀', co: p.co, hq: p.hq, team: p.team, name, merged: [], texts: unitTexts(p.rows), ...aggregate(p.rows) });
    else { const h = pool(hqs, k.split('|').slice(0, 2).join('|'), p.co, p.hq, ''); h.rows.push(...p.rows); h.merged.push(`${p.team}(${p.rows.length}명)`); }
  }
  for (const [k, p] of hqs) {
    const name = `${p.co} ${lbl(p.hq, '(본부 없음)')}`;
    if (p.rows.length >= OO_RULES.minUnit) units.push({ key: k, level: '본부', co: p.co, hq: p.hq, team: '', name, merged: p.merged, texts: unitTexts(p.rows), ...aggregate(p.rows) });
    else { const c = pool(cos, k.split('|')[0], p.co, '', ''); c.rows.push(...p.rows); c.merged.push(`${lbl(p.hq, '(본부 없음)')}(${p.rows.length}명)`); }
  }
  for (const [k, p] of cos) {
    if (p.rows.length >= OO_RULES.minUnit) units.push({ key: k, level: '회사', co: p.co, hq: '', team: '', name: `${p.co} (본부장급·소규모 본부 합산)`, merged: p.merged, texts: unitTexts(p.rows), ...aggregate(p.rows) });
    else if (p.rows.length) unclassified.push({ name: p.co, n: p.rows.length });
  }
  units.sort((a, b) => a.co.localeCompare(b.co, 'ko') || ['팀', '본부', '회사'].indexOf(a.level) - ['팀', '본부', '회사'].indexOf(b.level) || a.name.localeCompare(b.name, 'ko'));
  return { units, unclassified };
}

// ---------- 서술형 키워드 ----------
const STOP = new Set(['있는', '없는', '있다', '없다', '있음', '없음', '것', '수', '더', '좀', '잘', '등', '및', '때', '같은', '대한', '통해', '위해', '하는', '되는', '같습니다', '합니다', '있습니다', '없습니다', '좋겠습니다', '생각합니다', '1on1', '원온원', '리더', '리더가', '리더와', '리더님', '팀장님', '팀장', '너무', '조금', '정도', '부분', '경우', '현재', '항상', '가끔', '매번', '모르겠음', '모르겠습니다', '해당', '특별히', '딱히']);
const JOSA = /(으로서|으로써|에서는|에게서|이라도|이지만|으로|에서|에게|까지|부터|처럼|보다|하고|이랑|라는|이라는|은|는|이|가|을|를|에|의|도|와|과|로|만|요)$/;
export function keywords(texts: string[], top = 15) {
  const f = new Map<string, number>();
  for (const t of texts) {
    const seen = new Set<string>();
    for (let w of t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)) {
      w = w.trim();
      if (w.length < 2) continue;
      const s = w.replace(JOSA, '');
      if (s.length >= 2) w = s;
      if (STOP.has(w) || /^\d+$/.test(w) || seen.has(w)) continue;
      seen.add(w);
      f.set(w, (f.get(w) || 0) + 1);
    }
  }
  return [...f].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).slice(0, top).map(([word, count]) => ({ word, count }));
}

// ---------- 전체 분석 ----------
export interface Participation { assigned: number; done: number; byCompany: { co: string; assigned: number; done: number }[]; byOrg: { co: string; hq: string; team: string; assigned: number; done: number }[] }
export interface OoResult {
  ranAt: string; version: string; session: { id: string; title: string }; company: string;
  n: number; group: Agg; companies: (Agg & { co: string })[]; units: Unit[]; unclassified: { name: string; n: number }[];
  typeCounts: Record<OoType, number>;
  distributions: { scope: string; qid: string; question: string; option: string; count: number; pct: number }[];
  cross: { dim: string; value: string; n: number; x: number | null; y: number | null; hidden: boolean }[];
  texts: { scope: string; qid: string; text: string }[]; trivialTexts: number;
  keywords: { scope: string; qid: string; word: string; count: number }[];
  participation: Participation | null;
}

export interface OoInput {
  session: SurveySession; rows: OoRow[];
  assignments?: { sessionId: string; 사번: string; 그룹사명?: string; '본부(실)'?: string; 팀?: string }[];
  participants?: string[];
  company?: string;
}

export function analyzeOneOnOne(input: OoInput): OoResult {
  const coK = input.company ? normKey(input.company) : '';
  const rows = coK ? input.rows.filter((r) => normKey(r.그룹사명) === coK) : input.rows;
  const { units, unclassified } = buildUnits(rows);
  const group = aggregate(rows);
  const byCo = new Map<string, OoRow[]>();
  rows.forEach((r) => { const c = r.그룹사명 || '(그룹사 없음)'; byCo.set(c, [...(byCo.get(c) || []), r]); });
  const companies = [...byCo].map(([co, rs]) => ({ co, ...aggregate(rs) })).sort((a, b) => a.co.localeCompare(b.co, 'ko'));
  const typeCounts = { 'Best Practice': 0, '착한 면담형': 0, 방치형: 0, '형식적 카운팅': 0 } as Record<OoType, number>;
  units.forEach((u) => { if (u.type) typeCounts[u.type]++; });

  // 정기성 분포(Q6~Q10, 그룹·회사)
  const distributions: OoResult['distributions'] = [];
  const scopes: [string, OoRow[]][] = [['그룹', rows], ...[...byCo]];
  for (const [scope, rs] of scopes) for (const qq of OO_QUESTIONS.filter((x) => x.type === 'choice' || x.type === 'multi')) {
    for (const o of qq.options || []) {
      const c = rs.filter((r) => { const v = r.answers[qq.id]; return Array.isArray(v) ? v.includes(o) : v === o; }).length;
      distributions.push({ scope, qid: qq.id, question: qq.factor || qq.id, option: o, count: c, pct: rs.length ? (c / rs.length) * 100 : 0 });
    }
  }

  // 교차 분석(p.4 A영역: 교차 분석용 데이터) — 5명 미만 칸은 숨김
  const cross: OoResult['cross'] = [];
  const dims: [string, (r: OoRow) => string, string[]?][] = [
    ['직책 구분', (r) => ((r.직책자 === 'Y' || (r.직책자 !== 'N' && isManager(r.직책))) ? '직책자' : '구성원'), ['구성원', '직책자']],
    ['현재 리더와 일한 기간', (r) => String(r.answers.q4 || '미응답'), OO_QUESTIONS[0].options],
    ['근속 기간', (r) => r.근속 || '미기재', TENURE_ORDER],
    ['직위', (r) => r.직위 || '미기재'],
  ];
  for (const [dim, f, order] of dims) {
    const m = new Map<string, OoRow[]>();
    rows.forEach((r) => { const v = f(r); m.set(v, [...(m.get(v) || []), r]); });
    const keys = [...m.keys()].sort((a, b) => (order ? (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)) : 0) || a.localeCompare(b, 'ko'));
    for (const k of keys) {
      const g = m.get(k)!, a = aggregate(g), hidden = g.length < OO_RULES.minUnit;
      cross.push({ dim, value: k, n: g.length, x: hidden ? null : a.x, y: hidden ? null : a.y, hidden });
    }
  }

  // 서술형 — 회사 단위로만 묶어 보여 줌(팀 단위는 리더 리포트에서 5명 이상일 때)
  const texts: OoResult['texts'] = [];
  let trivialTexts = 0;
  for (const r of rows) for (const id of ['q21', 'q22']) {
    const t = String(r.answers[id] ?? '').trim();
    if (!t) continue;
    if (TRIVIAL.test(t) || t.length < 2) { trivialTexts++; continue; }
    texts.push({ scope: r.그룹사명 || '(그룹사 없음)', qid: id, text: t });
  }
  const kw: OoResult['keywords'] = [];
  for (const id of ['q21', 'q22']) {
    keywords(texts.filter((t) => t.qid === id).map((t) => t.text)).forEach((k) => kw.push({ scope: '그룹', qid: id, ...k }));
    for (const co of byCo.keys()) keywords(texts.filter((t) => t.qid === id && t.scope === co).map((t) => t.text), 10).forEach((k) => kw.push({ scope: co, qid: id, ...k }));
  }

  // 응답률(명단 대비 참여 기록)
  let participation: Participation | null = null;
  if (input.assignments && input.participants) {
    const done = new Set(input.participants.map((x) => String(x).toUpperCase()));
    const people = new Map<string, { co: string; hq: string; team: string }>();
    input.assignments.filter((a) => a.sessionId === input.session.id && (!coK || normKey(a.그룹사명) === coK))
      .forEach((a) => people.set(String(a.사번).toUpperCase(), { co: a.그룹사명 || '(그룹사 없음)', hq: a['본부(실)'] || '', team: a.팀 || '' }));
    const list = [...people];
    const tally = (key: (p: { co: string; hq: string; team: string }) => string) => {
      const m = new Map<string, { assigned: number; done: number; p: { co: string; hq: string; team: string } }>();
      list.forEach(([id, p]) => { const k = key(p); const e = m.get(k) || { assigned: 0, done: 0, p }; e.assigned++; if (done.has(id)) e.done++; m.set(k, e); });
      return [...m.values()];
    };
    participation = {
      assigned: list.length, done: list.filter(([id]) => done.has(id)).length,
      byCompany: tally((p) => p.co).map((e) => ({ co: e.p.co, assigned: e.assigned, done: e.done })).sort((a, b) => a.co.localeCompare(b.co, 'ko')),
      byOrg: tally((p) => `${p.co}|${p.hq}|${p.team}`).map((e) => ({ ...e.p, assigned: e.assigned, done: e.done })).sort((a, b) => a.co.localeCompare(b.co, 'ko') || a.hq.localeCompare(b.hq, 'ko') || a.team.localeCompare(b.team, 'ko')),
    };
  }

  return {
    ranAt: new Date().toISOString(), version: OO_RULES.version, session: { id: input.session.id, title: input.session.title }, company: input.company || '',
    n: rows.length, group, companies, units, unclassified, typeCounts, distributions, cross, texts, trivialTexts, keywords: kw, participation,
  };
}

/** 연도 비교: 같은 조직 키끼리 */
export function compareOo(prev: OoResult, cur: OoResult) {
  return cur.units.map((u) => {
    const p = prev.units.find((x) => x.key === u.key && x.level === u.level);
    return { name: u.name, level: u.level, prevX: p?.x ?? null, x: u.x, prevY: p?.y ?? null, y: u.y, prevType: p?.type ?? null, type: u.type };
  });
}
