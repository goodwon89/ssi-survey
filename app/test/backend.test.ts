// Code.gs 시나리오 검사 — 실제 코드를 메모리 시트 위에서 실행
import { readFileSync } from 'node:fs';
import { createGasRuntime, type Store } from '../src/mock/gasShim';
import { PRESETS } from '../src/seed';
import { OO_PRESET } from '../src/oneonone';

let pass = 0, fail = 0;
const ok = (cond: unknown, name: string, extra?: unknown) => {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, extra ?? ''); }
};

const store: Store = { sheets: [] };
const gas = createGasRuntime(store, () => {}).load(readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8'));
gas.setup();

const kst = (o: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + o * 86400000));
const C = gas.call as (b: Record<string, unknown>) => { ok: boolean; data?: any; error?: string; code?: string };

console.log('관리자');
const boot = gas.bootstrapMaster_('HR@SSI.test', '총괄');
ok(/#\/invite\/[a-z0-9]{40,}$/.test(boot.link), '총괄관리자 설정 링크(스프레드시트 메뉴)');
ok(!C({ action: 'staffLogin', id: 'hr@ssi.test', password: 'whatever-123' }).ok, '비밀번호 정하기 전에는 로그인 불가');
ok(C({ action: 'checkInvite', token: boot.token }).data.name === '총괄', '링크 확인');
ok(C({ action: 'acceptInvite', token: boot.token, password: 'short1' }).error?.includes('12자'), '12자 미만 거부');
const acc = C({ action: 'acceptInvite', token: boot.token, password: 'Master-pass-2027' });
ok(acc.ok && acc.data.role === 'staff' && acc.data.user.access.master && acc.data.user.access.group === 'admin', '링크로 비밀번호 설정 → 바로 로그인(총괄·관리 권한)');
ok(C({ action: 'acceptInvite', token: boot.token, password: 'Master-pass-2027' }).error?.includes('만료'), '링크는 한 번만');
const al = C({ action: 'staffLogin', id: 'HR@ssi.TEST', password: 'Master-pass-2027' });
ok(al.ok && al.data.user.roleLabel === '인재경영실', '이메일 로그인(대소문자 무관)');
const AT = al.data.token;
ok(!C({ action: 'staffLogin', id: 'hr@ssi.test', password: 'wrong-pass-0000' }).ok, '틀린 비밀번호 거부');

const mk = (id: string, title: string, p: typeof PRESETS.조직문화 | typeof PRESETS.리더십, start = kst(-1), end = kst(10)) =>
  C({ action: 'saveSession', token: AT, session: { id, title, ...p, startDate: start, endDate: end, createdAt: '' } });
ok(mk('C27', '조직문화', PRESETS.조직문화).ok, '세션 저장(조직문화)');
ok(mk('L27', '리더십', PRESETS.리더십).ok, '세션 저장(리더십)');
mk('OLD', '지난 진단', PRESETS.조직문화, kst(-30), kst(-5));

const person = (사번: string, 이름: string, 그룹사명: string, 생년월일: string) => ({ 사번, 이름, 그룹사명, 직위: '과장', 팀: '인사팀', 생년월일 });
const up1 = C({ action: 'uploadAssignments', token: AT, sessionId: 'C27', rows: [
  { ...person('a001', '가나다', '상상인', '900115'), '진단 구분': '일반' },
  { ...person('B002', '라마바', '엠아이텍', '10115'), '진단 구분': '일반' }, // 2001년생, 앞 0 빠짐
] });
ok(up1.ok && up1.data.length === 2, '명단 업로드');
ok(up1.data[0]['사번'] === 'A001', '사번 대문자 정규화');
ok(up1.data[1]['생년월일'] === '010115', '생년월일 앞자리 0 복원');
C({ action: 'uploadAssignments', token: AT, sessionId: 'L27', rows: [
  { ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': '사바아', '피진단자 사번': 'C003' },
  { ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '다면', '피진단자와의 관계': '본인', '피진단자 성명': '가나다', '피진단자 사번': 'A001' },
] });
C({ action: 'uploadAssignments', token: AT, sessionId: 'OLD', rows: [{ ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '일반' }] });

console.log('임직원 로그인');
ok(C({ action: 'login', company: '상상인', empId: 'ZZZ', secret: '900115' }).error?.includes('등록되지 않은 사번'), '미등록 사번');
ok(C({ action: 'login', company: '엠아이텍', empId: 'A001', secret: '900115' }).error?.includes('그룹사와 사번'), '그룹사 불일치');
ok(C({ action: 'login', company: '상상인', empId: 'a001', secret: '900116' }).error?.includes('생년월일이 일치하지'), '생년월일 불일치');
const l1 = C({ action: 'login', company: '상상인', empId: 'a001', secret: '1990-01-15' });
ok(l1.ok && l1.data.status === 'needPassword', '생년월일(다른 표기) 확인 → 비밀번호 설정 단계');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'short1' }).error?.includes('8자'), '짧은 비밀번호 거부');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'onlyletters' }).error?.includes('영문과 숫자'), '숫자 없는 비밀번호 거부');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'pw900115x' }).error?.includes('생년월일'), '생년월일 포함 거부');
const sp = C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'Hello2027', consent: true });
ok(sp.ok && sp.data.token, '비밀번호 설정 후 바로 로그인');
ok(!C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'Again2027', consent: true }).ok, '설정 토큰 재사용 불가');
ok(C({ action: 'login', company: '상상인', empId: 'A001', secret: '900115' }).error?.includes('비밀번호가 일치하지'), '설정 후에는 생년월일로 로그인 불가');
const l2 = C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Hello2027' });
ok(l2.ok && l2.data.status === 'ok', '설정한 비밀번호로 로그인');
const UT = l2.data.token;

