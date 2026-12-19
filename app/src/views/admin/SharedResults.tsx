// 결과 공유본 — 인재경영실이 확정한 결과를 경영진·그룹사 HR에게 읽기 전용으로
import { lazy, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type ShareMeta, type SnapshotMeta } from '../../api';
import type { OoRow } from '../../oneonone';
import { GROUP_COMPANIES, type Module, type StaffUser, type SurveySession } from '../../types';
import { Icon, fmtDateTime, useUI } from '../../ui';

const OneOnOneAdmin = lazy(() => import('./OneOnOneAdmin'));
const SharedAnalysisLazy = lazy(() => import('./Analysis').then((m) => ({ default: m.SharedAnalysis })));

const audienceLabel = (a: string) => (a === 'owner' ? '그룹 경영진' : `${a} HR`);

/** 경영진·그룹사 HR 화면: 공유받은 결과 목록과 보기 */
export default function SharedResults({ module, me, sessions }: { module: Module; me: StaffUser; sessions: SurveySession[] }) {
  const ui = useUI();
  const kind = module === 'group' ? 'group' : 'oneonone';
  const [list, setList] = useState<ShareMeta[] | null>(null);
  const [open, setOpen] = useState<{ meta: ShareMeta; json?: string; rows?: OoRow[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.listShares().then((l) => setList(l.filter((x) => x.kind === kind))).catch(() => setList([])); }, [kind]);

  const show = async (meta: ShareMeta) => {
    setBusy(true);
    try {
      if (meta.kind === 'group') setOpen({ meta, json: await api.sharedSnapshot(meta.id) });
      else setOpen({ meta, rows: await api.sharedOneOnOne(meta.id) });
    } catch (e) { ui.alert('열 수 없습니다', e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  if (open) {
    return (
      <div className="stack s16">
        <button className="back" onClick={() => setOpen(null)}><Icon name="back" className="icon sm" />결과 목록</button>
        {open.json && <SharedAnalysisLazy json={open.json} label={open.meta.label} />}
        {open.rows && (
          <>
            <div className="banner info small"><b>{open.meta.label}</b> · {fmtDateTime(open.meta.sharedAt)} 공유 · 5명 이상 단위만 표시</div>
            <OneOnOneAdmin sessions={sessions} assignments={[]} me={me} shared={{ rows: open.rows, sessionId: open.meta.sessionId, label: open.meta.label }} />
          </>
        )}
      </div>
    );
  }

  return (
    <section className="card admin-section stack s16">
      <div className="stack s8">
        <h2 className="row" style={{ gap: 8 }}><Icon name="file" />공유받은 결과</h2>
        <p className="small faint">인재경영실이 확정해 {me.role === 'GROUP_OWNER' ? '경영진께' : `${me.company}에`} 공유한 결과입니다. 응답 원자료나 개인 응답은 포함되지 않습니다.</p>
      </div>
      {list === null ? <div className="empty">불러오는 중…</div> : !list.length ? (
        <div className="empty stack s8"><b>아직 공유된 결과가 없습니다.</b><span className="small faint">분석이 끝나면 인재경영실이 이곳에 올립니다.</span></div>
      ) : (
        <ul className="share-list">
          {list.map((x) => (
            <li key={x.id}>
              <div className="stack s4"><b>{x.label}</b><span className="tiny faint">{fmtDateTime(x.sharedAt)} 공유</span></div>
              <button className="btn sm" onClick={() => show(x)} disabled={busy}>열기</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 인재경영실 분석 화면 안: 공유본 만들기·거두기 */
export function ShareBar({ kind, sessionId, snapshots, defaultLabel }: { kind: 'group' | 'oneonone'; sessionId?: string; snapshots?: SnapshotMeta[] | null; defaultLabel?: string }) {
  const ui = useUI();
  const [shares, setShares] = useState<ShareMeta[] | null>(null);
  const [audience, setAudience] = useState('owner');
  const [snap, setSnap] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [cos, setCos] = useState<string[]>(GROUP_COMPANIES);
  useEffect(() => {
    api.listShares().then(setShares).catch(() => setShares([]));
    api.listCompanies().then((l) => setCos(l.filter((c) => c.active).map((c) => c.name))).catch(() => { /* 기본 목록 */ });
  }, []);
  const mine = useMemo(() => (shares || []).filter((x) => x.kind === kind && (kind === 'group' || x.sessionId === sessionId)), [shares, kind, sessionId]);

  const share = async () => {
    const lb = (label || defaultLabel || '').trim() + (audience === 'owner' ? '' : ` (${audience})`);
    if (kind === 'group' && !snap) return ui.alert('스냅샷을 골라 주세요', '공유는 저장된 스냅샷 단위로 합니다. 결과를 확정하면 먼저 [스냅샷으로 저장]을 눌러 주세요.');
    if (!lb.trim()) return ui.alert('이름이 필요합니다', '받는 사람이 알아볼 수 있는 이름을 적어 주세요. 예: 2027 조직문화 진단 결과');
    const ok = await ui.confirm({ title: '결과 공유', message: `'${lb}'을(를) ${audienceLabel(audience)}에게 공유합니다.\n${kind === 'oneonone' && audience !== 'owner' ? `${audience} 응답만 보이며, ` : ''}응답 원자료는 공유되지 않습니다.`, confirmText: '공유', cancelText: '취소' });
    if (!ok) return;
    setBusy(true);
    try { setShares(await api.shareResult({ kind, audience, label: lb, snapshotId: snap || undefined, sessionId })); setLabel(''); ui.toast('공유했습니다.'); }
    catch (e) { ui.alert('공유하지 못했습니다', (e as Error).message); }
    finally { setBusy(false); }
  };
  const unshare = async (x: ShareMeta) => {
    const ok = await ui.confirm({ title: '공유 거두기', message: `'${x.label}'을(를) ${audienceLabel(x.audience)} 화면에서 내립니다.`, confirmText: '거두기', cancelText: '취소', danger: true });
    if (!ok) return;
    try { setShares(await api.unshare(x.id)); } catch (e) { ui.alert('공유를 거두지 못했습니다', (e as Error).message); }
  };

  return (
    <details className="share-bar">
      <summary><Icon name="users" className="icon sm" />경영진·그룹사에 결과 공유 {mine.length ? <span className="chip line">{mine.length}건 공유 중</span> : null}</summary>
      <div className="stack s12" style={{ marginTop: 12 }}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          {kind === 'group' && (
            <div className="field" style={{ flex: '1 1 220px' }}><label htmlFor="sh-snap">스냅샷</label>
              <select id="sh-snap" value={snap} onChange={(e) => { setSnap(e.target.value); const m = snapshots?.find((x) => x.id === e.target.value); if (m) setLabel(m.label); }}>
                <option value="">고르세요</option>{(snapshots || []).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select></div>
          )}
          <div className="field" style={{ flex: '1 1 180px' }}><label htmlFor="sh-aud">받는 사람</label>
            <select id="sh-aud" value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="owner">그룹 경영진</option>{cos.map((c) => <option key={c} value={c}>{c} HR</option>)}
            </select></div>
          <div className="field" style={{ flex: '2 1 240px' }}><label htmlFor="sh-l">이름</label>
            <input id="sh-l" type="text" value={label} placeholder={defaultLabel || '예: 2027 조직문화 진단 결과'} onChange={(e) => setLabel(e.target.value)} /></div>
          <button className="btn sm" onClick={share} disabled={busy}>공유</button>
        </div>
        {kind === 'group' && <p className="tiny faint">그룹사 HR에게는 그 회사 범위로 계산해 저장한 스냅샷을 공유해 주세요.</p>}
        {!!mine.length && (
          <ul className="share-list">
            {mine.map((x) => (
              <li key={x.id}>
                <div className="stack s4"><b className="small">{x.label}</b><span className="tiny faint">{audienceLabel(x.audience)} · {fmtDateTime(x.sharedAt)}</span></div>
                <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => unshare(x)}>거두기</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

