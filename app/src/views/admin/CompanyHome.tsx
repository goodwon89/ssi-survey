// 그룹사 담당자 화면 — 자사 참여 현황만(응답 내용·분석 없음)
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { moduleOf, type Assignment, type SurveySession } from '../../types';
import { Icon, fmtDay, dday, todayKST } from '../../ui';
import SessionResults from './SessionResults';

interface Props { onAuthLost: () => void }

export default function CompanyHome({ onAuthLost }: Props) {
  const [data, setData] = useState<{ company: string; sessions: SurveySession[]; assignments: Assignment[] } | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<SurveySession | null>(null);

  useEffect(() => {
    api.companyLoad().then(setData).catch((e) => {
      if (e instanceof ApiError && e.code === 'AUTH') onAuthLost();
      else setErr(e.message);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="empty">{err}</div>;
  if (!data) return <div className="empty">불러오는 중…</div>;
  if (open) return <SessionResults session={open} assignments={data.assignments} setAssignments={() => {}} onBack={() => setOpen(null)} companyView />;

  const today = todayKST();
  const sorted = [...data.sessions].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <>
      <div className="page-head">
        <span className="label">그룹사 담당자 · {data.company}</span>
        <h1>{data.company} 진단 참여 현황</h1>
        <p className="muted">우리 회사 임직원의 참여 여부와 미참여자 명단만 볼 수 있습니다. 응답 내용과 결과는 인재경영실이 집계해 공유합니다.</p>
      </div>
      <div className="list">
        {sorted.map((s) => {
          const live = s.startDate <= today && today <= s.endDate;
          const n = new Set(data.assignments.filter((a) => a.sessionId === s.id).map((a) => a.사번)).size;
          return (
            <div className="list-item card tight" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  <span className="chip line">{moduleOf(s) === '1on1' ? 'SSI 1on1' : 'Group Survey'}</span>
                  {live ? <span className="chip ok">진행 중 · {dday(s.endDate)}</span> : <span className="chip">{s.endDate < today ? '종료' : '예정'}</span>}
                  <span className="small faint mono">{fmtDay(s.startDate)} ~ {fmtDay(s.endDate)}</span>
                </div>
                <b>{s.title}</b>
                <span className="small faint">대상 {n}명</span>
              </div>
              <button className="btn sm" onClick={() => setOpen(s)}><Icon name="users" className="icon sm" />참여 현황</button>
            </div>
          );
        })}
        {!sorted.length && <div className="empty">우리 회사가 대상인 진단이 아직 없습니다.</div>}
      </div>
    </>
  );
}