console.log('권한');
ok(C({ action: 'exportResults', token: UT, sessionId: 'C27' }).code === 'AUTH', '임직원 토큰으로 결과 조회 불가');
ok(C({ action: 'adminLoad', token: 'bogus' }).code === 'AUTH', '잘못된 토큰 거부');

console.log('대시보드 · 제출');
const d = C({ action: 'dashboard', token: UT }).data;
ok(d.length === 2, '진행 중 + 배정된 진단만 노출(지난 진단 제외)', d.map((x: any) => x.session.id));
const lead = d.find((x: any) => x.session.id === 'L27');
ok(lead.targets.length === 2 && lead.targets.every((t: any) => !t.submitted), '다면 대상 2건');
ok(C({ action: 'getSession', token: UT, sessionId: 'OLD' }).error?.includes('참여할 수 없는'), '기간 지난 진단 열기 불가');
const sess = C({ action: 'getSession', token: UT, sessionId: 'C27' }).data;
ok(sess.questions.length === 44, '조직문화 44문항');
const full: Record<string, number> = {};
sess.questions.forEach((q: any) => (full[q.id] = 4));
const partial = { ...full }; delete partial.q44;
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: partial }).error?.includes('모든 문항에 응답'), '미응답 1개 → 제출 거부(3점 자동 채움 없음)');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: { ...full, q1: 7 } }).error?.includes('점수 응답'), '범위 밖 점수 거부');
const st = new Date(Date.now() - 7 * 60000).toISOString();
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full, startedAt: st }).ok, '전체 응답 제출(시작 시각 포함)');
ok(C({ action: 'exportResults', token: AT, sessionId: 'C27' }).data[0].startedAt === st, '응답 시작 시각 저장');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full }).error?.includes('이미 제출'), '중복 제출 거부');

const ls = C({ action: 'getSession', token: UT, sessionId: 'L27' }).data;
const la: Record<string, string | number> = {};
ls.questions.forEach((q: any) => (la[q.id] = q.type === 'text' ? '의견 '.repeat(200) : 5));
ok(C({ action: 'submit', token: UT, sessionId: 'L27', targetEmpId: 'C999', relation: '구성원', answers: la }).error?.includes('대상자(배정)가 아닙니다'), '배정 안 된 피진단자 거부');
ok(C({ action: 'submit', token: UT, sessionId: 'L27', targetEmpId: 'c003', relation: '구성원', answers: la, startedAt: 'not-a-date' }).ok, '다면 제출(구성원)');
const d2 = C({ action: 'dashboard', token: UT }).data;
ok(d2.find((x: any) => x.session.id === 'C27').general.submitted, '일반 제출 표시');
ok(d2.find((x: any) => x.session.id === 'L27').targets.filter((t: any) => t.submitted).length === 1, '다면 1/2 완료 표시');

console.log('관리자 결과');
const ex = C({ action: 'exportResults', token: AT, sessionId: 'L27' }).data;
ok(ex.length === 1 && String(ex[0].answers.q29).length === 500, '서술형 500자 제한');
ok(!ex[0].startedAt, '잘못된 시작 시각은 저장하지 않음');
ok(!('생년월일' in ex[0].employeeInfo), '결과에 생년월일 미포함');
const ce = C({ action: 'exportResults', token: AT, sessionId: 'C27' }).data[0];
ok(!('피진단자 사번' in ce.employeeInfo) && ce.employeeInfo['진단 구분'] === '일반', '일반진단 결과에 피진단자 정보 없음');
const sub = C({ action: 'submissions', token: AT, sessionId: 'L27' }).data;
ok(sub.length === 1 && !('answers' in sub[0]), '참여 현황은 제출 여부만');
ok(C({ action: 'deleteResult', token: AT, sessionId: 'C27', empId: 'A001' }).ok, '응답 삭제');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full }).ok, '삭제 후 재응답 가능');

