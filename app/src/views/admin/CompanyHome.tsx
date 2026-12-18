// 참여 현황 목록 — 그룹사 HR(자사만)·그룹 경영진·조회 권한 계정용. 응답 내용 없이 참여 여부만
import { useState } from 'react';
import { BarChart3, Users } from 'lucide-react';
import { MODULE_BRANDS, moduleKey, moduleOf, type Assignment, type Module, type StaffUser, type SurveySession } from '../../types';
import { dday, fmtDay, todayKST } from '../../ui';
import SessionResults from './SessionResults';

interface Props {
  me: StaffUser; module: Module; sessions: SurveySession[]; assignments: Assignment[];
  onAnalysis?: () => void;
}

export default function CompanyHome({ me, module, sessions, assignments, onAnalysis }: Props) {
  const [open, setOpen] = useState<SurveySession | null>(null);
  if (open) return <SessionResults session={open} assignments={assignments} setAssignments={() => {}} onBack={() => setOpen(null)} companyView />;
  const today = todayKST();
  const list = sessions.filter((s) => moduleOf(s) === module).sort((a, b) => b.startDate.localeCompare(a.startDate));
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
          const live = s.startDate <= today && today <= s.endDate;
          const n = new Set(assignments.filter((a) => a.sessionId === s.id).map((a) => a.사번)).size;
          return (
            <div className="list-item card tight" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  {live ? <span className="chip ok">진행 중 · {dday(s.endDate)}</span> : <span className="chip">{s.endDate < today ? '종료' : '예정'}</span>}
                  <span className="small faint mono">{fmtDay(s.startDate)} ~ {fmtDay(s.endDate)}</span>
                </div>
                <b>{s.title}</b>
                <span className="small faint">{affiliate ? '자사 ' : ''}대상 {n}명</span>
              </div>
              <button className="btn sm" onClick={() => setOpen(s)}><Users className="icon sm" />참여 현황</button>
            </div>
          );
        })}
        {!list.length && <div className="empty">볼 수 있는 회차가 아직 없습니다.</div>}
      </div>
    </div>
  );
}
