import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { DashboardItem } from '../types';
import { isOneOnOne } from '../oneonone';
import { Icon, dday, fmtDay, useUI } from '../ui';
import { draftCount } from '../drafts';
import { useTexts } from '../texts';

export interface StartTarget { empId: string; name: string; relation: string; position?: string }
interface Props {
  name: string;
  empId: string;
  onStart: (sessionId: string, target: StartTarget | null) => void;
  onAuthLost: () => void;
}

export default function Dashboard({ name, empId, onStart, onAuthLost }: Props) {
  const ui = useUI();
  const tx = useTexts();
  const [items, setItems] = useState<DashboardItem[] | null>(null);

  useEffect(() => {
    api.dashboard().then(setItems).catch((e) => {
      if (e instanceof ApiError && e.code === 'AUTH') onAuthLost();
      else { setItems([]); ui.toast(e.message || '진단 목록을 불러오지 못했습니다.', true); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const Act = ({ sessionId, t, block, small }: { sessionId: string; t: StartTarget | null; block?: boolean; small?: boolean }) => {
    const n = draftCount(empId, sessionId, t?.empId, t?.relation);
    return <button className={`btn ${small ? 'sm' : ''} ${block ? 'block' : ''} ${n ? 'line' : ''}`} onClick={() => onStart(sessionId, t)}>{n ? `이어서 작성 (${n}문항 저장됨)` : '시작하기'}</button>;
  };

  return (
    <>
      <div className="page-head">
        <span className="label">내 진단</span>
        <h1>안녕하세요, {name || '임직원'} 님!</h1>
        <p className="muted">{items && items.length ? (() => { const n = items.reduce((a, it) => a + (it.targets ? it.targets.filter((t) => !t.submitted).length : it.general?.submitted ? 0 : 1), 0); return n ? `남은 진단 ${n}건이 있습니다.` : '모든 진단에 참여하셨습니다. 감사합니다.'; })() : '지금 참여할 수 있는 진단입니다.'}</p>
      </div>

      {items === null ? (
        <div className="empty">불러오는 중…</div>
      ) : items.length === 0 ? (
        <div className="empty stack s8"><b>지금 참여할 진단이 없습니다.</b><span className="small faint">진단이 열리면 소속 그룹사 HR이나 인재경영실에서 안내드립니다.</span></div>
      ) : (
        <div className="stack s32">
          {([['group', 'Group Survey', '조직문화 · 리더십 진단'], ['1on1', 'SSI 1on1', '1on1 운영 진단 · 익명']] as const).map(([mod, title, sub]) => {
            const list = items.filter((it) => (isOneOnOne(it.session) ? '1on1' : 'group') === mod);
            if (!list.length) return null;
            return (
          <section key={mod} className="stack s16" aria-labelledby={`dash-${mod}`}>
            <div className="row" style={{ alignItems: 'baseline', gap: 10 }}><h2 id={`dash-${mod}`} style={{ fontSize: 20 }}>{title}</h2><span className="small faint">{sub}</span></div>
          {list.map(({ session, targets, general }) => {
            const multi = session.surveyType === '다면';
            const oo = isOneOnOne(session);
            const done = multi ? targets!.filter((t) => t.submitted).length : general?.submitted ? 1 : 0;
            const total = multi ? targets!.length : 1;
            return (
              <article key={session.id} className="card session-card stack s16">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="stack s8" style={{ flex: 1, minWidth: 0 }}>
                    <div className="meta">
                      <span className="chip acc">{oo ? '익명 진단' : multi ? '다면진단' : session.type}</span>
                      <span className="chip line mono">{fmtDay(session.startDate)} ~ {fmtDay(session.endDate)}</span>
                      <span className="chip mono">{dday(session.endDate)}</span>
                      <span className="chip line">{tx(oo ? 'oo.duration' : 'group.duration')} 정도</span>
                    </div>
                    <h2>{session.title}</h2>
                  </div>
                  {!multi && (
                    <div className="hide-sm">
                      {general?.submitted
                        ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                        : <Act sessionId={session.id} t={null} />}
                    </div>
                  )}
                </div>
                <p className="small muted"><Icon name="shield" className="icon sm" /> {oo ? '응답은 사번·이름과 분리해 저장하고, 5명 이상 모인 팀 단위로만 집계합니다. 평가에는 쓰지 않습니다.' : '응답은 통계로만 보고하며, 응답 때문에 불이익을 받는 일은 없습니다.'}</p>

                {multi && (
                  <div className="stack s8">
                    <div className="row between">
                      <span className="flabel">평가할 리더 {targets!.length}명</span>
                      <span className="small faint mono">{done}/{total} 완료</span>
                    </div>
                    <div className="bar" aria-hidden="true"><i style={{ width: `${(done / total) * 100}%` }} /></div>
                    <div className="target-list">
                      {targets!.map((t) => (
                        <div className="target" key={`${t.empId}-${t.relation}`}>
                          <div className="who">
                            <span className="chip">{t.relation}</span>
                            <b>{t.name}</b>
                            {t.position && <span className="small faint">{t.position}</span>}
                          </div>
                          {t.submitted
                            ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                            : <Act sessionId={session.id} t={t} small />}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!multi && (
                  <div className="show-sm-only">
                    {general?.submitted
                      ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                      : <Act sessionId={session.id} t={null} block />}
                  </div>
                )}
              </article>
            );
          })}
          </section>
            );
          })}
        </div>
      )}
    </>
  );
}