console.log('지난 진단 가져오기');
{
  const imp = (sessionId: string, results: unknown[], token = AT) => C({ action: 'importResults', token, sessionId, results });
  ok(!imp('NONE', [{ empId: 'x' }]).ok, '세션이 없으면 거부');
  ok(!C({ action: 'importResults', token: 'bad', sessionId: 'OLD', results: [] }).ok, '관리자 토큰 필요');
  const r1 = imp('OLD', [
    { empId: 'h001', name: '가', timestamp: '2026-07-01T11:17:31.000Z', employeeInfo: { 그룹사명: '상상인', 팀: '인사팀', 생년월일: '900101', 직책: '팀원' }, answers: { q1: 5, q2: 9, q3: '', q39: 4 } },
    { empId: 'H001', answers: { q1: 3 } },
    { empId: '', answers: { q1: 3 } },
  ]);
  ok(r1.ok && r1.data.added === 1 && r1.data.skipped === 2, '추가 1건, 중복·빈 사번 건너뜀', r1);
  const ex = C({ action: 'exportResults', token: AT, sessionId: 'OLD' }).data.find((x: any) => x.empId === 'H001');
  ok(ex && ex.answers.q1 === 5 && ex.answers.q2 === undefined && ex.answers.q39 === 4, '문항 값 재검사(범위 밖·빈 값 제외)', ex);
  ok(ex.employeeInfo['그룹사명'] === '상상인' && ex.employeeInfo['생년월일'] === undefined && ex.timestamp === '2026-07-01T11:17:31.000Z', '소속 보존·생년월일 제외·제출 시각 유지');
  ok(imp('OLD', [{ empId: 'h001', answers: { q1: 1 } }]).data.added === 0, '다시 가져와도 중복 추가 안 됨');
  const rm = imp('L27', [
    { empId: 'p1', targetEmpId: 't1', relation: '구성원', answers: { q1: 4, q29: '좋음' } },
    { empId: 'p1', targetEmpId: 't1', relation: '팀장', answers: { q1: 4 } },
  ]);
  ok(rm.data.added === 1 && rm.data.skipped === 1, '다면: 관계 값 검사');
  ok(!imp('OLD', new Array(501).fill({ empId: 'z' })).ok, '한 번에 500건 제한');
}

console.log('분석 스냅샷');
{
  const big = 'x'.repeat(90000);
  const parts = big.match(/.{1,40000}/g)!;
  ok(!C({ action: 'saveSnapshot', token: AT, label: '', parts }).ok, '이름 없으면 거부');
  ok(!C({ action: 'saveSnapshot', token: AT, label: 'a', parts: ['y'.repeat(45001)] }).ok, '조각 크기 제한');
  const sv = C({ action: 'saveSnapshot', token: AT, label: '27 오너 보고', parts });
  ok(sv.ok && sv.data.length === 1 && sv.data[0].size === 90000, '저장·목록(조각 3개 합)', sv);
  const id = sv.data[0].id;
  ok(C({ action: 'getSnapshot', token: AT, id }).data === big, '조각 순서대로 다시 합침');
  ok(!C({ action: 'getSnapshot', token: 'bad', id }).ok, '관리자 토큰 필요');
  ok(C({ action: 'deleteSnapshot', token: AT, id }).data.length === 0, '삭제');
}

