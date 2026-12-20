// SSI Survey 홈 — HR 플랫폼 홈과 같은 구성: 인사 · 이번 달 지표 · 업무 카드 · 이번 주 일정 · 계정·권한 관리
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarRange, MessagesSquare, UserCog, Users } from 'lucide-react';
import { api, type HubStat } from '../../api';
import { atLeast, MODULE_BRANDS, moduleOf, moduleKey, type Module, type ModuleKey, type StaffUser, type SurveySession } from '../../types';
import { todayKST } from '../../ui';

interface Props {
  me: StaffUser;
  sessions: SurveySession[];
  users: StaffUser[] | null;
  errors24h?: number;
  onOpen: (m: Module, page: 'manage' | 'analysis' | 'progress') => void;
  onAccounts: () => void;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const md = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short' });
type Todo = [string, ReactNode];

export default function Hub({ me, sessions: all, users, errors24h = 0, onOpen, onAccounts }: Props) {
  const sessions = useMemo(() => all.filter((s) => !s.archived), [all]);
  const [stats, setStats] = useState<HubStat[] | null>(null);
  useEffect(() => { api.hubStats().then(setStats).catch(() => setStats([])); }, [sessions]);

  const hr = me.role === 'GROUP_HR';
  const affiliate = me.role === 'AFFILIATE_MANAGER';
  const today = todayKST();
  const limit = addDays(today, 7);
  const live = (s: SurveySession) => s.startDate <= today && today <= s.endDate;
  const stat = (id: string) => stats?.find((x) => x.sessionId === id);
  const sum = (list: SurveySession[]) => list.reduce((a, s) => { const x = stat(s.id); return { assigned: a.assigned + (x?.assigned || 0), done: a.done + (x?.done || 0) }; }, { assigned: 0, done: 0 });
  const pct = (a: { assigned: number; done: number }) => (a.assigned ? Math.round((a.done / a.assigned) * 100) : null);

  const liveAll = sessions.filter(live);
  const week = useMemo(() => {
    const ev: { s: SurveySession; date: string; kind: '마감' | '시작' }[] = [];
    sessions.forEach((s) => {
      if (s.endDate >= today && s.endDate <= limit) ev.push({ s, date: s.endDate, kind: '마감' });
      if (s.startDate >= today && s.startDate <= limit) ev.push({ s, date: s.startDate, kind: '시작' });
    });
    return ev.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind, 'ko'));
  }, [sessions, today, limit]);
  const pending = (users || []).filter((u) => u.status === 'PENDING').length;

  const card = (m: Module) => {
    const key: ModuleKey = moduleKey(m);
    const lv = me.access[key];
    const mine = sessions.filter((s) => moduleOf(s) === m);
    const on = mine.filter(live);
    const ms = sum(on);
    const latest = [...mine].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    const due = on.filter((s) => s.endDate <= limit).sort((a, b) => a.endDate.localeCompare(b.endDate))[0];
    const manage = hr && atLeast(lv, 'edit');
    const canAnalyze = hr && atLeast(lv, 'view');
    const todo: Todo[] = [
      ['진행 중', on.length ? <b>{on.length}개 회차</b> : '없음'],
      [affiliate ? '자사 응답률' : '응답률', on.length ? <b>{pct(ms) ?? 0}% <span className="micro">({ms.done.toLocaleString()}/{ms.assigned.toLocaleString()})</span></b> : '—'],
      ['7일 안 마감', due ? <b style={{ color: 'var(--warn)' }}>{due.title} · {md(due.endDate)}</b> : '없음'],
      ['최근 회차', latest ? latest.title : '아직 없음'],
    ];
    const page: 'manage' | 'analysis' | 'progress' = manage ? 'manage' : 'progress';
    const cta = manage ? (m === '1on1' ? '회차·명단 관리' : '진단 관리') : affiliate ? '자사 참여 현황' : '참여 현황';
    return { m, key, todo, cta, page, alert: due ? `마감 ${md(due.endDate)}` : undefined, icon: m === '1on1' ? <MessagesSquare /> : <Users />, canAnalyze, manage };
  };
  const cards = (['group', '1on1'] as Module[]).filter((m) => me.access[moduleKey(m)] !== 'none').map(card);

  const who = hr ? '인재경영실' : me.role === 'GROUP_OWNER' ? '그룹 경영진' : `${me.company} HR`;
  const active = (users || []).filter((u) => u.status === 'ACTIVE');
  const masters = active.filter((u) => u.isMaster && u.role === 'GROUP_HR');

  return (
    <div className="hub stack s24">
      <div className="home-head">
        <div>
          <span className="eyebrow">SSI Survey · {who}</span>
          <h1>{me.name}님, 안녕하세요</h1>
        </div>
        <div className="home-summary" aria-label="오늘 요약">
          <span className="chip">{new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}</span>
          <span className="chip">진행 중 진단 <b>{liveAll.length}</b></span>
          {hr && pending > 0 && <span className="chip warn">가입 승인 대기 <b>{pending}</b></span>}
        </div>
      </div>

      {hr && errors24h > 0 && (
        <div className="banner warn" role="status"><span>최근 24시간 동안 서버 오류가 <b>{errors24h}건</b> 있었습니다. [계정·권한 관리 → 데이터 관리]에서 내용을 확인해 주세요.</span>
          <button className="btn xs line" onClick={onAccounts}>확인</button></div>
      )}
      <div className="pick-head">
        <h2>사용할 기능을 고르세요</h2>
        <p className="muted small">{hr ? '두 진단은 대상·문항·공개 원칙이 달라 따로 운영합니다. 고른 기능 안에서 회차 관리·참여 현황·분석을 합니다.' : affiliate ? `${me.company}의 참여 현황과 인재경영실이 공유한 결과를 볼 수 있습니다.` : '진행 상황과 인재경영실이 공유한 결과 보고서를 볼 수 있습니다.'}</p>
      </div>
      <section className="home-grid pick-grid" aria-label="기능 선택">
        {cards.map((c) => (
          <article className="mod-card" key={c.m}>
            <div className="mod-top">
              <span className="icon-chip" aria-hidden="true">{c.icon}</span>
              <div className="mod-title"><h2>{MODULE_BRANDS[c.key].name}</h2><span className="mod-sub">{MODULE_BRANDS[c.key].subtitle}</span></div>
              {c.alert ? <span className="chip warn mod-alert">{c.alert}</span> : <ArrowRight className="mod-go" aria-hidden="true" />}
            </div>
            <p className="desc">{MODULE_BRANDS[c.key].description}</p>
            <p className="mod-who">{c.m === '1on1' ? '대상: 성과관리 진행 그룹사 구성원 · 완전 익명 · 5명 이상 팀 단위 집계' : '대상: 그룹 전 임직원 · 조직문화 진단 + 리더십 다면진단'}</p>
            <p className="mod-features">{MODULE_BRANDS[c.key].features}</p>
            <ul className="todo">{c.todo.map(([l, v]) => <li key={l}><span>{l}</span><span>{v}</span></li>)}</ul>
            <div className="mod-foot">
              <button type="button" className="btn mod-cta-btn" onClick={() => onOpen(c.m, c.page)}>{MODULE_BRANDS[c.key].name} 열기<ArrowRight className="icon sm" aria-hidden="true" /></button>
              {!hr && <button type="button" className="btn line" onClick={() => onOpen(c.m, 'analysis')}>결과 보고서</button>}
              {hr && <span className="micro">{c.cta}</span>}
            </div>
          </article>
        ))}
        {!cards.length && <div className="empty">아직 열람 권한이 있는 기능이 없습니다. 인재경영실에 권한을 요청해 주세요.</div>}
      </section>

      {!hr && (
      <section className="card home-week" aria-labelledby="home-week">
        <div className="home-week-head">
          <h2 id="home-week"><CalendarRange aria-hidden="true" />이번 주 진단 일정 <span className="mod-sub">오늘부터 7일</span></h2>
        </div>
        {week.length ? (
          <ul>
            {week.slice(0, 5).map((e) => (
              <li key={e.s.id + e.kind}>
                <button type="button" onClick={() => onOpen(moduleOf(e.s), hr ? 'manage' : 'progress')}>
                  <span className={`chip${e.kind === '마감' ? ' warn' : ''}`}>{e.kind}</span>
                  <span className="home-week-date">{md(e.date)}</span>
                  <span className="home-week-title">{e.s.title} <span className="micro">{moduleOf(e.s) === '1on1' ? 'SSI 1on1' : 'Group Survey'}</span></span>
                  {stat(e.s.id) && <span className="micro">{stat(e.s.id)!.done}/{stat(e.s.id)!.assigned}</span>}
                  <ArrowRight aria-hidden="true" />
                </button>
              </li>
            ))}
            {week.length > 5 && <li className="home-week-more">외 {week.length - 5}건</li>}
          </ul>
        ) : <p className="home-week-empty">앞으로 7일 안에 시작하거나 마감하는 진단이 없습니다.</p>}
      </section>
      )}

      {hr && <YearPlan sessions={all} today={today} onOpen={onOpen} stat={stat} />}

      {hr && (
        <section className="card home-admin" aria-labelledby="home-admin">
          <span className="icon-chip" aria-hidden="true"><UserCog /></span>
          <h2 id="home-admin">계정·권한 관리{!me.access.master && <span className="chip" style={{ marginLeft: 8 }}>조회 전용</span>}</h2>
          <ul className="home-admin-stats">
            <li>가입 승인 대기 {pending ? <span className="chip warn">{pending}명</span> : <b>0명</b>}</li>
            <li>활성 계정 <b>{active.length}명</b></li>
            <li>총괄관리자 {masters.length ? <b>{masters.map((m) => m.name).join(', ')}</b> : <span className="chip warn">미지정</span>}</li>
            <li>그룹사 HR <b>{active.filter((u) => u.role === 'AFFILIATE_MANAGER').length}명</b></li>
          </ul>
          <button type="button" className="btn sm" onClick={onAccounts}>{me.access.master ? '관리 열기' : '보기'}<ArrowRight className="icon sm" aria-hidden="true" /></button>
        </section>
      )}
    </div>
  );
}

