// 조직도 다면 배정 자동 생성 검사
import { autoMulti, levelOf } from '../src/rosterTools';
import type { Assignment } from '../src/types';
let pass = 0, fail = 0;
const ok = (c: unknown, n: string, x?: unknown) => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, x ?? ''); } };
const p = (사번: string, 이름: string, 직책: string, 본부: string, 팀: string, 그룹사명 = '상상인'): Assignment =>
  ({ sessionId: 'C', 사번, 이름, 그룹사명, '본부(실)': 본부, 팀, 직책, '진단 구분': '일반' });
const people = [
  p('1', '대표', 'CEO', '', ''),
  p('2', '본부A', '본부장', '경영본부', ''), p('3', '본부B', '본부장', '영업본부', ''),
  p('4', '팀장1', '팀장', '경영본부', '인사팀'), p('5', '팀장2', '팀장', '경영본부', '재무팀'),
  p('6', '팀원1', '', '경영본부', '인사팀'), p('7', '팀원2', '', '경영본부', '인사팀'), p('8', '팀원3', '', '경영본부', '재무팀'),
  p('9', '타사팀장', '팀장', '경영본부', '인사팀', '엠아이텍'),
];
ok(levelOf('CEO') === 3 && levelOf('본부장') === 2 && levelOf('팀장') === 1 && levelOf('매니저') === 0, '직책 단계');
const r = autoMulti(people);
const of = (t: string) => r.rows.filter((x) => x['피진단자 사번'] === t);
const rel = (t: string, k: string) => of(t).filter((x) => x['피진단자와의 관계'] === k).map((x) => x.사번).sort();
ok(r.leaders === 5, '리더 5명(본부장 2, 팀장 3)', r.leaders);
ok(JSON.stringify(rel('4', '구성원')) === '["6","7"]' && JSON.stringify(rel('4', '상사')) === '["2"]' && JSON.stringify(rel('4', '동료')) === '["5"]' && JSON.stringify(rel('4', '본인')) === '["4"]', '팀장: 같은 팀 구성원·본부장 상사·같은 본부 팀장 동료');
ok(JSON.stringify(rel('2', '구성원')) === '["4","5"]' && JSON.stringify(rel('2', '상사')) === '["1"]' && JSON.stringify(rel('2', '동료')) === '["3"]', '본부장: 팀장 구성원·대표 상사·다른 본부장 동료');
ok(rel('9', '동료').length === 0 && rel('9', '구성원').length === 0 && r.noRater.some((x) => x.includes('타사팀장')), '다른 회사는 섞지 않고, 평가자 없는 리더는 알림');
ok(r.rows.every((x) => x['진단 구분'] === '다면'), '모두 다면');
console.log(`\n${pass} 통과 / ${fail} 실패`); process.exit(fail ? 1 : 0);