console.log('SSI 1on1');
{
  ok(C({ action: 'saveSession', token: AT, session: { id: 'O27', title: 'SSI 1on1', ...OO_PRESET, startDate: kst(-1), endDate: kst(10), createdAt: '' } }).ok, '1on1 회차 저장');
  C({ action: 'uploadAssignments', token: AT, sessionId: 'O27', rows: [
    { ...person('A001', '가나다', '상상인', '900115'), '본부(실)': '경영본부', 직책: '팀원', 입사일: '2021-03-02', '진단 구분': '일반' },
    { ...person('Q900', '나다라', '상상인', '880101'), '본부(실)': '경영본부', 직책: '팀장', 입사일: '2010-01-01', '진단 구분': '일반' },
    { ...person('Q901', '다라마', '엠아이텍', '870101'), '진단 구분': '일반' },
  ] });
  const dd = C({ action: 'dashboard', token: UT }).data.find((x: any) => x.session.id === 'O27');
  ok(dd && dd.general && dd.general.submitted === false, '대시보드에 1on1 표시');
  const qs = C({ action: 'getSession', token: UT, sessionId: 'O27' }).data.questions;
  ok(qs.length === 18 && qs.find((q: any) => q.id === 'q10').type === 'multi', '1on1 18문항(Q1~3·Q5는 명단 값), Q10 복수 선택');
  const ans: Record<string, unknown> = { q4: '1년~2년', q6: '3회 이상', q7: '정기 일정으로 등록되어 있다', q8: '1개월 이내', q9: '30~60분', q10: ['대면', '식사·티타임'] };
  for (let i = 11; i <= 20; i++) ans['q' + i] = 5;
  ok(C({ action: 'submit', token: UT, sessionId: 'O27', answers: { ...ans, q6: '5회' } }).error?.includes('선택형'), '보기에 없는 값 거부');
  ok(C({ action: 'submit', token: UT, sessionId: 'O27', answers: { ...ans, q10: ['대면', '없는 형식'] } }).error?.includes('선택형'), '복수 선택도 보기 검사');
  ok(C({ action: 'submit', token: UT, sessionId: 'O27', answers: { ...ans, q10: [] } }).error?.includes('모든 문항'), '복수 선택 비우면 거부');
  const sub = C({ action: 'submit', token: UT, sessionId: 'O27', answers: { ...ans, q21: 'x'.repeat(300) } });
  ok(sub.ok, '서술형(선택) 비워도·길어도 제출', sub);
  ok(C({ action: 'submit', token: UT, sessionId: 'O27', answers: ans }).error?.includes('이미 제출'), '중복 제출 거부');
  const rows = C({ action: 'oneOnOneResults', token: AT, sessionId: 'O27' }).data;
  ok(rows.length === 1 && rows[0].그룹사명 === '상상인' && rows[0].직책자 === 'N' && rows[0].근속 && rows[0].answers.q21.length === 200, '응답 저장(서술형 200자 제한, 근속 구간)', rows[0]);
  const raw = gas.readAll_('oneonone')[0];
  ok(!JSON.stringify(raw).includes('A001') && !JSON.stringify(raw).includes('가나다') && /^\d{4}-\d{2}-\d{2}$/.test(raw.date), '응답 시트에 사번·이름 없음, 날짜만');
  const par = gas.readAll_('participation');
  ok(par.length === 1 && par[0]['사번'] === 'A001' && !('answers' in par[0]), '참여 기록에는 응답 내용 없음');
  ok(C({ action: 'submissions', token: AT, sessionId: 'O27' }).data[0].empId === 'A001', '참여 현황은 참여 기록 기준');
  ok(C({ action: 'dashboard', token: UT }).data.find((x: any) => x.session.id === 'O27').general.submitted === true, '제출 후 참여 완료 표시');
  ok(!C({ action: 'oneOnOneResults', token: UT, sessionId: 'O27' }).ok, '임직원 토큰으로 1on1 응답 조회 불가');
  const hs = C({ action: 'hubStats', token: AT }).data.find((x: any) => x.sessionId === 'O27');
  ok(hs.assigned === 3 && hs.done === 1, '허브 응답률(1on1)', hs);

  console.log('HR 담당자 계정 · 권한');
  ok(C({ action: 'register', email: 'kim@ssi.test', name: '김담당', requestedCompany: '상상인', password: 'short' }).error?.includes('12자'), '가입: 비밀번호 규칙');
  ok(C({ action: 'register', email: 'kim@ssi.test', name: '김담당', requestedCompany: '없는회사', password: 'Affiliate-2027x' }).error?.includes('소속'), '가입: 소속 확인');
  ok(C({ action: 'register', email: 'kim@ssi.test', name: '김담당', requestedCompany: '상상인', password: 'Affiliate-2027x' }).ok, '회원가입 신청');
  ok(C({ action: 'register', email: 'KIM@ssi.test', name: '김담당', requestedCompany: '상상인', password: 'Affiliate-2027x' }).error?.includes('이미'), '중복 신청 거부');
  ok(C({ action: 'staffLogin', id: 'kim@ssi.test', password: 'Affiliate-2027x' }).error?.includes('승인'), '승인 전 로그인 불가');
  const users = C({ action: 'listUsers', token: AT }).data;
  const kim = users.find((u: any) => u.email === 'kim@ssi.test');
  ok(users[0].status === 'PENDING' && kim.requestedCompany === '상상인', '승인 대기 먼저 표시');
  ok(C({ action: 'saveUser', token: AT, user: { ...kim, role: 'AFFILIATE_MANAGER', company: '', status: 'ACTIVE' } }).error?.includes('소속'), '그룹사 HR은 소속 필수');
  ok(C({ action: 'saveUser', token: AT, user: { ...kim, role: 'AFFILIATE_MANAGER', company: '상상인', status: 'ACTIVE', permissions: { group: 'admin' } } }).ok, '총괄관리자 승인');
  const kl = C({ action: 'staffLogin', id: 'kim@ssi.test', password: 'Affiliate-2027x' });
  ok(kl.ok && kl.data.user.access.group === 'view' && kl.data.user.access.oneonone === 'view', '그룹사 HR 권한은 조회가 상한(관리로 올려도 조회)');
  const KT = kl.data.token;
  const kload = C({ action: 'adminLoad', token: KT }).data;
  ok(kload.assignments.length > 0 && kload.assignments.every((r: any) => r['그룹사명'] === '상상인' && r['생년월일'] === undefined) && kload.sessions.every((s: any) => !s.questions), '그룹사 HR: 자사 명단만(생년월일·문항 제외)');
  ok(!kload.assignments.some((r: any) => r['사번'] === 'Q901'), '다른 그룹사 명단 안 보임');
  const ks = C({ action: 'submissions', token: KT, sessionId: 'O27' }).data;
  ok(ks.length === 1 && ks[0].empId === 'A001', '그룹사 HR: 자사 참여 여부만');
  ok(C({ action: 'hubStats', token: KT }).data.find((x: any) => x.sessionId === 'O27').assigned === 2, '그룹사 HR: 홈 응답률도 자사 기준');
  ok(C({ action: 'oneOnOneResults', token: KT, sessionId: 'O27' }).code === 'FORBIDDEN' && C({ action: 'exportResults', token: KT, sessionId: 'C27' }).code === 'FORBIDDEN', '그룹사 HR: 응답·분석 불가');
  ok(C({ action: 'saveSession', token: KT, session: { id: 'X1', title: 'x', ...OO_PRESET, startDate: kst(0), endDate: kst(1), createdAt: '' } }).code === 'FORBIDDEN', '그룹사 HR: 진단 수정 불가');
  ok(C({ action: 'listUsers', token: KT }).code === 'FORBIDDEN' && C({ action: 'resetAll', token: KT, confirmText: '전체 초기화' }).code === 'FORBIDDEN', '그룹사 HR: 계정 관리·초기화 불가');
  ok(C({ action: 'changePassword', token: KT, current: 'Affiliate-2027x', next: 'Affiliate-2028y' }).ok && C({ action: 'staffLogin', id: 'kim@ssi.test', password: 'Affiliate-2028y' }).ok, '본인 비밀번호 변경');

  // 경영진: 1on1 분석 조회, Group Survey는 기본 없음
  C({ action: 'register', email: 'ceo@ssi.test', name: '대표', requestedCompany: 'owner', password: 'Owner-pass-2027' });
  let ceo = C({ action: 'listUsers', token: AT }).data.find((u: any) => u.email === 'ceo@ssi.test');
  C({ action: 'saveUser', token: AT, user: { ...ceo, role: 'GROUP_OWNER', status: 'ACTIVE' } });
  const OT = C({ action: 'staffLogin', id: 'ceo@ssi.test', password: 'Owner-pass-2027' }).data.token;
  ok(C({ action: 'oneOnOneResults', token: OT, sessionId: 'O27' }).code === 'FORBIDDEN', '경영진: 원자료 직접 조회 불가(공유본으로)');
  ok(C({ action: 'listShares', token: OT }).data.length === 0, '경영진: 공유 전에는 볼 결과 없음');
  ok(C({ action: 'shareResult', token: KT, kind: 'oneonone', sessionId: 'O27', audience: 'owner', label: 'x' }).code === 'FORBIDDEN', '공유는 인재경영실만');
  const shs = C({ action: 'shareResult', token: AT, kind: 'oneonone', sessionId: 'O27', audience: 'owner', label: '1on1 결과(경영진)' }).data;
  const shCo = C({ action: 'shareResult', token: AT, kind: 'oneonone', sessionId: 'O27', audience: '엠아이텍', label: '1on1 결과(엠아이텍)' });
  ok(shs.length === 1 && shCo.ok, '인재경영실: 경영진·그룹사 공유본 만들기');
  const oShares = C({ action: 'listShares', token: OT }).data;
  ok(oShares.length === 1 && oShares[0].audience === 'owner', '경영진: 경영진용 공유본만 보임');
  ok(C({ action: 'sharedOneOnOne', token: OT, id: oShares[0].id }).data.length === 1, '경영진: 공유된 1on1 결과 열기');
  ok(C({ action: 'listShares', token: KT }).data.length === 0, '그룹사 HR: 다른 그룹사 공유본은 안 보임');
  ok(C({ action: 'sharedOneOnOne', token: KT, id: shCo.data[0].id }).code === 'FORBIDDEN', '그룹사 HR: 남의 공유본 열기 불가');
  ok(C({ action: 'adminLoad', token: OT }).data.sessions.every((s: any) => s.type === '1on1'), '경영진: Group Survey 기본 비공개');
  ceo = C({ action: 'listUsers', token: AT }).data.find((u: any) => u.email === 'ceo@ssi.test');
  C({ action: 'saveUser', token: AT, user: { ...ceo, permissions: { group: 'view', oneonone: 'view' } } });
  ok(C({ action: 'adminLoad', token: OT }).data.sessions.some((s: any) => s.type !== '1on1') && C({ action: 'exportResults', token: OT, sessionId: 'C27' }).code === 'FORBIDDEN', '권한을 열어도 개인 응답(Group Survey 원자료)은 인재경영실만');
  ok(C({ action: 'saveUser', token: AT, user: { ...ceo, status: 'BLOCKED' } }).ok && C({ action: 'me', token: OT }).code === 'AUTH', '사용 중지 즉시 반영');

  // 재설정 링크
  const k2 = C({ action: 'listUsers', token: AT }).data.find((u: any) => u.email === 'kim@ssi.test');
  ok(C({ action: 'issueReset', token: KT, userId: k2.id }).code === 'FORBIDDEN', '재설정 링크는 총괄만');
  const rl = { ...C({ action: 'issueReset', token: AT, userId: k2.id }).data };
  ok(rl.link.includes('#/invite/') && C({ action: 'checkInvite', token: rl.token }).data.kind === 'reset', '재설정 링크 발급');
  const rl0 = rl; const rl2 = C({ action: 'issueReset', token: AT, userId: k2.id }).data;
  ok(C({ action: 'checkInvite', token: rl0.token }).error?.includes('만료'), '새 링크를 발급하면 이전 링크 무효');
  Object.assign(rl, rl2);
  ok(C({ action: 'acceptInvite', token: rl.token, password: 'Reset-pass-2029' }).ok && C({ action: 'staffLogin', id: 'kim@ssi.test', password: 'Reset-pass-2029' }).ok, '링크로 새 비밀번호');
  const me = C({ action: 'listUsers', token: AT }).data.find((u: any) => u.email === 'hr@ssi.test');
  ok(C({ action: 'saveUser', token: AT, user: { ...me, isMaster: false } }).error?.includes('다른 총괄'), '마지막 총괄관리자는 해제 불가');
  ok(C({ action: 'deleteUser', token: AT, userId: me.id }).error?.includes('본인'), '본인 삭제 불가');
  ok(C({ action: 'deleteUser', token: AT, userId: k2.id }).ok && !C({ action: 'staffLogin', id: 'kim@ssi.test', password: 'Reset-pass-2029' }).ok, '계정 삭제');
  ok(C({ action: 'oneOnOneResults', token: UT, sessionId: 'O27' }).code === 'AUTH', '임직원 토큰은 HR 기능 불가');
  for (let i = 0; i < 5; i++) C({ action: 'staffLogin', id: 'hr@ssi.test', password: 'wrong-pass-0000' });
  ok(C({ action: 'staffLogin', id: 'hr@ssi.test', password: 'Master-pass-2027' }).error?.includes('로그인이 제한'), 'HR 계정도 5회 실패 → 잠금');
  const relink = gas.bootstrapMaster_('hr@ssi.test', '총괄');
  ok(C({ action: 'acceptInvite', token: relink.token, password: 'Master-pass-2030' }).ok, '총괄관리자 분실·잠금 → 스프레드시트 메뉴 링크로 복구');
}

