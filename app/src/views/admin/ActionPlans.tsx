// 개선 과제 — 결과를 본 뒤 조직(팀·본부)마다 1~2개를 정하고, 다음 회차에서 지난 과제와 점수를 함께 봄
import { useEffect, useMemo, useState } from 'react';
import { api, type ActionItem } from '../../api';
import { useUI } from '../../ui';

export interface ActionUnit { unit: string; label: string; score: number | null; note?: string; type?: string; solutions?: string[] }
interface Props {
  sessionId: string;
  /** 같은 기능의 지난 회차 — 그 회차에 정한 과제를 함께 보여 줌 */
  prevSessionIds: string[];
  units: ActionUnit[];
  scoreLabel: string;
  fmt: (v: number | null) => string;
  areas: string[];
  canEdit: (unit: string) => boolean;
  /** 유형이 있으면(1on1) 유형별 실행 현황을 함께 보여 줌 */
  typeOrder?: string[];
}
const STATUSES: ActionItem['status'][] = ['계획', '진행 중', '완료'];

export default function ActionPlans({ sessionId, prevSessionIds, units, scoreLabel, fmt, areas, canEdit, typeOrder }: Props) {
  const ui = useUI();
  const [items, setItems] = useState<ActionItem[] | null>(null);
  const [form, setForm] = useState({ unit: '', area: '', text: '', owner: '' });
  const [busy, setBusy] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const ids = useMemo(() => [sessionId, ...prevSessionIds], [sessionId, prevSessionIds]);
  useEffect(() => { setItems(null); api.listActions(ids).then(setItems).catch(() => setItems([])); }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = units.filter((u) => canEdit(u.unit));
  const cur = (items || []).filter((a) => a.sessionId === sessionId);
  const prev = (items || []).filter((a) => a.sessionId !== sessionId);
  const merge = (list: ActionItem[]) => setItems([...(items || []).filter((a) => a.sessionId !== sessionId), ...list]);

  const add = async () => {
    if (!form.unit || !form.text.trim()) return ui.alert('조직과 과제를 적어 주세요', '어느 조직의 과제인지 고르고, 무엇을 할지 한 문장으로 적어 주세요.');
    if (cur.filter((a) => a.unit === form.unit).length >= 2) {
      const ok = await ui.confirm({ title: '과제가 이미 2개 있습니다', message: '한 조직에 과제가 많으면 실행이 흐려집니다. 그래도 추가할까요?', confirmText: '추가', cancelText: '취소' });
      if (!ok) return;
    }
    setBusy(true);
    try { merge(await api.saveAction({ sessionId, ...form, status: '계획' })); setForm({ ...form, text: '', owner: '' }); ui.toast('개선 과제를 추가했습니다.'); }
    catch (e) { ui.alert('저장하지 못했습니다', (e as Error).message); }
    finally { setBusy(false); }
  };
  const setStatus = async (a: ActionItem, status: ActionItem['status']) => {
    try { merge(await api.saveAction({ ...a, status })); } catch (e) { ui.alert('바꾸지 못했습니다', (e as Error).message); }
  };
  const remove = async (a: ActionItem) => {
    const ok = await ui.confirm({ title: '개선 과제 삭제', message: `'${a.text}'를 지웁니다.`, confirmText: '삭제', cancelText: '취소', danger: true });
    if (!ok) return;
    try { merge(await api.deleteAction(a.id)); } catch (e) { ui.alert('지우지 못했습니다', (e as Error).message); }
  };

  const picked = units.find((u) => u.unit === form.unit);
  const rollup = typeOrder ? typeOrder.map((t) => {
    const us = units.filter((u) => u.type === t);
    const withA = us.filter((u) => cur.some((a) => a.unit === u.unit));
    const done = withA.filter((u) => cur.filter((a) => a.unit === u.unit).every((a) => a.status === '완료'));
    return { t, n: us.length, a: withA.length, d: done.length };
  }) : null;
  const shown = units.filter((u) => !onlyMine || cur.some((a) => a.unit === u.unit) || prev.some((a) => a.unit === u.unit));
  return (
    <div className="stack s16">
      <p className="small muted">결과 공유 뒤 조직마다 과제를 1~2개 정해 적어 두면, 다음 회차 결과를 볼 때 지난 과제와 점수를 나란히 봅니다. 과제는 팀장과 함께 정하고, 사람이 아니라 운영 방식(주기·형식·대화 주제)을 적어 주세요.</p>
      {rollup && (
        <div className="type-rollup" aria-label="유형별 실행 현황">
          {rollup.map((x) => (
            <div key={x.t} className="tr-cell">
              <span className="small strong">{x.t}</span>
              <span className="mono">{x.d}<small>/{x.n} 완료</small></span>
              <span className="tiny faint">과제 정한 단위 {x.a}</span>
              <div className="bar" aria-hidden="true"><i style={{ width: `${x.n ? (x.d / x.n) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </div>
      )}
      {editable.length > 0 && (
        <div className="well stack s8">
          <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '2 1 220px' }}><label htmlFor="ap-u" className="small">조직</label>
              <select id="ap-u" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                <option value="">고르세요</option>{editable.map((u) => <option key={u.unit} value={u.unit}>{u.label} ({scoreLabel} {fmt(u.score)})</option>)}
              </select></div>
            {picked?.solutions && (
              <div className="field" style={{ flex: '2 1 240px' }}><label htmlFor="ap-s" className="small">{picked.type} 처방에서 고르기</label>
                <select id="ap-s" value="" onChange={(e) => { if (e.target.value) setForm({ ...form, text: e.target.value, area: form.area || (picked.type || '') }); }}>
                  <option value="">처방을 고르면 과제 칸에 채워집니다</option>{picked.solutions.map((x) => <option key={x} value={x}>{x}</option>)}
                </select></div>
            )}
            <div className="field" style={{ flex: '1 1 140px' }}><label htmlFor="ap-a" className="small">영역</label>
              <select id="ap-a" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })}><option value="">선택 안 함</option>{[...(picked?.type ? [picked.type] : []), ...areas].map((a) => <option key={a}>{a}</option>)}</select></div>
            <div className="field" style={{ flex: '3 1 260px' }}><label htmlFor="ap-t" className="small">과제</label>
              <input id="ap-t" type="text" maxLength={300} value={form.text} placeholder="예: 격주 화요일 30분 1on1을 팀 일정에 고정" onChange={(e) => setForm({ ...form, text: e.target.value })} /></div>
            <div className="field" style={{ flex: '1 1 120px' }}><label htmlFor="ap-o" className="small">담당</label>
              <input id="ap-o" type="text" maxLength={60} value={form.owner} placeholder="예: 인사팀장" onChange={(e) => setForm({ ...form, owner: e.target.value })} /></div>
            <button className="btn sm" onClick={add} disabled={busy}>추가</button>
          </div>
        </div>
      )}
      <label className="check small"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />과제가 있는 조직만 보기</label>
      {items === null ? <div className="empty">불러오는 중…</div> : (
        <div className="tbl-wrap" tabIndex={0} role="region" aria-label="개선 과제 표"><table>
          <thead><tr><th>조직</th><th className="r">{scoreLabel}</th><th>이번 과제</th><th>지난 회차 과제</th></tr></thead>
          <tbody>
            {shown.map((u) => {
              const mine = cur.filter((a) => a.unit === u.unit);
              const old = prev.filter((a) => a.unit === u.unit);
              return (
                <tr key={u.unit}>
                  <td className="small"><b>{u.label}</b>{u.note && <div className="tiny faint">{u.note}</div>}</td>
                  <td className="r mono">{fmt(u.score)}</td>
                  <td>{mine.length ? mine.map((a) => (
                    <div key={a.id} className="ap-item">
                      <span className="small">{a.area && <span className="chip line">{a.area}</span>} {a.text}{a.owner && <span className="tiny faint"> · {a.owner}</span>}</span>
                      {canEdit(u.unit) ? (
                        <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <select aria-label="진행 상태" value={a.status} onChange={(e) => setStatus(a, e.target.value as ActionItem['status'])} className="sm-select">{STATUSES.map((st) => <option key={st}>{st}</option>)}</select>
                          <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => remove(a)} aria-label={`${a.text} 삭제`}>삭제</button>
                        </span>
                      ) : <span className="chip">{a.status}</span>}
                    </div>
                  )) : <span className="tiny faint">-</span>}</td>
                  <td>{old.length ? old.map((a) => <div key={a.id} className="small">{a.text} <span className={`chip ${a.status === '완료' ? 'ok' : 'line'}`}>{a.status}</span></div>) : <span className="tiny faint">-</span>}</td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={4} className="faint" style={{ textAlign: 'center' }}>표시할 조직이 없습니다.</td></tr>}
          </tbody>
        </table></div>
      )}
    </div>
  );
}
