// 미리보기 전용 SSI 1on1 가상 응답 — 실제 회사·인물·응답이 아닙니다.
import { OO_QUESTIONS } from '../oneonone';

type Profile = 'best' | 'nice' | 'neglect' | 'formal';
interface Team { co: string; hq: string; team: string; n: number; p: Profile }

// 가상 조직: 팀별로 4유형이 고르게 나오도록 설정
const TEAMS: Team[] = [
  { co: '가나캐피탈', hq: '영업본부', team: '영업1팀', n: 9, p: 'best' },
  { co: '가나캐피탈', hq: '영업본부', team: '영업2팀', n: 8, p: 'formal' },
  { co: '가나캐피탈', hq: '영업본부', team: '영업기획팀', n: 3, p: 'nice' },
  { co: '가나캐피탈', hq: '리스크본부', team: '심사팀', n: 7, p: 'neglect' },
  { co: '가나캐피탈', hq: '리스크본부', team: '여신관리팀', n: 6, p: 'nice' },
  { co: '다라바이오', hq: '연구소', team: '신약1팀', n: 10, p: 'nice' },
  { co: '다라바이오', hq: '연구소', team: '분석팀', n: 6, p: 'best' },
  { co: '다라바이오', hq: '생산본부', team: '품질팀', n: 8, p: 'formal' },
  { co: '다라바이오', hq: '생산본부', team: '생산1팀', n: 4, p: 'neglect' },
  { co: '다라바이오', hq: '생산본부', team: '생산2팀', n: 3, p: 'neglect' },
  { co: '마바네트웍스', hq: '사업본부', team: '플랫폼팀', n: 7, p: 'formal' },
  { co: '마바네트웍스', hq: '사업본부', team: '인프라팀', n: 6, p: 'neglect' },
  { co: '마바네트웍스', hq: '경영지원실', team: '', n: 5, p: 'best' },
  { co: '사아증권', hq: 'IB본부', team: 'IB1팀', n: 3, p: 'formal' },
];

const HELP = ['업무 우선순위를 같이 정리해 줘서 좋았다', '고민을 편하게 말할 수 있었다', '커리어 방향을 함께 이야기했다', '피드백을 구체적으로 받았다', '팀 상황을 이해하게 됐다', '없음'];
const WISH = ['일정을 미리 잡아 주면 좋겠다', '지시보다 질문을 더 해 주면 좋겠다', '평가 이야기만 하지 않았으면', '30분 정도 충분한 시간이 있었으면', '어젠다를 미리 공유하면 좋겠다', '조금 더 자주 했으면 좋겠다', ''];

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function answers(p: Profile, r: () => number, shift: number) {
  const pick = <T,>(xs: readonly T[], w: number[]) => { let t = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < xs.length; i++) { t -= w[i]; if (t <= 0) return xs[i]; } return xs[xs.length - 1]; };
  const regular = p === 'best' || p === 'formal';
  const good = p === 'best' || p === 'nice';
  const o = (id: string) => OO_QUESTIONS.find((q) => q.id === id)!.options!;
  const a: Record<string, unknown> = {
    q4: pick(o('q4'), [1, 2, 3, 2, 2]),
    q6: pick(o('q6'), regular ? [0.2, 0.6, 2, 5] : [2, 3, 1.5, 0.5]),
    q7: pick(o('q7'), regular ? [6, 2, 0.6] : [0.5, 2, 4]),
    q8: pick(o('q8'), regular ? [6, 2, 0.5, 0.2] : [1, 2, 2, 2]),
    q9: pick(o('q9'), [1, 4, 3, 1, 0.3]),
  };
  a.q10 = a.q6 === '0회' ? ['진행한 적 없음'] : [...new Set([pick(o('q10'), [6, 2, 1, 2, 0.2, 0]), ...(r() < 0.3 ? [pick(o('q10'), [1, 1, 1, 2, 0.1, 0])] : [])])];
  for (let i = 11; i <= 20; i++) {
    const mu = (good ? 4.7 : 3.3) + shift + (r() - 0.5) * 0.8;
    a['q' + i] = Math.max(1, Math.min(6, Math.round(mu + (r() - 0.5) * 2)));
  }
  // Q21 바뀌어야 할 점 · Q22 잘 되고 있는 점(방안 별첨 순서)
  if (r() < 0.6) a.q22 = HELP[Math.floor(r() * HELP.length)];
  const w = WISH[Math.floor(r() * WISH.length)];
  if (w) a.q21 = good ? w : WISH[1 + Math.floor(r() * 3)];
  return a;
}

/** 응답 행(oneonone 시트 열 순서) — 사번 없음 */
export function ooDemoRows(sessionId: string, date: string, seed: number, shift = 0, rate = 1): string[][] {
  const r = rng(seed);
  const out: string[][] = [];
  let k = 0;
  for (const t of TEAMS) {
    const pos = ['사원', '대리', '과장', '차장'];
    for (let i = 0; i < t.n; i++) {
      if (r() > rate) continue;
      const tenure = ['1년 미만', '1~3년', '3~5년', '5~10년', '10년 이상'][Math.floor(r() * 5)];
      out.push([`demo-${seed}-${k++}`, date, sessionId, t.co, t.hq, t.team, pos[Math.floor(r() * 4)], '팀원', 'N', tenure, JSON.stringify(answers(t.p, r, shift))]);
    }
    // 팀장 1명: 상위(본부장)와의 1on1 응답
    if (t.team && r() < rate) out.push([`demo-${seed}-${k++}`, date, sessionId, t.co, t.hq, t.team, '부장', '팀장', 'Y', '5~10년', JSON.stringify(answers(r() < 0.5 ? 'best' : 'nice', r, shift))]);
  }
  return out.sort(() => r() - 0.5);
}

/** 현재 회차 명단(가상) — 응답률 화면 확인용 */
export function ooDemoRoster(): { 사번: string; 이름: string; 그룹사명: string; '본부(실)': string; 팀: string; 직위: string; 직책: string; 입사일: string }[] {
  const out: ReturnType<typeof ooDemoRoster> = [];
  let k = 1;
  for (const t of TEAMS) {
    for (let i = 0; i < t.n; i++) out.push({ 사번: `OD${String(k++).padStart(4, '0')}`, 이름: `가상${k}(더미)`, 그룹사명: t.co, '본부(실)': t.hq, 팀: t.team, 직위: '대리', 직책: '팀원', 입사일: '2021-03-02' });
    if (t.team) out.push({ 사번: `OD${String(k++).padStart(4, '0')}`, 이름: `가상${k}(더미)`, 그룹사명: t.co, '본부(실)': t.hq, 팀: t.team, 직위: '부장', 직책: '팀장', 입사일: '2015-03-02' });
  }
  return out;
}