console.log('운영 보호');
ok((store.mail || []).some((m) => m.subject.includes('가입 승인 요청')), '가입 신청 → 총괄관리자 메일 알림');
{
  const c27 = C({ action: 'adminLoad', token: AT }).data.sessions.find((x: any) => x.id === 'C27');
  ok(c27.responses > 0, '회차별 응답 수 표시');
  const q2 = [...c27.questions]; q2[0] = { ...q2[0], text: '바뀐 문항' };
  ok(C({ action: 'saveSession', token: AT, session: { ...c27, questions: q2 } }).error?.includes('문항'), '응답 있는 회차: 문항 수정 거부');
  ok(C({ action: 'saveSession', token: AT, session: { ...c27, title: '조직문화(수정)', endDate: kst(20) } }).ok, '응답 있는 회차: 기간·제목은 수정 가능');
  ok(C({ action: 'saveSession', token: AT, session: { ...c27, id: 'bad id!' } }).error?.includes('영문'), '회차 코드 형식 검사');
  ok(C({ action: 'deleteSession', token: AT, sessionId: 'C27' }).error?.includes('보관'), '응답 있는 회차 삭제 거부');
  const imp = C({ action: 'sessionImpact', token: AT, sessionId: 'C27' }).data;
  ok(imp.responses > 0 && imp.assignments > 0, '삭제 전 영향 건수');
  ok(C({ action: 'archiveSession', token: AT, sessionId: 'OLD', archived: true }).data.find((x: any) => x.id === 'OLD').archived, '회차 보관');
  ok(C({ action: 'uploadAssignments', token: AT, sessionId: 'OLD', rows: [{ ...person('Z1', '오타', '상상인증권ㅋ', '900101'), '진단 구분': '일반' }] }).error?.includes('그룹사 목록에 없는'), '명단의 그룹사명 오타 거부');
  const cos = C({ action: 'listCompanies', token: AT }).data;
  ok(cos.length === 9 && cos[0].name === '상상인', '그룹사 목록(기본 9개사)');
  ok(C({ action: 'saveCompanies', token: AT, companies: [...cos, { name: '새회사', active: true }] }).data.length === 10 && C({ action: 'companies' }).data.includes('새회사'), '총괄: 그룹사 추가 → 로그인 목록 반영');
  C({ action: 'saveCompanies', token: AT, companies: cos });
  // 임시저장(서버)
  C({ action: 'uploadAssignments', token: AT, sessionId: 'C27', rows: [{ ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '일반', 이메일: 'a001@ssi.test' }, { ...person('A002', '라마바', '상상인', '900116'), '진단 구분': '일반', 이메일: 'A002@SSI.test' }, { ...person('A003', '사아자', '엠아이텍', '900117'), '진단 구분': '일반', 이메일: 'bad-mail' }] });
  const ut = C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Hello2027' });
  ok(ut.ok && ut.data.consented === true, '로그인 결과에 동의 여부');
  const T = ut.data.token;
  ok(C({ action: 'saveDraft', token: T, sessionId: 'C27', answers: { q1: 4 }, pledged: true }).ok, '응답 임시저장(서버)');
  const dr = C({ action: 'loadDraft', token: T, sessionId: 'C27' }).data;
  ok(dr.answers.q1 === 4 && dr.pledged === true, '다른 기기에서 이어쓰기');
  ok(C({ action: 'saveDraft', token: T, sessionId: 'O27', answers: { q4: 'x' } }).data === false, '1on1은 서버에 임시저장 안 함(익명)');
  // 독려 메일
  const dry = C({ action: 'remindMail', token: AT, sessionId: 'C27', dryRun: true }).data;
  ok(dry.pending === 2 && dry.withEmail === 1, '독려 대상 미리보기(제출자 제외, 이메일 형식 검사)', dry);
  ok(C({ action: 'remindMail', token: AT, sessionId: 'C27', body: '' }).error?.includes('본문'), '메일 본문 필수');
  const sent = C({ action: 'remindMail', token: AT, sessionId: 'C27', company: '상상인', subject: '참여 부탁', body: '{이름}님, 마감 전 참여 부탁드립니다.' }).data;
  const last = (store.mail || []).slice(-1)[0];
  ok(sent.sent === 1 && last.to === 'a002@ssi.test' && last.body.startsWith('라마바님'), '독려 메일 발송({이름} 치환)');
  // 그룹사 HR 비밀번호 초기화(자사만)
  C({ action: 'register', email: 'mi@ssi.test', name: '엠담당', requestedCompany: '엠아이텍', password: 'Affiliate-2027m' });
  const mi = C({ action: 'listUsers', token: AT }).data.find((u: any) => u.email === 'mi@ssi.test');
  C({ action: 'saveUser', token: AT, user: { ...mi, role: 'AFFILIATE_MANAGER', company: '엠아이텍', status: 'ACTIVE' } });
  const MT = C({ action: 'staffLogin', id: 'mi@ssi.test', password: 'Affiliate-2027m' }).data.token;
  ok(C({ action: 'resetPassword', token: MT, empId: 'A001' }).error?.includes('자사'), '그룹사 HR: 다른 회사 임직원 초기화 불가');
  // 기록·파기·예시 정리
  ok(C({ action: 'listLog', token: AT }).data.some((r: any) => r.action === 'remindMail'), '작업 기록 조회');
  ok(C({ action: 'listLog', token: MT }).code === 'FORBIDDEN', '작업 기록은 인재경영실만');
  const pv = C({ action: 'purgePreview', token: AT, years: 3 }).data;
  ok(Array.isArray(pv.sessions) && pv.sessions.length === 0, '보유 기간 지난 회차 미리보기(없음)');
  ok(C({ action: 'purgeOld', token: AT, years: 3, confirmText: 'x' }).error?.includes('파기'), '파기는 확인 문구 필요');
  C({ action: 'uploadAssignments', token: AT, sessionId: 'OLD', rows: [{ ...person('DM27001', '예시(더미)', '상상인', '900101'), '진단 구분': '일반' }] });
  ok(C({ action: 'cleanDemo', token: AT, confirmText: '예시 정리' }).data.removed === 1, '예시(DM27) 정리');
}