/** 연간 운영 일정: 회차마다 명단 준비(시작 14일 전) · 오픈 · 마감 · 결과 공유(마감 30일 뒤), 1on1은 매년 3월 권장 */
function YearPlan({ sessions, today, onOpen, stat }: { sessions: SurveySession[]; today: string; onOpen: Props['onOpen']; stat: (id: string) => HubStat | undefined }) {
  const ev: { date: string; label: string; s?: SurveySession; m: Module; hint?: boolean }[] = [];
  sessions.filter((s) => !s.archived && s.endDate >= addDays(today, -45)).forEach((s) => {
    const m = moduleOf(s);
    ev.push({ date: addDays(s.startDate, -14), label: `${s.title} 명단 준비·오픈 점검`, s, m });
    ev.push({ date: s.startDate, label: `${s.title} 오픈`, s, m });
    ev.push({ date: s.endDate, label: `${s.title} 마감`, s, m });
    if (m === '1on1') {
      // 방안 p.3·p.8: 분석·결과 공유(1개월) → 맞춤형 F/U(1개월) → 일상 운영(다음 해 3월까지)
      ev.push({ date: addDays(s.endDate, 30), label: `${s.title} 결과 공유·리더 리포트 전달`, s, m });
      ev.push({ date: addDays(s.endDate, 31), label: `${s.title} 맞춤형 F/U 시작(유형별 처방)`, s, m });
      ev.push({ date: addDays(s.endDate, 60), label: `${s.title} F/U 실행 완료 보고 → 일상 운영`, s, m });
    } else {
      ev.push({ date: addDays(s.endDate, 30), label: `${s.title} 결과 공유·개선 과제`, s, m });
    }
  });
  const y = Number(today.slice(0, 4));
  const nextMarch = today.slice(5) < '03-01' ? `${y}-03-02` : `${y + 1}-03-02`;
  const hasOo = sessions.some((s) => moduleOf(s) === '1on1' && !s.archived && s.startDate >= addDays(nextMarch, -45) && s.startDate <= addDays(nextMarch, 45));
  if (!hasOo) ev.push({ date: addDays(nextMarch, -14), label: `${nextMarch.slice(0, 4)} SSI 1on1 회차 만들기(3월 운영 권장)`, m: '1on1', hint: true });
  const list = ev.filter((e) => e.date >= addDays(today, -7)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  return (
    <section className="card home-week year-plan" aria-labelledby="year-plan">
      <div className="home-week-head"><h2 id="year-plan"><CalendarRange aria-hidden="true" />운영 일정 <span className="mod-sub">7일 안 일정은 강조</span></h2></div>
      {list.length ? (
        <ol className="plan-list">
          {list.map((e, i) => (
            <li key={i} className={e.date < today ? 'past' : e.hint ? 'hint' : e.date <= addDays(today, 7) ? 'soon' : ''}>
              <span className="plan-date mono">{md(e.date)}{e.date >= today && e.date <= addDays(today, 7) && <span className="chip warn">7일 안</span>}</span>
              <button type="button" className="link-btn" onClick={() => onOpen(e.m, 'manage')}>{e.label}</button>
              <span className="micro">{e.s && e.label.endsWith('마감') && stat(e.s.id) ? `${stat(e.s.id)!.done}/${stat(e.s.id)!.assigned} · ` : ''}{e.m === '1on1' ? 'SSI 1on1' : 'Group Survey'}</span>
            </li>
          ))}
        </ol>
      ) : <p className="home-week-empty">예정된 회차가 없습니다.</p>}
    </section>
  );
}
