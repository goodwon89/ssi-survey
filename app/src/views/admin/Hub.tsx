// SSI Survey 홈 — 기능(모듈) 허브
import { useEffect, useMemo, useState } from 'react';
import { api, type HubStat } from '../../api';
import { moduleOf, type Module, type SurveySession } from '../../types';
import { Icon, fmtDay, todayKST } from '../../ui';

interface Props {
  sessions: SurveySession[];
  adminId: string;
  onOpen: (m: Module, page: 'manage' | 'analysis') => void;
  onAccounts: () => void;
}

const MODULES: { id: Module; name: string; desc: string; icon: string; who: string }[] = [
  { id: 'group', name: 'Group Survey', icon: 'users', who: '그룹 전 임직원',
    desc: '조직문화 진단과 리더십 다면진단을 운영하고, 회사·조직·리더 단위로 분석합니다.' },
  { id: '1on1', name: 'SSI 1on1', icon: 'chat', who: '성과관리 진행 그룹사 구성원',
    desc: '1on1의 일관성과 대화 효과성을 익명으로 진단하고, 팀을 네 유형으로 나눠 맞춤 솔루션을 제시합니다.' },
];

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

export default function Hub({ sessions, adminId, onOpen, onAccounts }: Props) {
  const [stats, setStats] = useState<HubStat[] | null>(null);
  useEffect(() => { api.hubStats().then(setStats).catch(() => setStats([])); }, [sessions]);

  const today = todayKST();
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // 월=0
  const mon = addDays(today, -dow), sun = addDays(mon, 6);
  const live = sessions.filter((s) => s.startDate <= today && today <= s.endDate);
  const stat = (id: string) => stats?.find((x) => x.sessionId === id);
  const sum = (list: SurveySession[]) => list.reduce((a, s) => { const x = stat(s.id); return { assigned: a.assigned + (x?.assigned || 0), done: a.done + (x?.done || 0) }; }, { assigned: 0, done: 0 });
  const liveSum = sum(live);
  const rate = liveSum.assigned ? Math.round((liveSum.done / liveSum.assigned) * 100) : null;

  const week = useMemo(() => {
    const ev: { date: string; kind: '시작' | '마감'; s: SurveySession }[] = [];
    sessions.forEach((s) => {
      if (s.startDate >= mon && s.startDate <= sun) ev.push({ date: s.startDate, kind: '시작', s });
      if (s.endDate >= mon && s.endDate <= sun) ev.push({ date: s.endDate, kind: '마감', s });
    });
    return ev.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind, 'ko'));
  }, [sessions, mon, sun]);

  const hello = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());

  return (
    <div className="stack s32 hub">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <span className="label">{hello}</span>
        <h1>안녕하세요, {adminId === 'ssiadmin' ? '인재경영실' : adminId} 님</h1>
        <p className="muted">SSI Survey에서 그룹 진단을 만들고, 진행 상황을 보고, 결과를 분석합니다.</p>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="kpi-l">진행 중인 진단</span><span className="kpi-v">{live.length}<small>개</small></span><span className="tiny faint">전체 {sessions.length}개 회차</span></div>
        <div className="kpi"><span className="kpi-l">진행 중 응답률</span><span className="kpi-v" style={{ color: 'var(--accent-strong)' }}>{rate == null ? '–' : rate}<small>{rate == null ? '' : '%'}</small></span>
          {rate != null && <div className="bar"><i style={{ width: `${rate}%` }} /></div>}</div>
        <div className="kpi"><span className="kpi-l">진행 중 응답</span><span className="kpi-v">{liveSum.done.toLocaleString()}<small>건</small></span><span className="tiny faint">대상 {liveSum.assigned.toLocaleString()}건</span></div>
        <div className="kpi"><span className="kpi-l">이번 주 일정</span><span className="kpi-v">{week.length}<small>건</small></span><span className="tiny faint">{fmtDay(mon)} ~ {fmtDay(sun)}</span></div>
      </div>

      <div className="stack s16">
        <h2>기능</h2>
        <div className="grid g2" style={{ gap: 16 }}>
          {MODULES.map((m) => {
            const mine = sessions.filter((s) => moduleOf(s) === m.id);
            const on = mine.filter((s) => s.startDate <= today && today <= s.endDate);
            const ms = sum(on);
            const latest = [...mine].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
            return (
              <article key={m.id} className="card module-card stack s16">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="module-ic" aria-hidden="true"><Icon name={m.icon} /></div>
                  {on.length > 0 ? <span className="chip ok">진행 중 {on.length}</span> : <span className="chip line">진행 중 없음</span>}
                </div>
                <div className="stack s8">
                  <h3 style={{ fontSize: 20 }}>{m.name}</h3>
                  <p className="small muted">{m.desc}</p>
                  <span className="tiny faint">대상: {m.who}</span>
                </div>
                <div className="row" style={{ gap: 16 }}>
                  <span className="small">회차 <b className="mono">{mine.length}</b></span>
                  {on.length > 0 && <span className="small">응답 <b className="mono">{ms.done}/{ms.assigned}</b> ({ms.assigned ? Math.round((ms.done / ms.assigned) * 100) : 0}%)</span>}
                  {latest && <span className="small faint">최근: {latest.title}</span>}
                </div>
                <div className="btns">
                  <button className="btn" onClick={() => onOpen(m.id, 'manage')}>{m.id === '1on1' ? '회차·명단 관리' : '진단 관리'}</button>
                  <button className="btn line" onClick={() => onOpen(m.id, 'analysis')}><Icon name="chart" className="icon sm" />분석</button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div className="stack s16">
        <h2>이번 주 일정</h2>
        <div className="card tight">
          {week.length === 0 ? <div className="empty" style={{ padding: 24 }}>이번 주에 시작하거나 마감하는 진단이 없습니다.</div> : (
            <div className="list">
              {week.map((e, i) => (
                <div key={i} className="list-item" style={{ padding: '12px 14px' }}>
                  <span className="mono small" style={{ width: 96, flexShrink: 0 }}>{fmtDay(e.date)}</span>
                  <span className={`chip ${e.kind === '마감' ? 'warn' : 'acc'}`}>{e.kind}</span>
                  <span className="chip line">{moduleOf(e.s) === '1on1' ? 'SSI 1on1' : 'Group Survey'}</span>
                  <b className="small grow">{e.s.title}</b>
                  {e.kind === '마감' && stat(e.s.id) && <span className="small faint mono">{stat(e.s.id)!.done}/{stat(e.s.id)!.assigned}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <button className="card tight account-bar" onClick={onAccounts}>
        <span className="row" style={{ gap: 10 }}><Icon name="key" /><b>계정·권한 관리</b><span className="small muted hide-sm">그룹사 담당자 계정 · 임직원 비밀번호 초기화 · 데이터 초기화</span></span>
        <Icon name="chevron" />
      </button>
    </div>
  );
}
