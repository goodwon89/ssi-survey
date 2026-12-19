// 참여 현황 목록 — 그룹사 HR(자사만)·그룹 경영진·조회 권한 계정용. 응답 내용 없이 참여 여부만
import { useEffect, useState } from 'react';
import { BarChart3, KeyRound, Users } from 'lucide-react';
import { api, type HubStat } from '../../api';
import { MODULE_BRANDS, moduleKey, moduleOf, type Assignment, type Module, type StaffUser, type SurveySession } from '../../types';
import { dday, fmtDay, todayKST, useUI } from '../../ui';
import { daysLeft, sessionStatus } from '../../types';
import SessionResults from './SessionResults';

interface Props {
  me: StaffUser; module: Module; sessions: SurveySession[]; assignments: Assignment[];
  onAnalysis?: () => void;
}

export default function CompanyHome({ me, module, sessions, assignments, onAnalysis }: Props) {
  const ui = useUI();
  const [open, setOpen] = useState<SurveySession | null>(null);
  const [stats, setStats] = useState<HubStat[] | null>(null);
  const [rid, setRid] = useState('');
  useEffect(() => { api.hubStats().then(setStats).catch(() => setStats([])); }, [sessions]);
  const resetEmp = async () => {
    const id = rid.trim().toUpperCase();
    if (!id) return;
    const ok = await ui.confirm({ title: '임직원 비밀번호 초기화', message: `사번 ${id}의 비밀번호를 지웁니다. 다음 로그인 때 생년월일 6자리로 들어와 다시 정합니다.`, confirmText: '초기화', cancelText: '취소' });
    if (!ok) return;
    try { await api.resetPassword(id); ui.toast(`${id} 비밀번호를 초기화했습니다.`); setRid(''); }
    catch (e) { ui.alert('초기화하지 못했습니다', (e as Error).message); }
  };
  if (open) return <SessionResults session={open} assignments={assignments} setAssignments={() => {}} onBack={() => setOpen(null)} companyView />;
  const today = todayKST();
  const list = sessions.filter((s) => moduleOf(s) === module && !s.archived).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const affiliate = me.role === 'AFFILIATE_MANAGER';
  return (
    <div className="stack s16">
      <div className="well">
        <div><b>{affiliate ? `${me.company} 참여 현황` : '참여 현황'}</b>
          <span className="muted">{affiliate ? '우리 회사 임직원의 참여 여부와 미참여자 명단만 볼 수 있습니다. 응답 내용과 결과는 인재경영실이 집계해 공유합니다.' : '회차별 참여율과 미참여 현황을 봅니다.'}</span></div>
        {onAnalysis && <button className="btn sm line" onClick={onAnalysis}><BarChart3 className="icon sm" />{MODULE_BRANDS[moduleKey(module)].name} 분석</button>}
      </div>
      <div className="list">
        {list.map((s) => {
          const st = sessionStatus(s, today);
          const live = st === '진행 중';
          const n = new Set(assignments.filter((a) => a.sessionId === s.id).map((a) => a.사번)).size;
          const x = stats?.find((y) => y.sessionId === s.id);
          const rate = x && x.assigned ? Math.round((x.done / x.assigned) * 100) : null;
          const soon = live && daysLeft(s.endDate, today) <= 3;
          return (
            <div className="list-item card tight" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  {live ? <span className={`chip ${soon ? 'warn' : 'ok'}`}>진행 중 · {dday(s.endDate)}</span> : <span className="chip">{st}</span>}
                  <span className="small faint mono">{fmtDay(s.startDate)} ~ {fmtDay(s.endDate)}</span>
                </div>
                <b>{s.title}</b>
                <span className="small faint">{affiliate ? '자사 ' : ''}대상 {n}명{rate !== null ? ` · 응답률 ${rate}% (${x!.done}/${x!.assigned})` : ''}</span>
                {rate !== null && <div className="bar" aria-hidden="true" style={{ maxWidth: 320 }}><i style={{ width: `${rate}%` }} /></div>}
                {soon && rate !== null && rate < 80 && <span className="small" style={{ color: 'var(--warn)' }}>마감이 가깝습니다. [참여 현황 → 미참여자 독려]에서 안내 문구와 명단을 복사해 쓰세요.</span>}
              </div>
              <button className="btn sm" onClick={() => setOpen(s)}><Users className="icon sm" />참여 현황</button>
            </div>
          );
        })}
        {!list.length && <div className="empty">볼 수 있는 회차가 아직 없습니다.</div>}
      </div>
      {affiliate && (
        <section className="card tight stack s12">
          <b className="small">자사 임직원 비밀번호 초기화</b>
          <div className="row" style={{ gap: 8 }}>
            <input type="text" aria-label="초기화할 사번" placeholder="사번" value={rid} onChange={(e) => setRid(e.target.value)} style={{ maxWidth: 220 }} />
            <button className="btn sm line" onClick={resetEmp} disabled={!rid.trim()}><KeyRound className="icon sm" />초기화</button>
          </div>
          <span className="tiny faint">{me.company} 명단에 있는 사번만 초기화할 수 있습니다. 초기화 후 생년월일 6자리로 다시 로그인합니다.</span>
        </section>
      )}
    </div>
  );
}
