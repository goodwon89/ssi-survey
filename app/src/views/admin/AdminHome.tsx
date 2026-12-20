import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { api, ApiError } from '../../api';
import { downloadEmployeeTemplate, parseAssignments, MULTI_RULE, type UploadPreview } from '../../excel';
import * as XLSX from 'xlsx';
import { GROUP_COMPANIES, moduleOf, sessionStatus, type Assignment, type Module, type SessionStatus, type SurveySession } from '../../types';
import { Icon, Modal, fmtDay, useUI } from '../../ui';
import OoRosterCheck from './OoRosterCheck';
import { autoMulti, copyAsGeneral, downloadRows, peopleOf, rowsToFile } from '../../rosterTools';

interface Props {
  sessions: SurveySession[];
  assignments: Assignment[];
  setSessions: (s: SurveySession[]) => void;
  setAssignments: (a: Assignment[]) => void;
  onEdit: (s: SurveySession) => void;
  onNew: () => void;
  onResults: (s: SurveySession) => void;
  onAnalysis: () => void;
  module: Module;
}

const STATUS_TONE: Record<SessionStatus, string> = { '준비': 'line', '진행 중': 'ok', '마감': '', '보관': 'line' };

export default function AdminHome({ sessions, assignments, setSessions, setAssignments, onEdit, onNew, onResults, onAnalysis, module }: Props) {
  const ui = useUI();
  const [uploadSessionId, setUploadSessionId] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const oo = module === '1on1';
  const [showArchived, setShowArchived] = useState(false);
  const [cos, setCos] = useState<string[]>(GROUP_COMPANIES);
  useEffect(() => { api.listCompanies().then((l) => setCos(l.filter((c) => c.active).map((c) => c.name))).catch(() => { /* 기본 목록 */ }); }, []);
  const all = useMemo(() => sessions.filter((s) => moduleOf(s) === module).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')), [sessions, module]);
  const archivedN = all.filter((s) => s.archived).length;
  const mine = useMemo(() => all.filter((s) => showArchived || !s.archived), [all, showArchived]);
  const mineIds = useMemo(() => new Set(mine.map((s) => s.id)), [mine]);
  const [preview, setPreview] = useState<(UploadPreview & { key: string; file: string; generated?: Partial<Assignment>[]; note?: string }) | null>(null);
  const [srcId, setSrcId] = useState('');
  const [checkId, setCheckId] = useState('');

  const targetKey = uploadSessionId;
  const filtered = useMemo(() => assignments.filter((a) => (filter === 'all' ? mineIds.has(a.sessionId || '') : filter === '__none__' ? !a.sessionId : a.sessionId === filter)), [assignments, filter, mineIds]);

  const archive = async (s: SurveySession, on: boolean) => {
    if (on) {
      const ok = await ui.confirm({ title: '회차 보관', message: `[${s.id}] ${s.title}\n목록과 임직원 화면에서 숨깁니다. 응답·명단은 그대로 남고 분석에도 쓸 수 있습니다. 언제든 보관을 풀 수 있습니다.`, confirmText: '보관', cancelText: '취소' });
      if (!ok) return;
    }
    try { setSessions(await api.archiveSession(s.id, on)); ui.toast(on ? '보관했습니다.' : '보관을 풀었습니다.'); }
    catch (e) { ui.alert('처리하지 못했습니다', (e as Error).message); }
  };
  const removeSession = async (s: SurveySession) => {
    let imp: { assignments: number; responses: number; shares: number };
    try { imp = await api.sessionImpact(s.id); } catch (e) { return ui.alert('확인하지 못했습니다', (e as Error).message); }
    if (imp.responses > 0) {
      const ok = await ui.confirm({ title: '삭제할 수 없는 회차', message: `응답이 ${imp.responses.toLocaleString()}건 있어 지울 수 없습니다. 대신 [보관]하면 목록과 임직원 화면에서 숨기고 응답은 남깁니다.`, confirmText: '보관하기', cancelText: '닫기' });
      if (ok) archive(s, true);
      return;
    }
    const ok = await ui.confirm({
      title: '회차 삭제',
      message: `[${s.id}] ${s.title}\n회차와 대상자 명단 ${imp.assignments.toLocaleString()}건을 함께 지웁니다. 아직 응답은 없습니다. 되돌릴 수 없습니다.`,
      confirmText: '삭제', cancelText: '취소', danger: true, typeToConfirm: s.id,
    });
    if (!ok) return;
    try { setSessions(await api.deleteSession(s.id)); setAssignments(assignments.filter((a) => a.sessionId !== s.id)); ui.toast('회차를 삭제했습니다.'); }
    catch (e) { ui.alert('삭제하지 못했습니다', (e as Error).message); }
  };

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!targetKey) { ui.alert('회차를 먼저 골라 주세요', '명단을 넣을 회차를 고른 뒤 파일을 올려 주세요.'); return; }
    const sess = sessions.find((x) => x.id === targetKey);
    try {
      const p = await parseAssignments(file, assignments, sess?.surveyType || '일반', cos);
      setPreview({ ...p, key: targetKey, file: file.name });
    } catch { ui.alert('파일을 읽지 못했습니다', '엑셀 파일(.xlsx)인지 확인한 뒤 다시 올려 주세요.'); }
  };

  // 명단 빠르게 만들기: 지난 회차 명단 복사 / 조직도로 다면 배정
  const allSessions = useMemo(() => [...sessions].filter((x) => assignments.some((a) => a.sessionId === x.id)).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')), [sessions, assignments]);
  const targetSess = sessions.find((x) => x.id === targetKey);
  const generate = async (mode: 'copy' | 'multi') => {
    if (!targetKey) return ui.alert('회차를 먼저 골라 주세요', '명단을 넣을 회차를 고른 뒤 만들어 주세요.');
    const src = assignments.filter((a) => a.sessionId === srcId);
    if (!src.length) return ui.alert('가져올 명단을 골라 주세요', '명단이 있는 회차를 골라 주세요.');
    let rows: Partial<Assignment>[]; let note = '';
    if (mode === 'copy') {
      rows = copyAsGeneral(src);
      if (targetSess?.surveyType === '다면') return ui.alert('리더십 다면 회차입니다', '다면 회차는 [조직도로 다면 배정 만들기]를 써 주세요.');
      note = `[${srcId}] 명단 ${rows.length}명을 복사했습니다. 입·퇴사자는 엑셀로 받아 고친 뒤 올려 주세요.`;
    } else {
      const r = autoMulti(peopleOf(src));
      rows = r.rows;
      note = `리더 ${r.leaders}명의 배정 ${rows.length}건을 만들었습니다(본인·상사·동료 최대 3명·구성원). 동료를 바꾸려면 엑셀로 받아 고친 뒤 올려 주세요.` + (r.noRater.length ? ` 평가자를 찾지 못한 리더: ${r.noRater.slice(0, 5).join(', ')}${r.noRater.length > 5 ? ` 외 ${r.noRater.length - 5}명` : ''}` : '');
      if (!rows.length) return ui.alert('리더를 찾지 못했습니다', "명단의 [직책]에 팀장·본부장 같은 직책이 있어야 다면 배정을 만들 수 있습니다.");
    }
    const name = `${targetKey}_${mode === 'copy' ? '명단' : '다면배정'}.xlsx`;
    try {
      const p = await parseAssignments(rowsToFile(rows, name), assignments, targetSess?.surveyType || '일반', cos);
      setPreview({ ...p, key: targetKey, file: name, generated: rows, note });
    } catch (e) { ui.alert('명단을 만들지 못했습니다', (e as Error).message); }
  };

  const commit = async () => {
    if (!preview || preview.errors.length) return;
    setBusy(true);
    try {
      setAssignments(await api.uploadAssignments(preview.key, preview.rows));
      ui.alert('업로드 완료', `${preview.rows.length}건(사번 기준 ${preview.people}명)을 회차 [${preview.key}]에 저장했습니다.`);
      setPreview(null);
    } catch (err) { ui.alert('업로드 실패', err instanceof ApiError ? err.message : '명단을 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  const downloadShort = () => {
    if (!preview) return;
    const ws = XLSX.utils.json_to_sheet(preview.shortTargets.map((t) => ({ 사번: t.사번, 성명: t.성명, 그룹사명: t.그룹사명, 본인: t.본인, 상사: t.상사, 동료: t.동료, 구성원: t.구성원 })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '기준미달');
    XLSX.writeFile(wb, `${preview.key}_다면기준미달_배정.xlsx`);
  };

  return (
    <>
      <section className="card admin-section">
        <div className="row between">
          <h2>{oo ? '1on1 회차' : '진단 회차'}</h2>
          <div className="btns">
            {archivedN > 0 && <label className="check small"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />보관한 회차도 보기 ({archivedN})</label>}
            <button className="btn sm line" onClick={onAnalysis}><Icon name="chart" className="icon sm" />분석</button>
            <button className="btn sm" onClick={onNew}>+ 새 회차</button>
          </div>
        </div>
        <div className="list session-list">
          {mine.map((s) => {
            const st = sessionStatus(s);
            const n = new Set(assignments.filter((a) => a.sessionId === s.id).map((a) => a.사번)).size;
            return (
            <div className="list-item" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  <span className={`chip ${STATUS_TONE[st]}`}>{st}</span>
                  <span className="chip line mono">{s.id}</span>
                  {!oo && <span className="chip">{s.type}{s.surveyType === '다면' ? ' · 다면' : ''}</span>}
                  <span className="small faint mono">{fmtDay(s.startDate)} ~ {fmtDay(s.endDate)}</span>
                </div>
                <b className="li-title">{s.title}</b>
                <span className="small faint">대상 {n.toLocaleString()}명 · 응답 {(s.responses ?? 0).toLocaleString()}건{(s.responses ?? 0) > 0 ? ' · 문항 잠김' : ''}{s.autoRemind ? ' · 자동 독려 켜짐' : ''}</span>
                {(st === '준비' || st === '진행 중') && <Checklist s={s} rows={assignments.filter((a) => a.sessionId === s.id)} />}
              </div>
              <div className="btns">
                <button className="btn sm line" onClick={() => onResults(s)}>참여 현황</button>
                {oo && n > 0 && <button className="btn sm line" onClick={() => setCheckId(s.id)}>집계 미리보기</button>}
                <button className="btn sm line" onClick={() => onEdit(s)}>{(s.responses ?? 0) > 0 || oo ? '기간·안내 수정' : '수정·문항'}</button>
                {s.archived
                  ? <button className="btn sm ghost" onClick={() => archive(s, false)}>보관 풀기</button>
                  : <button className="btn sm ghost" onClick={() => ((s.responses ?? 0) > 0 ? archive(s, true) : removeSession(s))} style={(s.responses ?? 0) > 0 ? undefined : { color: 'var(--bad)' }}>{(s.responses ?? 0) > 0 ? '보관' : '삭제'}</button>}
              </div>
            </div>
            );
          })}
          {mine.length === 0 && <div className="empty">{oo ? '아직 1on1 회차가 없습니다. [+ 새 회차]로 시작해 주세요. (매년 3월 운영 권장)' : '아직 진단 회차가 없습니다. [+ 새 회차]로 시작해 주세요.'}</div>}
        </div>
      </section>

      {checkId && (
        <Modal id="oochk" width={760} title={`[${checkId}] 명단 집계 미리보기`} onClose={() => setCheckId('')} footer={<button className="btn" onClick={() => setCheckId('')}>닫기</button>}>
          <OoRosterCheck rows={assignments.filter((a) => a.sessionId === checkId)} />
        </Modal>
      )}

      <section className="card admin-section">
        <div className="row between">
          <h2>대상자 명단 올리기</h2>
          <div className="btns">
            {oo ? <button className="btn sm line" onClick={() => downloadEmployeeTemplate('1on1')}><Icon name="download" className="icon sm" />1on1 명단 양식</button> : <>
              <button className="btn sm line" onClick={() => downloadEmployeeTemplate('culture')}><Icon name="download" className="icon sm" />조직문화 양식</button>
              <button className="btn sm line" onClick={() => downloadEmployeeTemplate('leader')}><Icon name="download" className="icon sm" />리더십 다면 양식</button></>}
          </div>
        </div>

        <div className="grid g2" style={{ gap: 24 }}>
          <div className="stack s16">
            {oo ? (
              <div className="well stack s8 small">
                <b>1on1 명단 작성법</b>
                <p className="muted">한 사람당 한 줄입니다. <b>평가 대상(피진단자)을 적지 않습니다.</b> 팀장·본부장도 응답자로 넣으면, 각자 자기와 1on1을 하는 직속 상사에 대해 답합니다. 응답은 구성원 → 자기 팀, 팀장 → 본부, 본부장 → 회사로 모이므로 [본부(실)]·[팀]·[직책]이 정확해야 합니다. 올리면 검토 화면에서 어느 단위로 모이는지 미리 보여 드립니다.</p>
                <b>필요한 열</b>
                <p className="muted">그룹사명 · 사번 · 이름 · 본부(실) · 팀 · 직위 · 직책 · 입사일 · 생년월일 · 진단 구분(일반) · 이메일(선택)</p>
                <p className="muted">응답에는 사번·이름 대신 <b>그룹사·본부(실)·팀·직위·직책</b>과 <b>입사일로 계산한 근속 구간</b>만 남습니다. 팀이 비어 있으면 본부 단위로 묶입니다. 대상은 성과관리를 진행하는 그룹사 구성원입니다.</p>
              </div>
            ) : (
              <div className="well stack s8 small">
                <b>Group Survey 명단에 필요한 열</b>
                <p className="muted">공통: 그룹사명 · 사번 · 이름 · 본부(실) · 팀 · 직위 · 직책 · 입사일 · 직군 · 한국나이 · 성별 · 고용형태 · 생년월일 · 진단 구분 · 이메일(선택)</p>
                <details>
                  <summary className="small">조직문화(일반)와 리더십(다면) 입력 방법</summary>
                  <div className="stack s8" style={{ marginTop: 8 }}>
                    <p className="muted"><span className="chip">조직문화</span> [진단 구분]은 '일반'. 피진단자 열은 비워 둡니다.</p>
                    <p className="muted"><span className="chip acc">리더십 다면</span> [진단 구분]은 '다면'. [피진단자와의 관계·성명·사번]을 모두 채웁니다. 관계는 본인 / 상사 / 동료 / 구성원 중 하나이고, 한 사람이 여러 리더를 평가하면 리더마다 한 줄씩 씁니다.</p>
                  </div>
                </details>
              </div>
            )}
            <p className="tiny faint">생년월일 6자리(예: 900115)는 최초 로그인 확인에만 쓰고 결과 파일에는 넣지 않습니다. 그룹사명은 [그룹사 목록]과 같아야 합니다.</p>

            <div className="stack s8">
              <span className="flabel"><span className="steps-num">1</span>명단을 넣을 회차 고르기</span>
              <div className="field">
                <label htmlFor="up-sess" className="small">회차</label>
                <select id="up-sess" value={uploadSessionId} onChange={(e) => setUploadSessionId(e.target.value)}>
                  <option value="">회차를 고르세요</option>
                  {all.filter((s) => !s.archived).map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({oo ? '1on1' : s.surveyType})</option>)}
                </select>
              </div>
            </div>

            <div className="stack s8">
              <span className="flabel"><span className="steps-num">2</span>엑셀 파일 올리기 (.xlsx) 또는 지난 명단으로 만들기 — 저장 전에 검토 화면이 나옵니다</span>
              <div className="well stack s8 quick-roster">
                <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
                  <div className="field" style={{ flex: '1 1 220px' }}><label htmlFor="src-sess" className="small">가져올 명단</label>
                    <select id="src-sess" value={srcId} onChange={(e) => setSrcId(e.target.value)}>
                      <option value="">명단이 있는 회차를 고르세요</option>
                      {allSessions.filter((x) => x.id !== targetKey).map((x) => <option key={x.id} value={x.id}>[{x.id}] {x.title} ({new Set(assignments.filter((a) => a.sessionId === x.id).map((a) => a.사번)).size}명)</option>)}
                    </select></div>
                  {targetSess?.surveyType === '다면'
                    ? <button className="btn sm line" onClick={() => generate('multi')} disabled={!srcId || !targetKey}>조직도로 다면 배정 만들기</button>
                    : <button className="btn sm line" onClick={() => generate('copy')} disabled={!srcId || !targetKey}>명단 복사</button>}
                </div>
                <span className="tiny faint">{targetSess?.surveyType === '다면' ? '가져온 명단의 그룹사·본부·팀·직책으로 본인·상사·동료·구성원 배정을 만듭니다.' : '사람마다 한 줄씩 복사합니다. 고친 내용이 있으면 엑셀로 받아 고쳐 올려 주세요.'}</span>
              </div>
              <label className="drop">
                <input type="file" accept=".xlsx,.xls" onChange={upload} disabled={busy} />
                <Icon name="upload" /><br />{busy ? '올리는 중…' : '눌러서 파일을 고르거나 여기로 끌어 놓으세요'}
              </label>
            </div>

            {preview && (
              <div className="card tight stack s16" style={{ borderColor: preview.errors.length ? 'var(--bad)' : 'var(--accent)', boxShadow: `0 0 0 1px ${preview.errors.length ? 'var(--bad)' : 'var(--accent)'}` }} role="region" aria-label="업로드 검토">
                <div className="stack s8">
                  <span className="label">업로드 검토 · 아직 저장하지 않았습니다</span>
                  {preview.note && <p className="small">{preview.note}</p>}
                  {preview.generated && <div><button className="btn xs line" onClick={() => downloadRows(preview.generated!, preview.file)}><Icon name="download" className="icon sm" />만든 명단 엑셀로 받기</button></div>}
                  <b>{preview.file} → [{preview.key}]</b>
                  <p className="small muted">
                    {preview.rows.length}건 · 사번 기준 {preview.people}명
                    {preview.targets > 0 && ` · 피진단자 ${preview.targets}명`}
                    {` · 기존 배정 ${assignments.filter((a) => a.sessionId === preview.key).length}건은 이 명단으로 바뀝니다(제출된 응답은 유지).`}
                  </p>
                  <div className="row" style={{ gap: 6 }}>
                    {preview.byCompany.map(([c, n]) => <span key={c} className="chip line">{c} {n}명</span>)}
                  </div>
                  {preview.byRelation.length > 0 && (
                    <div className="row" style={{ gap: 6 }}>
                      {preview.byRelation.map(([r, n]) => <span key={r} className="chip">{r} {n}건</span>)}
                    </div>
                  )}
                </div>
                {preview.errors.length > 0 && (
                  <div className="stack s8">
                    <b className="small" style={{ color: 'var(--bad)' }}>오류 {preview.errors.length}건 — 고친 뒤 다시 올려 주세요</b>
                    <div className="scroll-box stack s8" style={{ maxHeight: 200 }} tabIndex={0} role="region" aria-label="오류 목록">
                      {preview.errors.map((x, i) => <p key={i} className="small" style={{ color: 'var(--bad)' }}>{x.row ? <b className="mono">{x.row}행 </b> : null}{x.msg}</p>)}
                    </div>
                  </div>
                )}
                {preview.warnings.length > 0 && (
                  <div className="stack s8">
                    <b className="small" style={{ color: 'var(--warn)' }}>확인 필요 {preview.warnings.length}건 — 저장은 가능합니다</b>
                    <div className="scroll-box stack s8" style={{ maxHeight: 200 }} tabIndex={0} role="region" aria-label="확인 필요 목록">
                      {preview.warnings.map((x, i) => <p key={i} className="small" style={{ color: 'var(--warn)' }}>{x.row ? <b className="mono">{x.row}행 </b> : null}{x.msg}</p>)}
                    </div>
                  </div>
                )}
                {preview.shortTargets.length > 0 && (
                  <div className="stack s8">
                    <div className="row between">
                      <b className="small">다면 기준 미달 배정 ({preview.shortTargets.length}명 · 기준 상사 {MULTI_RULE.상사} · 동료 {MULTI_RULE.동료} · 구성원 {MULTI_RULE.구성원})</b>
                      <button className="btn xs line" onClick={downloadShort}><Icon name="download" className="icon sm" />엑셀</button>
                    </div>
                    <div className="tbl-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                      <table>
                        <thead><tr><th>피진단자</th><th>그룹사</th><th className="r">본인</th><th className="r">상사</th><th className="r">동료</th><th className="r">구성원</th></tr></thead>
                        <tbody>
                          {preview.shortTargets.slice(0, 200).map((t) => (
                            <tr key={t.사번}><td>{t.성명} <span className="tiny faint mono">{t.사번}</span></td><td>{t.그룹사명}</td>
                              <td className="r">{t.본인}</td>
                              <td className="r" style={{ color: t.상사 < MULTI_RULE.상사 ? 'var(--warn)' : undefined }}>{t.상사}</td>
                              <td className="r" style={{ color: t.동료 < MULTI_RULE.동료 ? 'var(--warn)' : undefined }}>{t.동료}</td>
                              <td className="r" style={{ color: t.구성원 < MULTI_RULE.구성원 ? 'var(--warn)' : undefined }}>{t.구성원}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                {!preview.errors.length && !preview.warnings.length && <p className="banner ok small">문제가 없습니다.</p>}
                {oo && preview.rows.length > 0 && <OoRosterCheck rows={preview.rows as Assignment[]} />}
                <div className="btns">
                  <button className="btn line" onClick={() => setPreview(null)}>취소</button>
                  <button className="btn" onClick={commit} disabled={busy || preview.errors.length > 0}>{busy ? '저장 중…' : `${preview.rows.length}건 저장`}</button>
                </div>
              </div>
            )}
          </div>

          <div className="stack s16">
            <div className="row between">
              <b>기등록 대상자 목록 ({filtered.length}건)</b>
            </div>
            <div className="field">
              <label htmlFor="flt" className="small">진단별 보기</label>
              <select id="flt" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">{oo ? '1on1 회차 전체' : 'Group Survey 전체'}</option>
                <option value="__none__">회차 없음</option>
                {mine.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({oo ? '1on1' : s.surveyType})</option>)}
              </select>
            </div>
            <div className="scroll-box list" tabIndex={0} role="region" aria-label="등록된 대상자 목록">
              {filtered.slice(0, 500).map((a, i) => (
                <div className="list-item" key={i} style={{ padding: '10px 12px' }}>
                  <div className="grow">
                    <div className="row" style={{ gap: 6 }}>
                      <b className="small">{a.이름}{a.직위 ? ` (${a.직위})` : ''}</b>
                      <span className="chip">{a['진단 구분'] || '일반'}</span>
                      {a.sessionId && <span className="chip line mono">{a.sessionId}</span>}
                    </div>
                    {a['피진단자 성명'] && <p className="tiny" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>피진단자: {a['피진단자 성명']} ({a['피진단자와의 관계']})</p>}
                  </div>
                  <span className="chip mono">{a.사번}</span>
                </div>
              ))}
              {filtered.length > 500 && <p className="tiny faint" style={{ textAlign: 'center' }}>처음 500건만 보입니다. 회차로 걸러 보세요.</p>}
              {filtered.length === 0 && <div className="empty">등록된 대상자가 없습니다.</div>}
            </div>
          </div>
        </div>
      </section>

    </>
  );
}

/** 오픈 전 점검: 문항 · 명단 · 기간 · 이메일 보유 · (다면) 리더 수 */
function Checklist({ s, rows }: { s: SurveySession; rows: Assignment[] }) {
  const people = new Map(rows.map((r) => [r.사번, r]));
  const withMail = [...people.values()].filter((r) => (r.이메일 || '').includes('@')).length;
  const mailPct = people.size ? Math.round((withMail / people.size) * 100) : 0;
  const qn = s.questions?.length ?? 0;
  const items: [boolean, string][] = [
    [qn > 0, qn > 0 ? `문항 ${qn}개` : '문항 없음'],
    [people.size > 0, people.size > 0 ? `명단 ${people.size}명` : '명단 없음(임직원 화면에 안 보임)'],
    [!!s.startDate && !!s.endDate && s.startDate <= s.endDate, `기간 ${Math.max(0, Math.round((Date.parse(s.endDate) - Date.parse(s.startDate)) / 86400000) + 1)}일`],
    [!s.autoRemind || mailPct >= 80, `이메일 ${mailPct}%`],
  ];
  if (s.surveyType === '다면') { const t = new Set(rows.map((r) => r['피진단자 사번']).filter(Boolean)).size; items.push([t > 0, `평가 대상 리더 ${t}명`]); }
  const bad = items.filter(([ok]) => !ok).length;
  return (
    <div className="checklist" aria-label="오픈 전 점검">
      {items.map(([ok, t]) => <span key={t} className={`chk ${ok ? 'ok' : 'no'}`}><Icon name={ok ? 'check' : 'alert'} className="icon xs" />{t}</span>)}
      {bad > 0 && <span className="tiny" style={{ color: 'var(--warn)' }}>확인 필요 {bad}건</span>}
    </div>
  );
}