console.log('자동 독려 · 안내 문구 · 개선 과제');
{
  // 문구
  ok(C({ action: 'texts' }).ok && Object.keys(C({ action: 'texts' }).data).length === 0, '안내 문구: 기본값만(바꾼 것 없음)');
  ok(C({ action: 'saveTexts', token: AT, texts: { 'group.duration': '12분', 'remind.subject': '[{제목}] 꼭 참여 부탁드립니다' } }).data['group.duration'] === '12분', '안내 문구 저장');
  ok(C({ action: 'texts' }).data['group.duration'] === '12분', '저장한 문구는 로그인 전에도 읽힘');
  ok(C({ action: 'saveTexts', token: AT, texts: { 'group.duration': '' } }).data['group.duration'] === undefined, '빈 값이면 기본값으로');
  // 자동 독려: 오늘 시작하는 회차
  ok(C({ action: 'saveSession', token: AT, session: { id: 'R27', title: '독려 시험', ...PRESETS.조직문화, startDate: kst(0), endDate: kst(7), createdAt: '', autoRemind: true } }).ok, '자동 독려 켠 회차');
  C({ action: 'uploadAssignments', token: AT, sessionId: 'R27', rows: [{ ...person('R001', '자동가', '상상인', '900101'), '진단 구분': '일반', 이메일: 'r1@ssi.test' }, { ...person('R002', '자동나', '상상인', '900102'), '진단 구분': '일반' }] });
  const before = (store.mail || []).length;
  gas.autoRemind();
  const got = (store.mail || []).slice(before);
  ok(got.length === 1 && got[0].to === 'r1@ssi.test' && got[0].subject === '[독려 시험] 꼭 참여 부탁드립니다' && got[0].body.includes('자동가님') && got[0].body.includes('12분') === false, '오픈 안내 메일(이메일 있는 미참여자만, 문구 치환)', got[0]);
  gas.autoRemind();
  ok((store.mail || []).length === before + 1, '같은 단계는 한 번만');
  ok(C({ action: 'saveSession', token: AT, session: { id: 'OR27', title: '1on1 독려 시험', ...OO_PRESET, startDate: kst(-4), endDate: kst(7), createdAt: '', autoRemind: true } }).ok, '1on1 자동 독려 회차');
  C({ action: 'uploadAssignments', token: AT, sessionId: 'OR27', rows: [{ ...person('R003', '일대일', '상상인', '900103'), '진단 구분': '일반', 이메일: 'r3@ssi.test' }] });
  const b2 = (store.mail || []).length; gas.autoRemind();
  ok((store.mail || []).length === b2, '1on1은 마감 7일 전 독려 없음(오픈·3일 전만)');
  ok(C({ action: 'remindPreview', token: AT, sessionId: 'OR27' }).data.steps.map((x: any) => x.step).join() === 'open,d3', '1on1 독려 단계: 오픈·마감 3일 전');
  const st = C({ action: 'remindPreview', token: AT, sessionId: 'R27' }).data;
  ok(st.on && st.steps[0].sent === 1 && st.steps[1].step === 'd7', '자동 독려 일정·발송 기록');
  // 개선 과제
  const KT2 = C({ action: 'staffLogin', id: 'mi@ssi.test', password: 'Affiliate-2027m' }).data.token;
  ok(C({ action: 'saveAction', token: AT, item: { sessionId: 'O27', unit: '상상인|경영본부|', area: '대화의 질', text: '월 1회 1on1 고정', owner: '팀장' } }).data.length === 1, '개선 과제 저장(인재경영실)');
  ok(C({ action: 'saveAction', token: KT2, item: { sessionId: 'O27', unit: '상상인|경영본부|', text: 'x' } }).code === 'FORBIDDEN', '그룹사 HR은 다른 회사 과제 저장 불가');
  ok(C({ action: 'saveAction', token: KT2, item: { sessionId: 'O27', unit: '엠아이텍|품질본부|', text: '격주 1on1' } }).ok, '그룹사 HR은 자사 과제 저장');
  ok(C({ action: 'listActions', token: KT2, sessionIds: ['O27'] }).data.length === 1, '그룹사 HR은 자사 과제만 봄');
  const a1 = C({ action: 'listActions', token: AT, sessionIds: ['O27'] }).data;
  ok(a1.length === 2, '인재경영실은 전체');
  ok(C({ action: 'saveAction', token: AT, item: { ...a1[0], status: '완료' } }).data.find((x: any) => x.id === a1[0].id).status === '완료', '과제 상태 변경');
  ok(C({ action: 'deleteAction', token: AT, id: a1[0].id }).data.length === 1, '과제 삭제');
}

