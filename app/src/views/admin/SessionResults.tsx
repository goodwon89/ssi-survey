import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api';
import { exportIncomplete, exportResults, MULTI_RULE } from '../../excel';
import * as XLSX from 'xlsx';
import type { Assignment, SubmissionKey, SurveySession } from '../../types';
import { Icon, dday, fmtDay, useUI } from '../../ui';
import { daysLeft } from '../../types';
import { fillPreview, useTexts } from '../../texts';
import { withMeta } from '../../seed';
import { isOneOnOne } from '../../oneonone';

interface Props {
  session: SurveySession;
  assignments: Assignment[];
  setAssignments: (a: Assignment[]) => void;
  onBack: () => void;
  /** 그룹사 담당자: 자사 참여 여부만 보고, 지우거나 결과를 받을 수 없음 */
  companyView?: boolean;
}

export default function SessionResults({ session, assignments, setAssignments, onBack, companyView }: Props) {
  const ui = useUI();
  const multi = session.surveyType === '다면';
  const oo = isOneOnOne(session);
  const canDelete = (done: boolean) => !companyView && !(done && oo); // 1on1 응답은 사람과 이어지지 않아 개별 삭제 불가
  const [subs, setSubs] = useState<SubmissionKey[] | null>(null);
  const [group, setGroup] = useState('전체');
  const [q, setQ] = useState('');
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyShort, setOnlyShort] = useState(true);

  const load = () => api.submissions(session.id).then(setSubs).catch((e) => { setSubs([]); ui.toast(e.message, true); });
  useEffect(() => { load(); }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const targets = useMemo(() => assignments.filter((a) => a.sessionId === session.id && (a['진단 구분'] || '일반') === (multi ? '다면' : '일반')), [assignments, session.id, multi]);
  const keyOf = (a: Assignment) => (multi ? `${a.사번}|${a['피진단자 사번']}|${a['피진단자와의 관계']}` : a.사번);
  const doneSet = useMemo(() => new Set((subs || []).map((r) => (multi ? `${r.empId}|${r.targetEmpId}|${r.relation}` : r.empId))), [subs, multi]);
  const isDone = (a: Assignment) => doneSet.has(keyOf(a));

  const total = targets.length;
  const doneCount = targets.filter(isDone).length;
  const rate = total ? Math.round((doneCount / total) * 100) : 0;

  const groups = useMemo(() => {
    const m: Record<string, { total: number; done: number }> = {};
    targets.forEach((a) => {
      const g = a.그룹사명 || '미지정';
      m[g] = m[g] || { total: 0, done: 0 };
      m[g].total++;
      if (isDone(a)) m[g].done++;
    });
    return Object.entries(m).sort(([a], [b]) => a.localeCompare(b, 'ko'));
  }, [targets, doneSet]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = targets.filter((a) => {
    if (group !== '전체' && (a.그룹사명 || '미지정') !== group) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [a.이름, a.팀, a['본부(실)'], multi ? a['피진단자 성명'] : ''].some((v) => (v || '').toLowerCase().includes(s));
  });
  const vDone = view.filter(isDone);
  const vTodo = view.filter((a) => !isDone(a));
  const incompleteAll = targets.filter((a) => !isDone(a));

  // 피진단자별 다면 기준 충족 현황
  type Cov = { 사번: string; 성명: string; 그룹사명: string; a: Record<string, number>; d: Record<string, number>; status: '충족' | '응답 미달' | '배정 미달' };
  const coverage = useMemo<Cov[]>(() => {
    if (!multi) return [];
    const m = new Map<string, Cov>();
    targets.forEach((x) => {
      const id = x['피진단자 사번'] || '';
      if (!m.has(id)) {
        const self = assignments.find((y) => y.사번 === id);
        m.set(id, { 사번: id, 성명: x['피진단자 성명'] || '', 그룹사명: self?.그룹사명 || x.그룹사명 || '', a: {}, d: {}, status: '충족' });
      }
      const c = m.get(id)!;
      const rel = x['피진단자와의 관계'] || '-';
      c.a[rel] = (c.a[rel] || 0) + 1;
      if (isDone(x)) c.d[rel] = (c.d[rel] || 0) + 1;
    });
    const rules = Object.entries(MULTI_RULE) as [string, number][];
    return [...m.values()].map((c) => {
      const assignedShort = rules.some(([r, n]) => (c.a[r] || 0) < n);
      const doneShort = rules.some(([r, n]) => (c.d[r] || 0) < n);
      return { ...c, status: assignedShort ? '배정 미달' : doneShort ? '응답 미달' : '충족' } as Cov;
    }).sort((x, y) => (x.status === y.status ? x.성명.localeCompare(y.성명, 'ko') : x.status === '충족' ? 1 : y.status === '충족' ? -1 : x.status.localeCompare(y.status, 'ko')));
  }, [targets, doneSet, assignments, multi]); // eslint-disable-line react-hooks/exhaustive-deps
  const covCount = (st: Cov['status']) => coverage.filter((c) => c.status === st).length;
  const covView = onlyShort ? coverage.filter((c) => c.status !== '충족') : coverage;
  const downloadCoverage = () => {
    const rows = coverage.map((c) => ({
      피진단자사번: c.사번, 성명: c.성명, 그룹사명: c.그룹사명, 상태: c.status,
      '본인 응답': `${c.d['본인'] || 0}/${c.a['본인'] || 0}`,
      '상사 응답': `${c.d['상사'] || 0}/${c.a['상사'] || 0}`, '동료 응답': `${c.d['동료'] || 0}/${c.a['동료'] || 0}`, '구성원 응답': `${c.d['구성원'] || 0}/${c.a['구성원'] || 0}`,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), '다면기준');
    XLSX.writeFile(wb, `${session.title}_다면기준현황.xlsx`);
  };

  const download = async () => {
    setBusy(true);
    try {
      const rows = await api.exportResults(session.id);
      if (!rows.length) return ui.alert('받을 응답이 없습니다', '아직 제출된 응답이 없습니다.');
      exportResults(withMeta(session), rows);
    } catch (e) { ui.alert('결과를 내려받지 못했습니다', e instanceof ApiError ? e.message : '잠시 후 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };

  const delResult = async (a: Assignment) => {
    try {
      setSubs(await api.deleteResult({ sessionId: session.id, empId: a.사번, targetEmpId: multi ? a['피진단자 사번'] : undefined, relation: multi ? a['피진단자와의 관계'] : undefined }));
      ui.toast('응답을 삭제했습니다. 해당 임직원이 다시 응답할 수 있습니다.');
    } catch (e) { ui.alert('응답을 지우지 못했습니다', (e as Error).message || '잠시 후 다시 시도해 주세요.'); }
    setConfirmKey(null);
  };

  const delAssign = async (a: Assignment) => {
    try {
      setAssignments(await api.deleteAssignment({ sessionId: session.id, empId: a.사번, targetEmpId: multi ? a['피진단자 사번'] : undefined, relation: multi ? a['피진단자와의 관계'] : undefined }));
      ui.toast('해당 대상자의 배정이 성공적으로 삭제되었습니다.');
    } catch (e) { ui.alert('배정을 지우지 못했습니다', (e as Error).message || '잠시 후 다시 시도해 주세요.'); }
    setConfirmKey(null);
  };

  const Person = ({ a, done }: { a: Assignment; done: boolean }) => {
    const k = (done ? 'r:' : 'a:') + keyOf(a);
    return (
      <div className="list-item" style={{ padding: '12px 14px', display: 'block' }}>
        <div className="row between" style={{ flexWrap: 'nowrap' }}>
          <div className="grow">
            <div className="row" style={{ gap: 6 }}>
              <b className="small">{a.이름}{a.직위 ? ` (${a.직위})` : ''}</b>
              <span className="chip">{a.그룹사명 || '기타'}</span>
              {a.팀 && <span className="tiny faint">{a.팀}</span>}
            </div>
            {multi && a['피진단자 성명'] && (
              <p className="tiny" style={{ marginTop: 4, color: 'var(--accent-strong)', fontWeight: 700 }}>
                {done ? '피진단자' : '평가 대상'}: {a['피진단자 성명']} ({a['피진단자와의 관계']})
              </p>
            )}
          </div>
          {!done && <span className="chip line">미완료</span>}
          {confirmKey !== k && canDelete(done) && (
            <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => setConfirmKey(k)} title={done ? '응답 기록을 삭제하여 재응답할 수 있게 합니다.' : '해당 임직원의 진단 배정을 삭제합니다.'}>
              {done ? '응답 삭제' : '배정 삭제'}
            </button>
          )}
        </div>
        {confirmKey === k && (
          <div className="confirm-row">
            <span style={{ marginRight: 'auto' }}>{done ? '이 응답을 지우면 되돌릴 수 없습니다. 해당 임직원은 다시 응답할 수 있습니다.' : '이 배정을 지우면 되돌릴 수 없습니다.'}</span>
            <button className="btn xs line" onClick={() => setConfirmKey(null)}>취소</button>
            <button className="btn xs danger" onClick={() => (done ? delResult(a) : delAssign(a))}>{done ? '응답 삭제' : '배정 삭제'}</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="back" className="icon sm" />목록으로 돌아가기</button>

      <section className="card admin-section stack s24">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="stack s8">
            <div className="row"><h2>{session.title} · 참여 현황</h2><span className="chip line mono">{fmtDay(session.startDate)} ~ {fmtDay(session.endDate)} · {dday(session.endDate)}</span><span className="chip acc">{oo ? 'SSI 1on1' : multi ? '다면진단' : '일반진단'}</span></div>
            <p className="small faint">{oo ? '1on1 진단은 응답 내용과 참여자를 따로 저장합니다. 이 화면은 누가 참여했는지만 보여 주며, 응답 내용은 [SSI 1on1 분석]에서 5명 이상 단위로만 봅니다.' : '새로고침을 누르면 최신 제출 현황을 불러옵니다.'}</p>
          </div>
          <div className="btns">
            <button className="btn sm line" onClick={() => { setSubs(null); load(); }}><Icon name="refresh" className="icon sm" />새로고침</button>
            {!oo && !companyView && <button className="btn sm" onClick={download} disabled={busy || !subs?.length}><Icon name="download" className="icon sm" />결과 엑셀 다운로드 ({subs?.length ?? 0}건)</button>}
            <button className="btn sm sec2" onClick={() => (incompleteAll.length ? exportIncomplete(session, incompleteAll) : ui.alert('미참여자가 없습니다', '배정된 모든 인원이 참여했습니다.'))}><Icon name="download" className="icon sm" />미참여자 엑셀 다운로드 ({incompleteAll.length}건)</button>
          </div>
        </div>

        {subs === null ? <div className="empty">참여 현황을 불러오는 중입니다…</div> : (
          <>
            <div className="kpis">
              <div className="kpi"><span className="kpi-l">총 참여율 (건수 기준)</span><span className="kpi-v" style={{ color: 'var(--accent-strong)' }}>{rate}<small>%</small></span><div className="bar"><i style={{ width: `${rate}%` }} /></div></div>
              <div className="kpi"><span className="kpi-l">참여 완료 건수</span><span className="kpi-v">{doneCount}<small>건</small></span></div>
              <div className="kpi"><span className="kpi-l">배정 대상 건수</span><span className="kpi-v">{total}<small>건</small></span></div>
            </div>

            {incompleteAll.length > 0 && <RemindPanel session={session} pending={incompleteAll} group={group} companyView={!!companyView} />}

            {multi && (
              <div className="stack s16">
                <div className="row between">
                  <div className="stack s8">
                    <b className="row" style={{ gap: 6 }}><Icon name="target" className="icon sm" />피진단자별 다면 기준 현황</b>
                    <p className="small faint">기준: 상사 {MULTI_RULE.상사}명 · 동료 {MULTI_RULE.동료}명 · 구성원 {MULTI_RULE.구성원}명 이상 응답 ('26 해석 원칙). 숫자는 응답/배정입니다.</p>
                  </div>
                  <div className="btns">
                    <span className="chip ok">충족 {covCount('충족')}</span>
                    <span className="chip warn">응답 미달 {covCount('응답 미달')}</span>
                    <span className="chip bad">배정 미달 {covCount('배정 미달')}</span>
                    <label className="check small"><input type="checkbox" checked={onlyShort} onChange={(e) => setOnlyShort(e.target.checked)} />미달만 보기</label>
                    <button className="btn xs line" onClick={downloadCoverage}><Icon name="download" className="icon sm" />엑셀</button>
                  </div>
                </div>
                <div className="tbl-wrap" style={{ maxHeight: 360, overflowY: 'auto' }} tabIndex={0} role="region" aria-label="피진단자별 다면 기준 현황 표">
                  <table>
                    <thead><tr><th>피진단자</th><th>그룹사</th><th>상태</th><th className="r">본인</th><th className="r">상사</th><th className="r">동료</th><th className="r">구성원</th></tr></thead>
                    <tbody>
                      {covView.map((c) => (
                        <tr key={c.사번}>
                          <td>{c.성명} <span className="tiny faint mono">{c.사번}</span></td>
                          <td>{c.그룹사명}</td>
                          <td><span className={`chip ${c.status === '충족' ? 'ok' : c.status === '응답 미달' ? 'warn' : 'bad'}`}>{c.status}</span></td>
                          <td className="r mono">{c.d['본인'] || 0}/{c.a['본인'] || 0}</td>
                          {(Object.entries(MULTI_RULE) as [string, number][]).map(([r, n]) => <td key={r} className="r mono" style={{ color: (c.d[r] || 0) < n ? 'var(--warn)' : undefined }}>{c.d[r] || 0}/{c.a[r] || 0}</td>)}
                        </tr>
                      ))}
                      {!covView.length && <tr><td colSpan={7} className="faint" style={{ textAlign: 'center' }}>{coverage.length ? '미달인 피진단자가 없습니다.' : '배정된 피진단자가 없습니다.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <p className="tiny faint">배정 미달은 배정 인원부터 기준보다 적어 모두 응답해도 기준을 채울 수 없는 경우입니다. 명단을 보완해 다시 올려 주세요.</p>
              </div>
            )}

            <div className="stack s16">
              <div className="row between">
                <div className="stack s8">
                  <b className="row" style={{ gap: 6 }}><Icon name="building" className="icon sm" />그룹사별 진행 현황</b>
                  <p className="small faint">회사 카드를 누르면 아래 명단이 그 회사로 좁혀집니다.</p>
                </div>
                <button className={`btn sm ${group === '전체' ? '' : 'line'}`} onClick={() => { setGroup('전체'); setQ(''); }}>전체 그룹사 보기</button>
              </div>
              <div className="company-cards">
                {groups.map(([g, v]) => {
                  const r = v.total ? Math.round((v.done / v.total) * 100) : 0;
                  return (
                    <button key={g} className="company-card" aria-pressed={group === g} onClick={() => setGroup(g)}>
                      <div className="row between" style={{ flexWrap: 'nowrap' }}><b className="small">{g}</b><span className={`chip ${r === 100 ? 'ok' : r > 50 ? 'acc' : ''}`}>{r}%</span></div>
                      <div className="row between tiny faint"><span>완료/배정</span><span className="mono" style={{ color: 'var(--ink)', fontWeight: 700 }}>{v.done}건 / {v.total}건</span></div>
                      <div className="bar"><i style={{ width: `${r}%`, background: r === 100 ? 'var(--ok)' : undefined }} /></div>
                    </button>
                  );
                })}
                {!groups.length && <div className="empty">배정된 대상자가 없습니다. 목록 화면에서 대상자 명단을 업로드해 주세요.</div>}
              </div>
            </div>

            <div className="stack s16">
              <div className="row between">
                <div className="stack s8">
                  <b className="row" style={{ gap: 8 }}>{group === '전체' ? '전체 그룹사' : group} 직원 현황 <span className="chip">{view.length}명 검색됨</span></b>
                  <p className="small faint">이름, 부서, 평가 대상 이름으로 찾을 수 있습니다.</p>
                </div>
                <div style={{ width: 260, maxWidth: '100%' }}>
                  <input type="search" aria-label="직원 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 부서, 평가 대상" />
                </div>
              </div>
              <div className="grid g2">
                <div className="stack s8">
                  <div className="row between"><b className="row" style={{ gap: 6 }}><span className="dot ok" />참여 완료자 ({vDone.length}명)</b><span className="chip ok">완료</span></div>
                  <div className="scroll-box list" style={{ maxHeight: 520 }} tabIndex={0} role="region" aria-label="참여 완료자 목록">
                    {vDone.map((a) => <Person key={keyOf(a)} a={a} done />)}
                    {!vDone.length && <div className="empty">참여 완료자가 없습니다.</div>}
                  </div>
                </div>
                <div className="stack s8">
                  <div className="row between"><b className="row" style={{ gap: 6 }}><span className="dot bad" />미참여자 ({vTodo.length}명)</b><span className="chip bad">미완료</span></div>
                  <div className="scroll-box list" style={{ maxHeight: 520 }} tabIndex={0} role="region" aria-label="미참여자 목록">
                    {vTodo.map((a) => <Person key={keyOf(a)} a={a} done={false} />)}
                    {!vTodo.length && <div className="empty" style={{ color: 'var(--ok)' }}>해당 그룹사는 배정된 모든 인원이 완료했습니다.</div>}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}

/** 미참여자 독려: 문구 복사(메신저·메일), 명단 복사, 인재경영실은 명단의 이메일로 바로 발송 */
function RemindPanel({ session, pending, group, companyView }: { session: SurveySession; pending: Assignment[]; group: string; companyView: boolean }) {
  const ui = useUI();
  const left = daysLeft(session.endDate);
  const people = [...new Map(pending.filter((a) => group === '전체' || (a.그룹사명 || '미지정') === group).map((a) => [a.사번, a])).values()];
  const tx = useTexts();
  const oo = isOneOnOne(session);
  const def = tx(left <= 1 ? 'remind.last' : 'remind.mid');
  const [body, setBody] = useState(def);
  const [subject, setSubject] = useState(tx('remind.subject'));
  const fill = (t: string, name?: string) => fillPreview(t, { 이름: name, 제목: session.title, 마감: session.endDate, 남은일: Math.max(0, left), 소요: tx(oo ? 'oo.duration' : 'group.duration'), 링크: window.location.origin + window.location.pathname });
  const [info, setInfo] = useState<{ pending: number; withEmail: number; quota: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const scope = group === '전체' ? undefined : group;
  const copy = async (t: string, msg: string) => { try { await navigator.clipboard.writeText(t); ui.toast(msg); } catch { ui.alert('복사하지 못했습니다', '브라우저가 복사를 막았습니다. 글을 직접 선택해 복사해 주세요.'); } };
  const check = async () => { setBusy(true); try { setInfo(await api.remindMail({ sessionId: session.id, company: scope, dryRun: true })); } catch (e) { ui.alert('확인하지 못했습니다', (e as Error).message); } finally { setBusy(false); } };
  const send = async () => {
    if (!info) return;
    const ok = await ui.confirm({ title: '독려 메일 보내기', message: `${scope || '전체 그룹사'} 미참여자 ${info.pending}명 중 이메일이 있는 ${info.withEmail}명에게 메일을 보냅니다.\n보내는 사람은 Apps Script를 배포한 계정이며, 보낸 뒤에는 거둘 수 없습니다.`, confirmText: `${info.withEmail}명에게 보내기`, cancelText: '취소' });
    if (!ok) return;
    setBusy(true);
    try { const r = await api.remindMail({ sessionId: session.id, company: scope, subject, body }); ui.alert('보냈습니다', `${r.sent}명에게 메일을 보냈습니다.${r.skipped ? ` 이메일이 없는 ${r.skipped}명은 문구를 복사해 따로 안내해 주세요.` : ''}`); setInfo(null); }
    catch (e) { ui.alert('보내지 못했습니다', (e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <details className="remind card tight" open={left >= 0 && left <= 3}>
      <summary><Icon name="chat" className="icon sm" />미참여자 독려 <span className="chip warn">{people.length}명{scope ? ` · ${scope}` : ''}</span>{left >= 0 && left <= 3 && <span className="chip bad">마감 {left === 0 ? '오늘' : `${left}일 전`}</span>}</summary>
      <div className="stack s12" style={{ marginTop: 12 }}>
        {!companyView && <div className="field"><label htmlFor="rm-s">메일 제목</label><input id="rm-s" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>}
        <div className="field"><label htmlFor="rm-b">안내 문구</label><span className="help">{'{이름} {제목} {마감} {남은일} {소요} {링크}'}는 보낼 때 실제 값으로 바뀝니다. 기본 문구는 [계정·권한 관리 → 안내 문구]에서 바꿉니다.</span>
          <textarea id="rm-b" rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm line" onClick={() => copy(fill(body.replace(/\{이름\}님, /g, '')), '안내 문구를 복사했습니다.')}>문구 복사</button>
          <button className="btn sm line" onClick={() => copy(people.map((a) => `${a.이름}\t${a.사번}\t${a.그룹사명 || ''}\t${a.팀 || ''}`).join('\n'), `미참여자 ${people.length}명을 복사했습니다.`)}>미참여자 명단 복사</button>
          {!companyView && (info
            ? <><span className="small">이메일 있음 <b>{info.withEmail}</b>/{info.pending}명 · 오늘 남은 발송 {info.quota}통</span><button className="btn sm" onClick={send} disabled={busy || !info.withEmail}>메일 보내기</button></>
            : <button className="btn sm" onClick={check} disabled={busy}>메일 대상 확인</button>)}
        </div>
        {!companyView && <p className="tiny faint">메일은 명단의 [이메일] 열이 있는 사람에게만 갑니다. 하루 발송 한도는 Google 계정에 따라 100~1,500통입니다.</p>}
      </div>
    </details>
  );
}
