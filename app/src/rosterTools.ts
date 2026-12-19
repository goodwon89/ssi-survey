// 명단 빠르게 만들기 — 지난 회차 명단 복사, 조직도(팀·직책)로 리더십 다면 배정 자동 생성
// 만든 명단은 엑셀 파일로 바꿔 기존 업로드 검토(parseAssignments)를 그대로 거친다.
import * as XLSX from 'xlsx';
import type { Assignment } from './types';

const COLS = ['그룹사명', '사번', '이름', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번', '이메일'] as const;

export function rowsToFile(rows: Partial<Assignment>[], name: string): File {
  const data = rows.map((r) => Object.fromEntries(COLS.map((c) => [c, (r as Record<string, string | undefined>)[c] ?? ''])));
  const ws = XLSX.utils.json_to_sheet(data, { header: [...COLS] });
  // 사번·생년월일 앞자리 0 보존
  Object.keys(ws).forEach((k) => { if (!k.startsWith('!') && ws[k].t === 'n') { ws[k].t = 's'; ws[k].v = String(ws[k].v); } });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '명단');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new File([buf], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function downloadRows(rows: Partial<Assignment>[], name: string) {
  const f = rowsToFile(rows, name);
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 한 사람당 한 줄(일반)로 */
export function peopleOf(rows: Assignment[]): Assignment[] {
  const m = new Map<string, Assignment>();
  rows.forEach((r) => { if (!m.has(r.사번)) m.set(r.사번, r); });
  return [...m.values()];
}

export function copyAsGeneral(rows: Assignment[]): Partial<Assignment>[] {
  return peopleOf(rows).map((r) => ({ ...r, '진단 구분': '일반', '피진단자와의 관계': '', '피진단자 성명': '', '피진단자 사번': '' }));
}

/** 직책 단계: 3 대표·CEO, 2 본부장급, 1 팀장급, 0 구성원 */
export function levelOf(title?: string): number {
  const t = title || '';
  if (/대표|CEO|사장/i.test(t)) return 3;
  if (/임원|본부장|실장|부문장|상무|전무|이사/.test(t)) return 2;
  if (/팀장|지점장|센터장|파트장|그룹장/.test(t)) return 1;
  return 0;
}

export interface AutoMultiResult { rows: Partial<Assignment>[]; leaders: number; noRater: string[] }

/**
 * 조직도로 다면 배정: 본인 + 상사(한 단계 위 리더) + 동료(같은 단계·같은 상위 조직, 최대 3명) + 구성원(아래 조직)
 * 팀장급: 구성원 = 같은 팀 구성원, 상사 = 같은 본부 본부장급, 동료 = 같은 본부 다른 팀장급
 * 본부장급: 구성원 = 같은 본부 팀장급(없으면 본부 구성원), 상사 = 같은 회사 대표, 동료 = 같은 회사 다른 본부장급
 */
export function autoMulti(people: Assignment[], peerMax = 3): AutoMultiResult {
  const rows: Partial<Assignment>[] = [];
  const noRater: string[] = [];
  const base = (p: Assignment): Partial<Assignment> => ({ ...p, '진단 구분': '다면', '피진단자와의 관계': '', '피진단자 성명': '', '피진단자 사번': '' });
  const add = (rater: Assignment, rel: string, t: Assignment) => rows.push({ ...base(rater), '피진단자와의 관계': rel, '피진단자 성명': t.이름, '피진단자 사번': t.사번 });
  const same = (a: Assignment, b: Assignment, k: '그룹사명' | '본부(실)' | '팀') => (a[k] || '') === (b[k] || '');
  let leaders = 0;
  for (const L of people) {
    const lv = levelOf(L.직책);
    if (lv !== 1 && lv !== 2) continue;
    leaders++;
    add(L, '본인', L);
    const coPeople = people.filter((p) => p.사번 !== L.사번 && same(p, L, '그룹사명'));
    let members: Assignment[], bosses: Assignment[], peers: Assignment[];
    if (lv === 1) {
      members = coPeople.filter((p) => levelOf(p.직책) === 0 && same(p, L, '본부(실)') && same(p, L, '팀'));
      bosses = coPeople.filter((p) => levelOf(p.직책) === 2 && same(p, L, '본부(실)'));
      peers = coPeople.filter((p) => levelOf(p.직책) === 1 && same(p, L, '본부(실)'));
    } else {
      members = coPeople.filter((p) => levelOf(p.직책) === 1 && same(p, L, '본부(실)'));
      if (!members.length) members = coPeople.filter((p) => levelOf(p.직책) === 0 && same(p, L, '본부(실)'));
      bosses = coPeople.filter((p) => levelOf(p.직책) === 3);
      peers = coPeople.filter((p) => levelOf(p.직책) === 2);
    }
    members.forEach((m) => add(m, '구성원', L));
    bosses.slice(0, 1).forEach((b) => add(b, '상사', L));
    peers.slice(0, peerMax).forEach((p) => add(p, '동료', L));
    if (!members.length && !bosses.length && !peers.length) noRater.push(`${L.이름}(${L.사번})`);
  }
  return { rows, leaders, noRater };
}