console.log('잠금 · 초기화');
for (let i = 0; i < 5; i++) C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Wrong0000' });
ok(C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Hello2027' }).error?.includes('로그인이 제한'), '5회 실패 → 잠금');
ok(C({ action: 'resetPassword', token: AT, empId: 'a001' }).ok, '관리자 비밀번호 초기화');
const lc = C({ action: 'login', company: '상상인', empId: 'A001', secret: '900115' });
ok(C({ action: 'setPassword', setupToken: lc.data.setupToken, password: 'Hello2028' }).error?.includes('동의'), '개인정보 동의 없이 비밀번호 설정 불가');
const l3 = lc;
ok(l3.ok && l3.data.status === 'needPassword', '초기화 후 생년월일로 다시 시작(잠금도 해제)');

const re = C({ action: 'uploadAssignments', token: AT, sessionId: 'C27', rows: [{ ...person('D004', '차카타', '상상인', '880808'), '진단 구분': '일반' }] });
ok(re.data.filter((r: any) => r.sessionId === 'C27').length === 1 && re.data.filter((r: any) => r.sessionId === 'L27').length === 2, '재업로드는 해당 세션만 교체');
ok(C({ action: 'resetAll', token: AT, confirmText: '초기화' }).error?.includes('정확히'), '전체 초기화는 확인 문구 필요');

console.log('열 추가 대응');
{
  const st2: Store = { sheets: [] };
  const g2 = createGasRuntime(st2, () => {}).load(readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8'));
  g2.setup();
  const rs = st2.sheets.find((x) => x.name === 'results')!;
  rs.rows[0] = rs.rows[0].slice(0, 10); // 예전 머리글(시작 시각 열 없음)
  g2.setup();
  ok(rs.rows[0][10] === 'startedAt', '기존 시트에 startedAt 머리글 자동 추가');
}

console.log(`\n${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
