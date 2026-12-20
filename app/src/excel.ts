import * as XLSX from 'xlsx';
import type { Assignment, Question, SurveyResult, SurveySession } from './types';
import { TOMO_WEIGHTS } from './analysis';

export { TOMO_WEIGHTS };

export const stamp = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}`;
};

export function textify(ws: XLSX.WorkSheet, rows: Record<string, unknown>[], textCols: string[]) {
  // 사번·생년월일 등은 텍스트로 (앞자리 0 보존)
  if (rows.length && textCols.length) {
    const head = Object.keys(rows[0]);
    const range = XLSX.utils.decode_range(ws['!ref'] as string);
    textCols.forEach((c) => {
      const ci = head.indexOf(c);
      if (ci < 0) return;
      for (let r = range.s.r; r <= range.e.r; r++) {
        const ref = XLSX.utils.encode_cell({ r, c: ci });
        if (ws[ref]) { ws[ref].t = 's'; ws[ref].z = '@'; ws[ref].v = String(ws[ref].v); }
      }
    });
  }
  return ws;
}

function write(rows: Record<string, unknown>[], sheet: string, file: string, textCols: string[] = [], guide?: (string | number)[][]) {
  const ws = textify(XLSX.utils.json_to_sheet(rows), rows, textCols);
  ws['!cols'] = Object.keys(rows[0] || {}).map((k) => ({ wch: Math.max(10, k.length * 2 + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  if (guide) {
    const g = XLSX.utils.aoa_to_sheet(guide);
    g['!cols'] = [{ wch: 18 }, { wch: 8 }, { wch: 70 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, g, '작성법');
  }
  XLSX.writeFile(wb, file);
}

/* ---------- 명단 양식 [작성법] 시트 ---------- */
const COMMON_COLS: (string | number)[][] = [
  ['열', '필수', '설명', '예'],
  ['그룹사명', '필수', '[계정·권한 관리 → 그룹사 목록]과 똑같이 적습니다. 다르면 업로드가 막힙니다.', '상상인'],
  ['사번', '필수', '로그인에 씁니다. 앞자리 0도 그대로 둡니다(텍스트 형식).', '2027001'],
  ['이름', '필수', '', '홍길동'],
  ['본부(실)', '필수', '결과를 묶는 단위입니다. 본부가 없는 회사는 회사명을 적어도 됩니다.', '경영지원본부'],
  ['팀', '권장', '본부 직속이면 비워 둡니다. 비우면 본부 단위로 묶입니다.', '인사팀'],
  ['직위', '권장', '교차 분석에 씁니다.', '과장'],
  ['직책', '필수', '팀장·본부장·대표처럼 리더 여부를 판단합니다. 리더가 아니면 비워 둡니다.', '팀장'],
  ['입사일', '권장', '근속 구간 분석에 씁니다. YYYY-MM-DD', '2015-03-01'],
  ['생년월일', '필수', '최초 로그인 확인용 6자리(YYMMDD). 결과 파일에는 들어가지 않습니다.', '900115'],
  ['진단 구분', '필수', "'일반' 또는 '다면'", '일반'],
  ['이메일', '선택', '자동 독려 메일을 받을 주소. 비우면 메일을 보내지 않습니다.', 'gildong@example.com'],
];
const GUIDE_1ON1: (string | number)[][] = [
  ['SSI 1on1 명단 작성법'],
  [],
  ['1. 누가 들어가나', '', '성과관리를 진행하는 그룹사의 전 구성원. 팀장·본부장도 넣습니다. 한 사람당 한 줄.'],
  ['2. 평가 대상은?', '', '적지 않습니다. 각자 "나와 1on1을 하는 직속 상사"에 대해 답합니다. 피진단자 열은 없습니다.'],
  ['3. 응답이 모이는 곳', '', '구성원 → 자기 팀 / 팀장 → 본부(본부장과의 1on1) / 본부장·임원 → 회사(대표와의 1on1) / 대표 → 그룹 합계만'],
  ['4. 5명 기준', '', '응답 5명 미만 팀은 본부로, 5명 미만 본부는 회사로 합쳐 봅니다. 회사도 5명 미만이면 유형 분류에서 빠집니다.'],
  ['5. 그래서 정확해야 할 열', '', '[본부(실)] [팀] [직책]. 팀장의 [팀]에는 자기가 이끄는 팀을 적습니다.'],
  ['6. 확인 방법', '', '업로드하면 저장 전 검토 화면에 "1on1 집계 미리보기"가 나옵니다. 저장한 뒤에도 회차 줄의 [집계 미리보기]로 볼 수 있습니다.'],
  ['7. 진단 구분', '', "모두 '일반'. '다면'으로 적으면 검토 화면에서 경고합니다."],
  [],
  ...COMMON_COLS,
  [],
  ['[명단] 시트 예시 읽는 법', '', '경영지원본부: 본부장 1, 인사팀(팀장 1 + 구성원 5), 재무팀(팀장 1 + 구성원 2)'],
  ['', '', '→ 인사팀 구성원 5명: "인사팀" 단위로 집계'],
  ['', '', '→ 재무팀 구성원 2명: 5명이 안 돼 본부로 합산. 팀장 2명(본부장과의 1on1)도 본부로 가서 본부는 4명'],
  ['', '', '→ 본부도 5명이 안 돼 회사로 합산. 본부장(대표와의 1on1)과 합쳐 회사 단위 5명으로 집계'],
];
const GUIDE_CULTURE: (string | number)[][] = [
  ['Group Survey 조직문화 명단 작성법'],
  [],
  ['1. 누가 들어가나', '', '진단에 참여하는 전 임직원. 한 사람당 한 줄.'],
  ['2. 진단 구분', '', "모두 '일반'. 피진단자 열은 비워 둡니다."],
  ['3. 지난 명단 쓰기', '', '관리 화면 [가져올 명단 → 명단 복사]로 지난 회차 명단을 가져와 입·퇴사자만 고칠 수 있습니다.'],
  ['4. 분석 단위', '', '그룹사 · 본부(실) · 팀. 응답 3명 미만 집단은 따로 보여 주지 않습니다.'],
  [],
  ...COMMON_COLS,
  ['직군·한국나이·성별·고용형태', '권장', '인구통계 분석에 씁니다.', '경영지원 / 35 / 남 / 정규직'],
];
const GUIDE_LEADER: (string | number)[][] = [
  ['Group Survey 리더십 다면진단 명단 작성법'],
  [],
  ['1. 한 줄의 뜻', '', '"이 사람(평가자)이 이 리더(피진단자)를 이 관계로 평가한다". 한 사람이 리더 3명을 평가하면 3줄입니다.'],
  ['2. 관계', '', '본인 / 상사 / 동료 / 구성원 중 하나. 리더마다 본인 1줄은 꼭 넣습니다.'],
  ['3. 피진단자 열', '', '[피진단자와의 관계] [피진단자 성명] [피진단자 사번]을 모두 채웁니다.'],
  ['4. 진단 구분', '', "모두 '다면'."],
  ['5. 자동으로 만들기', '', '관리 화면 [가져올 명단 → 조직도로 다면 배정 만들기]를 쓰면 팀·직책으로 본인·상사·동료(최대 3명)·구성원을 자동으로 만듭니다. 받은 엑셀에서 동료만 고쳐 다시 올리면 됩니다.'],
  ['6. 공개 기준', '', '리더별 결과는 평가자 3명 이상일 때만 냅니다.'],
  [],
  ...COMMON_COLS,
  ['피진단자와의 관계', '필수', '본인 / 상사 / 동료 / 구성원', '구성원'],
  ['피진단자 성명', '필수', '평가받는 리더 이름', '홍길동'],
  ['피진단자 사번', '필수', '평가받는 리더 사번', '2027001'],
];

async function readFirstSheet(file: File): Promise<Record<string, unknown>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  // [작성법] 시트는 건너뛰고 첫 데이터 시트를 읽음
  const name = wb.SheetNames.find((n) => n !== '작성법') || wb.SheetNames[0];
  const ws = wb.Sheets[name];
  return XLSX.utils.sheet_to_json(ws, { defval: '', raw: false });
}

/* ---------- 대상자 명단 ---------- */
export const ASSIGN_COLS = ['그룹사명', '사번', '이름', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번'] as const;

/** 명단 양식 — 기능별로 필요한 열만 + [작성법] 시트. 이메일은 독려 메일용(선택) */
export function downloadEmployeeTemplate(kind: 'culture' | 'leader' | '1on1' = 'culture') {
  const p = (사번: string, 이름: string, 본부: string, 팀: string, 직위: string, 직책: string, 생년월일: string, 이메일 = '') =>
    ({ 그룹사명: '상상인', 사번, 이름, '본부(실)': 본부, 팀, 직위, 직책, 입사일: '2018-03-02', 생년월일, '진단 구분': '일반', 이메일 });
  if (kind === '1on1') {
    write([
      p('2027001', '김본부', '경영지원본부', '', '상무', '본부장', '700101', 'bonbu@example.com'),
      p('2027002', '이인사', '경영지원본부', '인사팀', '부장', '팀장', '750202'),
      p('2027003', '박하나', '경영지원본부', '인사팀', '과장', '', '880303'),
      p('2027004', '최두리', '경영지원본부', '인사팀', '대리', '', '920404'),
      p('2027005', '정세나', '경영지원본부', '인사팀', '대리', '', '930505'),
      p('2027006', '강네리', '경영지원본부', '인사팀', '사원', '', '960606'),
      p('2027007', '조다섯', '경영지원본부', '인사팀', '사원', '', '970707'),
      p('2027008', '윤재무', '경영지원본부', '재무팀', '차장', '팀장', '780808'),
      p('2027009', '장하늘', '경영지원본부', '재무팀', '과장', '', '890909'),
      p('2027010', '임바다', '경영지원본부', '재무팀', '사원', '', '981010'),
    ], '명단', 'SSI_1on1_명단양식.xlsx', ['사번', '생년월일'], GUIDE_1ON1);
    return;
  }
  const extra = { 직군: '경영지원', 한국나이: '35', 성별: '남', 고용형태: '정규직' };
  if (kind === 'leader') {
    const L = { '진단 구분': '다면', '피진단자 성명': '이인사', '피진단자 사번': '2027002' };
    write([
      { ...p('2027002', '이인사', '경영지원본부', '인사팀', '부장', '팀장', '750202'), ...extra, ...L, '피진단자와의 관계': '본인' },
      { ...p('2027001', '김본부', '경영지원본부', '', '상무', '본부장', '700101'), ...extra, ...L, '피진단자와의 관계': '상사' },
      { ...p('2027008', '윤재무', '경영지원본부', '재무팀', '차장', '팀장', '780808'), ...extra, ...L, '피진단자와의 관계': '동료' },
      { ...p('2027003', '박하나', '경영지원본부', '인사팀', '과장', '', '880303'), ...extra, ...L, '피진단자와의 관계': '구성원' },
      { ...p('2027004', '최두리', '경영지원본부', '인사팀', '대리', '', '920404'), ...extra, ...L, '피진단자와의 관계': '구성원' },
    ], '명단', 'Group_Survey_리더십_명단양식.xlsx', ['사번', '생년월일', '피진단자 사번'], GUIDE_LEADER);
    return;
  }
  write([
    { ...p('2027002', '이인사', '경영지원본부', '인사팀', '부장', '팀장', '750202', 'insa@example.com'), ...extra },
    { ...p('2027003', '박하나', '경영지원본부', '인사팀', '과장', '', '880303'), ...extra },
  ], '명단', 'Group_Survey_조직문화_명단양식.xlsx', ['사번', '생년월일'], GUIDE_CULTURE);
}

export const normBirth = (v: unknown) => {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  if (d.length === 8) return d.slice(2);
  if (d.length === 5) return '0' + d;
  return d;
};

export interface Issue { row?: number; msg: string }
export interface UploadPreview {
  rows: Partial<Assignment>[];
  people: number;
  errors: Issue[];
  warnings: Issue[];
  byCompany: [string, number][];
  byRelation: [string, number][];
  targets: number;
  shortTargets: { 사번: string; 성명: string; 그룹사명: string; 상사: number; 동료: number; 구성원: number; 본인: number }[];
}

/** 다면 기준('26 해석 원칙): 상사 1명 · 동료 3명 이상 · 구성원 3명 이상 (본인 1건 별도) */
export const MULTI_RULE = { 상사: 1, 동료: 3, 구성원: 3 } as const;

/**
 * 명단 엑셀을 저장 전에 전부 검사합니다.
 * 오류(저장 불가)와 경고(저장 가능)를 행 번호와 함께 모아 돌려줍니다.
 * 기존 기능(다면 피진단자 사번 자동 보정, '부하'→'구성원')은 그대로 적용합니다.
 */
export async function parseAssignments(file: File, known: Assignment[], sessionType: '일반' | '다면', companies: string[]): Promise<UploadPreview> {
  const data = await readFirstSheet(file);
  const s = (v: unknown) => String(v ?? '').trim();
  const out: (Partial<Assignment> & { _row: number })[] = [];
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const RELS = ['본인', '상사', '동료', '구성원'];

  const head = data.length ? Object.keys(data[0]) : [];
  const missingCols = ['그룹사명', '사번', '이름', '생년월일', '진단 구분'].filter((c) => !head.includes(c));
  if (missingCols.length) errors.push({ msg: `필수 열이 없습니다: ${missingCols.join(', ')} ([양식 다운로드]로 받은 양식을 써 주세요)` });

  data.forEach((item, idx) => {
    const rowNum = idx + 2;
    const id = s(item['사번'] ?? item['no'] ?? item['ID'] ?? item['id']).toUpperCase();
    const name = s(item['이름'] ?? item['Name'] ?? item['name']);
    if (!id && !name) return; // 빈 줄
    if (!id || !name) { errors.push({ row: rowNum, msg: '사번과 이름을 모두 입력해 주세요.' }); return; }
    const surveyType = s(item['진단 구분']) || '일반';
    if (surveyType !== '일반' && surveyType !== '다면') { errors.push({ row: rowNum, msg: `진단 구분은 '일반' 또는 '다면'만 쓸 수 있습니다. (현재: ${surveyType})` }); return; }
    if (surveyType !== sessionType) errors.push({ row: rowNum, msg: `이 진단은 ${sessionType}진단인데 진단 구분이 '${surveyType}'입니다.` });
    const relation = s(item['피진단자와의 관계']).replace(/^부하$/, '구성원');
    const targetName = s(item['피진단자 성명']);
    let targetId = s(item['피진단자 사번']).toUpperCase();

    if (surveyType === '다면' && targetId === id && targetName && targetName !== name) {
      const other = data.find((o) => s(o['이름'] ?? o['Name']) === targetName && s(o['사번']).toUpperCase() !== id);
      const fallback = known.find((e) => e.이름 === targetName && e.사번 !== id);
      const real = other ? s(other['사번']).toUpperCase() : fallback?.사번;
      if (real) { warnings.push({ row: rowNum, msg: `피진단자 사번이 평가자 본인 사번으로 되어 있어 ${targetName}(${real})으로 고쳤습니다.` }); targetId = real; }
    }
    if (surveyType === '다면') {
      if (!relation || !targetName || !targetId) errors.push({ row: rowNum, msg: "다면진단은 '피진단자와의 관계', '피진단자 성명', '피진단자 사번'을 모두 입력해야 합니다." });
      else if (!RELS.includes(relation)) errors.push({ row: rowNum, msg: `피진단자와의 관계는 본인 / 상사 / 동료 / 구성원 중 하나여야 합니다. (현재: ${relation})` });
      else if (relation === '본인' && targetId !== id) errors.push({ row: rowNum, msg: "관계가 '본인'인데 피진단자 사번이 평가자 사번과 다릅니다." });
      else if (relation !== '본인' && targetId === id) errors.push({ row: rowNum, msg: `관계가 '${relation}'인데 피진단자 사번이 평가자 본인입니다.` });
    }
    const birth = normBirth(item['생년월일']);
    if (birth.length !== 6) errors.push({ row: rowNum, msg: `생년월일을 6자리(예: 900115)로 입력해 주세요. (현재: ${s(item['생년월일']) || '빈칸'})` });
    const company = s(item['그룹사명']);
    if (!company) errors.push({ row: rowNum, msg: '그룹사명이 비어 있습니다. 로그인할 때 그룹사를 확인합니다.' });
    else if (!companies.includes(company)) errors.push({ row: rowNum, msg: `그룹사 목록에 없는 이름입니다: ${company}. 오타를 고치거나, 새 그룹사면 [계정·권한 관리 → 그룹사 목록]에 먼저 추가해 주세요.` });
    const email = s(item['이메일']).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) warnings.push({ row: rowNum, msg: `이메일 형식이 아닙니다: ${email} (독려 메일에서 빠집니다)` });

    out.push({
      _row: rowNum,
      사번: id, 이름: name, 그룹사명: company, '본부(실)': s(item['본부(실)']), 팀: s(item['팀']), 직위: s(item['직위']), 직책: s(item['직책']),
      입사일: s(item['입사일']), 직군: s(item['직군']), 한국나이: s(item['한국나이']), 성별: s(item['성별']), 고용형태: s(item['고용형태']), 생년월일: birth,
      '진단 구분': surveyType as '일반' | '다면', '피진단자와의 관계': relation, '피진단자 성명': targetName, '피진단자 사번': targetId, 이메일: email,
    });
  });

  // 같은 사번인데 이름·생년월일·그룹사가 다른 경우
  const byId = new Map<string, typeof out>();
  out.forEach((r) => byId.set(r.사번!, [...(byId.get(r.사번!) || []), r]));
  byId.forEach((rs, id) => {
    const f = rs[0];
    const diff = (['이름', '생년월일', '그룹사명'] as const).filter((k) => rs.some((r) => r[k] !== f[k]));
    if (diff.length) errors.push({ row: rs.find((r) => diff.some((k) => r[k] !== f[k]))!._row, msg: `사번 ${id}의 ${diff.join('·')}이(가) 행마다 다릅니다.` });
  });

  // 중복 행 제거
  const seen = new Set<string>();
  const rows = out.filter((r) => {
    const k = [r.사번, r['진단 구분'], r['피진단자 사번'], r['피진단자와의 관계']].join('|');
    if (seen.has(k)) { warnings.push({ row: r._row, msg: '같은 내용의 행이 이미 있어 하나만 저장합니다.' }); return false; }
    seen.add(k);
    return true;
  });

  // 다면 기준
  const shortTargets: UploadPreview['shortTargets'] = [];
  let targets = 0;
  if (sessionType === '다면') {
    const byTarget = new Map<string, typeof rows>();
    rows.filter((r) => r['진단 구분'] === '다면' && r['피진단자 사번']).forEach((r) => byTarget.set(r['피진단자 사번']!, [...(byTarget.get(r['피진단자 사번']!) || []), r]));
    targets = byTarget.size;
    byTarget.forEach((rs, tid) => {
      const c = (rel: string) => rs.filter((r) => r['피진단자와의 관계'] === rel).length;
      const v = { 상사: c('상사'), 동료: c('동료'), 구성원: c('구성원'), 본인: c('본인') };
      if (!v.본인) warnings.push({ msg: `${rs[0]['피진단자 성명']}(${tid}): 본인 평가 행이 없습니다.` });
      if (v.상사 < MULTI_RULE.상사 || v.동료 < MULTI_RULE.동료 || v.구성원 < MULTI_RULE.구성원) {
        const who = rows.find((r) => r.사번 === tid);
        shortTargets.push({ 사번: tid, 성명: rs[0]['피진단자 성명'] || '', 그룹사명: who?.그룹사명 || '', ...v });
      }
    });
    if (shortTargets.length) warnings.push({ msg: `다면 기준(상사 ${MULTI_RULE.상사}·동료 ${MULTI_RULE.동료}·구성원 ${MULTI_RULE.구성원}명 이상)에 못 미치게 배정된 리더 ${shortTargets.length}명이 있습니다. 아래 목록을 확인해 주세요.` });
  }

  const count = (key: (r: Partial<Assignment>) => string, uniqPeople: boolean) => {
    const m = new Map<string, Set<string> | number>();
    rows.forEach((r) => {
      const k = key(r);
      if (uniqPeople) { const set = (m.get(k) as Set<string>) || new Set<string>(); set.add(r.사번!); m.set(k, set); }
      else m.set(k, ((m.get(k) as number) || 0) + 1);
    });
    return [...m.entries()].map(([k, v]) => [k, typeof v === 'number' ? v : v.size] as [string, number]).sort((a, b) => b[1] - a[1]);
  };

  if (!rows.length && !errors.length) errors.push({ msg: '엑셀 파일 형식이 올바르지 않거나 유효한 데이터가 없습니다.' });

  return {
    rows: rows.map(({ _row, ...r }) => { void _row; return r; }),
    people: new Set(rows.map((r) => r.사번)).size,
    errors, warnings,
    byCompany: count((r) => r.그룹사명 || '미지정', true),
    byRelation: sessionType === '다면' ? count((r) => r['피진단자와의 관계'] || '-', false) : [],
    targets, shortTargets,
  };
}

/* ---------- 문항 ---------- */
export function downloadQuestionTemplate() {
  write([
    { ID: 'q1', Type: 'score', Text: '예시 문항입니다.', Options: '', 구분: '방향성', 측정요소: '비전 공유', 해석방향: '정방향' },
    { ID: 'q2', Type: 'choice', Text: '선택형 문항입니다.', Options: '매우 그렇다, 그렇다, 보통이다, 그렇지 않다, 매우 그렇지 않다', 구분: '', 측정요소: '', 해석방향: '' },
    { ID: 'q3', Type: 'text', Text: '주관식 문항입니다 (자유 의견).', Options: '', 구분: '서술형 피드백', 측정요소: '', 해석방향: '서술형' },
  ], 'Questions', 'question_template.xlsx');
}

export async function parseQuestions(file: File): Promise<Question[]> {
  const data = await readFirstSheet(file);
  return data.map((item, idx) => {
    const t = String(item['Type'] ?? item['type'] ?? '').toLowerCase();
    const type = (['score', 'choice', 'text'].includes(t) ? t : 'text') as Question['type'];
    const opts = String(item['Options'] ?? item['options'] ?? '').trim();
    return {
      id: String(item['ID'] || item['id'] || `q${idx + 1}`),
      type,
      text: String(item['Text'] || item['text'] || '문항 내용이 없습니다.'),
      options: opts ? opts.split(',').map((o) => o.trim()) : undefined,
      area: String(item['구분'] ?? item['Area'] ?? '').trim() || undefined,
      factor: String(item['측정요소'] ?? item['Factor'] ?? '').trim() || undefined,
      direction: String(item['해석방향'] ?? item['Direction'] ?? '').trim() || undefined,
    };
  });
}

/* ---------- 결과 · 미참여자 ---------- */
const BASE_INFO = ['그룹사명', '본부(실)', '팀', '직위', '직책', '성별', '고용형태', '한국나이', '직군', '입사일'];

// 총동기지수(ToMo) 가중치는 analysis.ts 한 곳에서 관리('26 보고서와 같은 산식, 2026-12-03 확인)
/** 품질 표시 기준 */
export const QUALITY_RULE = { secPerItem: 2, sameRatio: 0.9 } as const;

function quality(session: SurveySession, r: SurveyResult) {
  const scores = session.questions.filter((q) => q.type === 'score').map((q) => Number(r.answers[q.id])).filter((n) => !Number.isNaN(n));
  const freq = new Map<number, number>();
  scores.forEach((n) => freq.set(n, (freq.get(n) || 0) + 1));
  const top = scores.length ? Math.max(...freq.values()) / scores.length : 0;
  const mins = r.startedAt ? (new Date(r.timestamp).getTime() - new Date(r.startedAt).getTime()) / 60000 : NaN;
  const secPer = Number.isFinite(mins) ? (mins * 60) / Math.max(1, session.questions.length) : NaN;
  const flags: string[] = [];
  if (Number.isFinite(secPer) && secPer < QUALITY_RULE.secPerItem) flags.push('빠른 응답');
  if (top >= QUALITY_RULE.sameRatio) flags.push('일자형');
  return {
    '응답 시작': r.startedAt ? new Date(r.startedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '',
    '소요(분)': Number.isFinite(mins) ? Math.round(mins * 10) / 10 : '',
    '문항당(초)': Number.isFinite(secPer) ? Math.round(secPer * 10) / 10 : '',
    '최다 동일점수 비율': scores.length ? Math.round(top * 100) / 100 : '',
    '품질 확인': flags.join(', '),
  };
}

function tomo(session: SurveySession, r: SurveyResult): number | '' {
  const items = session.questions.filter((q) => q.area === '총동기지수' && q.factor && q.factor in TOMO_WEIGHTS);
  if (items.length !== 6) return '';
  let sum = 0;
  for (const q of items) {
    const v = Number(r.answers[q.id]);
    if (Number.isNaN(v)) return '';
    sum += v * TOMO_WEIGHTS[q.factor!];
  }
  return Math.round(sum * 100) / 100;
}

export function exportResults(session: SurveySession, results: SurveyResult[]) {
  const multi = session.surveyType === '다면';
  const hasTomo = session.questions.filter((q) => q.area === '총동기지수').length === 6;
  const rows = results.map((r) => {
    const info = r.employeeInfo || {};
    const row: Record<string, unknown> = { 제출일시: new Date(r.timestamp).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }), 사번: r.empId, 이름: r.name };
    BASE_INFO.forEach((k) => (row[k] = info[k] || ''));
    if (multi) {
      row['진단 구분'] = '다면';
      row['피진단자 사번'] = r.targetEmpId || '';
      row['피진단자 성명'] = r.targetEmpName || '';
      row['피진단자와의 관계'] = r.relation || '';
    } else row['진단 구분'] = '일반';
    session.questions.forEach((q) => (row[q.id] = r.answers[q.id] ?? ''));
    if (hasTomo) row['총동기지수(ToMo)'] = tomo(session, r);
    Object.assign(row, quality(session, r));
    return row;
  });

  const code = session.questions.map((q, i) => ({
    번호: i + 1, 문항ID: q.id, 구분: q.area || '', 측정요소: q.factor || '', 해석방향: q.direction || (q.type === 'text' ? '서술형' : '정방향'),
    유형: q.type === 'score' ? '6점 척도' : q.type === 'choice' ? '선택형' : '서술형', 문항: q.text,
  }));
  const notes = [
    { 항목: '진단', 내용: `${session.title} (${session.id}) · ${session.startDate} ~ ${session.endDate}` },
    { 항목: '척도', 내용: '1 전혀 그렇지 않다 · 2 그렇지 않다 · 3 다소 그렇지 않다 · 4 다소 그렇다 · 5 그렇다 · 6 매우 그렇다' },
    ...(hasTomo ? [{ 항목: '총동기지수(ToMo)', 내용: '즐거움×10 + 의미×5 + 성장×1.66 − 정서적 압박×1.66 − 경제적 압박×5 − 타성×10 (원점수, 6점 척도). 출처: Doshi & McGregor, Primed to Perform(2015). 2026 보고서와 같은 산식' }] : []),
    { 항목: '소요(분)', 내용: '서약을 마치고 문항을 보기 시작한 시각부터 제출까지. 중간에 나갔다 다시 들어온 경우 그 시간도 포함' },
    { 항목: '품질 확인 · 빠른 응답', 내용: `전체 문항 기준 문항당 ${QUALITY_RULE.secPerItem}초 미만` },
    { 항목: '품질 확인 · 일자형', 내용: `점수 문항 중 같은 점수가 ${QUALITY_RULE.sameRatio * 100}% 이상` },
    { 항목: '해석 방향', 내용: "'부정 동기'는 총동기지수에서 빼는 문항, '디레일러 긍정 진술'은 점수가 높을수록 디레일러 위험이 낮다는 뜻(역채점 불필요)" },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, textify(XLSX.utils.json_to_sheet(rows), rows, ['사번', '피진단자 사번']), '결과');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(code), '문항설명');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(notes), '산식·기준');
  XLSX.writeFile(wb, `${session.title}_참여결과_${stamp()}.xlsx`);
}

export function exportIncomplete(session: SurveySession, list: Assignment[]) {
  const multi = session.surveyType === '다면';
  const rows = list.map((e) => {
    const row: Record<string, unknown> = { 사번: e.사번, 이름: e.이름 };
    BASE_INFO.forEach((k) => (row[k] = (e as unknown as Record<string, string>)[k] || ''));
    if (multi) {
      row['진단 구분'] = '다면';
      row['피진단자 사번'] = e['피진단자 사번'] || '';
      row['피진단자 성명'] = e['피진단자 성명'] || '';
      row['피진단자와의 관계'] = e['피진단자와의 관계'] || '';
    } else row['진단 구분'] = '일반';
    return row;
  });
  write(rows, 'Incomplete', `${session.title}_미참여자명단_${stamp()}.xlsx`, ['사번', '피진단자 사번']);
}
