// 운영: 그룹사 목록 · 작업 기록 · 데이터 관리(보유 기간 파기, 예시 데이터 정리, 오류 기록, 전체 초기화)
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { api, type CompanyRow, type LogRow, type PurgeInfo } from '../../api';
import { RETENTION_YEARS } from '../Consent';
import { fmtDateTime, useUI } from '../../ui';
import { fillPreview, loadTexts, setTextsCache, TEXT_DEFAULTS, TEXT_DEFS } from '../../texts';

const ACTION_LABEL: Record<string, string> = {
  saveSession: '회차 저장', deleteSession: '회차 삭제', archiveSession: '회차 보관', restoreSession: '보관 해제', uploadAssignments: '명단 업로드',
  deleteAssignment: '명단 삭제', deleteResult: '응답 삭제', importResults: '지난 결과 가져오기', exportResults: '응답 원자료 열람', oneOnOneResults: '1on1 응답 열람',
  getSnapshot: '스냅샷 열람', saveSnapshot: '스냅샷 저장', deleteSnapshot: '스냅샷 삭제', resetPassword: '임직원 비밀번호 초기화', remindMail: '독려 메일',
  shareResult: '결과 공유', unshare: '공유 거두기', sharedSnapshot: '공유 결과 열람', sharedOneOnOne: '공유 1on1 열람', saveUser: '계정 저장', deleteUser: '계정 삭제',
  issueReset: '재설정 링크 발급', register: '가입 신청', staffLogin: 'HR 로그인', saveCompanies: '그룹사 목록 저장', purgeOld: '보유 기간 지난 데이터 파기',
  cleanDemo: '예시 데이터 정리', resetAll: '전체 초기화', backup: '자동 백업',
};

export default function Ops({ tab, master, onResetAll }: { tab: '안내 문구' | '그룹사 목록' | '작업 기록' | '데이터 관리'; master: boolean; onResetAll: () => void }) {
  if (tab === '안내 문구') return <Texts />;
  if (tab === '그룹사 목록') return <Companies master={master} />;
  if (tab === '작업 기록') return <Log />;
  return <Data master={master} onResetAll={onResetAll} />;
}

function Companies({ master }: { master: boolean }) {
  const ui = useUI();
  const [list, setList] = useState<CompanyRow[] | null>(null);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => { api.listCompanies().then(setList).catch(() => setList([])); }, []);
  const up = (l: CompanyRow[]) => { setList(l); setDirty(true); };
  const move = (i: number, d: number) => { if (!list) return; const l = [...list]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); up(l); };
  const add = () => {
    const n = name.trim();
    if (!n || !list) return;
    if (list.some((c) => c.name === n)) return ui.alert('이미 있습니다', `${n}은(는) 이미 목록에 있습니다.`);
    up([...list, { name: n, order: list.length + 1, active: true }]); setName('');
  };
  const save = async () => {
    if (!list) return;
    try { setList(await api.saveCompanies(list.map((c) => ({ name: c.name, active: c.active })))); setDirty(false); ui.toast('그룹사 목록을 저장했습니다.'); }
    catch (e) { ui.alert('저장하지 못했습니다', (e as Error).message); }
  };
  return (
    <section className="card admin-section stack s16">
      <div className="stack s8">
        <h2>그룹사 목록</h2>
        <p className="small muted">로그인 화면, 명단 업로드 검사, 가입 신청, 결과 공유가 모두 이 목록을 씁니다. 명단의 [그룹사명]이 이 목록과 다르면 업로드를 막습니다. 매각·편입이 생기면 여기서 사용을 끄거나 추가해 주세요.</p>
      </div>
      {list === null ? <div className="empty">불러오는 중…</div> : (
        <ul className="co-list">
          {list.map((c, i) => (
            <li key={c.name} className={c.active ? '' : 'off'}>
              <span className="mono tiny faint">{i + 1}</span>
              <b>{c.name}</b>
              {!c.active && <span className="chip line">사용 안 함</span>}
              {master && <span className="row" style={{ gap: 4, marginLeft: 'auto' }}>
                <button className="icon-btn" aria-label={`${c.name} 위로`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></button>
                <button className="icon-btn" aria-label={`${c.name} 아래로`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
                <button className="btn xs line" onClick={() => up(list.map((x, k) => (k === i ? { ...x, active: !x.active } : x)))}>{c.active ? '사용 끄기' : '다시 사용'}</button>
              </span>}
            </li>
          ))}
        </ul>
      )}
      {master && (
        <div className="row" style={{ gap: 8 }}>
          <input type="text" aria-label="추가할 그룹사 이름" placeholder="새 그룹사 이름" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} style={{ maxWidth: 260 }} />
          <button className="btn sm line" onClick={add} disabled={!name.trim()}><Plus className="icon sm" />추가</button>
          <button className="btn sm" onClick={save} disabled={!dirty} style={{ marginLeft: 'auto' }}>변경 저장</button>
        </div>
      )}
      {!master && <p className="small faint">목록 변경은 총괄관리자만 할 수 있습니다.</p>}
    </section>
  );
}

function Log() {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [q, setQ] = useState('');
  const load = (query = q) => { setRows(null); api.listLog(query).then(setRows).catch(() => setRows([])); };
  useEffect(() => { load(''); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card admin-section stack s16">
      <div className="stack s8">
        <h2>작업 기록</h2>
        <p className="small muted">누가 언제 무엇을 했는지 최근 500건을 보여 줍니다. 응답 원자료 열람, 명단 업로드, 삭제, 결과 공유, 계정 변경이 모두 남습니다. 전체 기록은 스프레드시트 [log] 시트에 있습니다.</p>
      </div>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input type="search" aria-label="기록 검색" placeholder="계정, 작업, 회차 코드로 검색" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <button className="btn sm line" type="submit">검색</button>
      </form>
      {rows === null ? <div className="empty">불러오는 중…</div> : !rows.length ? <p className="small faint">기록이 없습니다.</p> : (
        <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: 'auto' }} tabIndex={0} aria-label="작업 기록 표"><table>
          <thead><tr><th>시각</th><th>계정</th><th>작업</th><th>내용</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}><td className="small mono nowrap">{fmtDateTime(r.timestamp)}</td><td className="small mono">{r.actor}</td>
              <td className="small">{ACTION_LABEL[r.action] || r.action}</td><td className="small faint">{r.detail}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function Data({ master, onResetAll }: { master: boolean; onResetAll: () => void }) {
  const ui = useUI();
  const [years, setYears] = useState(RETENTION_YEARS);
  const [pv, setPv] = useState<PurgeInfo | null>(null);
  const [errs, setErrs] = useState<{ timestamp: string; action: string; message: string }[] | null>(null);
  useEffect(() => { if (master) api.purgePreview(years).then(setPv).catch(() => setPv(null)); }, [years, master]);
  useEffect(() => { api.listErrors().then(setErrs).catch(() => setErrs([])); }, []);

  const purge = async () => {
    if (!pv || !pv.sessions.length) return;
    const ok = await ui.confirm({
      title: '보유 기간 지난 데이터 파기',
      message: `${pv.cutoff} 이전에 끝난 회차 ${pv.sessions.length}개(${pv.sessions.join(', ')})의 명단 ${pv.assignments}건, 응답 ${pv.results + pv.oneonone}건, 참여 기록 ${pv.participation}건과 남는 회차가 없는 임직원 계정 ${pv.accounts}개를 지웁니다.\n분석 스냅샷은 남습니다. 되돌릴 수 없습니다.`,
      confirmText: '파기', cancelText: '취소', danger: true, typeToConfirm: '파기',
    });
    if (!ok) return;
    try { const r = await api.purgeOld(years, '파기'); ui.alert('파기 완료', `회차 ${r.sessions.length}개와 관련 데이터를 지웠습니다.`); setPv(await api.purgePreview(years)); }
    catch (e) { ui.alert('파기하지 못했습니다', (e as Error).message); }
  };
  const cleanDemo = async () => {
    const ok = await ui.confirm({
      title: '예시 데이터 정리', message: "사번이 DM27로 시작하는 예시 응답과 명단을 모두 지웁니다. '27 실제 운영 시작 전에 한 번 실행해 주세요.\n실제 임직원 데이터에는 영향이 없습니다.",
      confirmText: '정리', cancelText: '취소', danger: true, typeToConfirm: '예시 정리',
    });
    if (!ok) return;
    try { const r = await api.cleanDemo('예시 정리'); ui.alert('정리 완료', `예시 데이터 ${r.removed.toLocaleString()}행을 지웠습니다.`); }
    catch (e) { ui.alert('정리하지 못했습니다', (e as Error).message); }
  };

  return (
    <>
      <section className="card admin-section stack s16">
        <div className="stack s8">
          <h2>백업</h2>
          <p className="small muted">스프레드시트 메뉴 <b>SSI Survey → 자동 백업 켜기</b>를 한 번 실행하면 매일 밤 2시에 Drive [SSI Survey 백업] 폴더로 사본을 만들고 최근 30개를 보관합니다. 큰 작업(명단 재업로드, 파기) 전에는 <b>지금 백업하기</b>를 눌러 두세요.</p>
        </div>
      </section>

      {master && (
        <section className="card admin-section stack s16">
          <div className="stack s8">
            <h2>보유 기간 지난 데이터 파기</h2>
            <p className="small muted">개인정보 안내에 적은 보유 기간(진단 종료일로부터 {RETENTION_YEARS}년)이 지난 회차를 지웁니다. 연도별 추이 분석에 필요한 값은 먼저 스냅샷으로 저장해 두세요.</p>
          </div>
          <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
            <div className="field" style={{ width: 160 }}><label htmlFor="py">보유 기간</label>
              <select id="py" value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}년</option>)}</select></div>
            <p className="small" style={{ flex: 1 }}>{pv ? (pv.sessions.length ? <>파기 대상: <b>{pv.sessions.length}개 회차</b> ({pv.sessions.join(', ')}) · 응답 {pv.results + pv.oneonone}건 · 계정 {pv.accounts}개</> : <>지금 파기할 회차가 없습니다. ({pv.cutoff} 이전 종료 기준)</>) : '확인하는 중…'}</p>
            <button className="btn sm danger" onClick={purge} disabled={!pv?.sessions.length}>파기</button>
          </div>
        </section>
      )}

      <section className="card admin-section stack s16">
        <div className="stack s8">
          <h2>서버 오류 기록</h2>
          <p className="small muted">사용자에게 "처리 중 오류"로 보인 서버 오류입니다. 같은 오류가 반복되면 Apps Script 실행 기록과 함께 확인해 주세요.</p>
        </div>
        {errs === null ? <div className="empty">불러오는 중…</div> : !errs.length ? <p className="small faint">기록된 오류가 없습니다.</p> : (
          <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }} tabIndex={0} aria-label="오류 기록 표"><table>
            <thead><tr><th>시각</th><th>요청</th><th>내용</th></tr></thead>
            <tbody>{errs.map((r, i) => <tr key={i}><td className="small mono nowrap">{fmtDateTime(r.timestamp)}</td><td className="small mono">{r.action}</td><td className="small">{r.message}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>

      {master && (
        <section className="card admin-section stack s12">
          <h2>운영 시작 전 정리</h2>
          <p className="small muted">시연용 '27 예시 응답(사번 DM27…, 이름 끝 '(더미)')을 지웁니다.</p>
          <div><button className="btn sm line" onClick={cleanDemo}>예시 데이터 정리</button></div>
        </section>
      )}

      {master && (
        <section className="card admin-section stack s8">
          <h2 style={{ color: 'var(--bad)' }}>전체 초기화</h2>
          <p className="small muted">Group Survey와 SSI 1on1의 모든 진단 회차, 대상자 명단, 응답, 임직원 비밀번호, 공유본을 지웁니다. HR 담당자 계정과 그룹사 목록은 남습니다. 되돌릴 수 없으니 먼저 백업해 두세요.</p>
          <div><button className="btn sm danger" onClick={onResetAll}>전체 초기화</button></div>
        </section>
      )}
    </>
  );
}

/** 안내 문구: 바꾼 것만 저장, 비우면 기본값 */
function Texts() {
  const ui = useUI();
  const [over, setOver] = useState<Record<string, string> | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadTexts(true).then((v) => { setOver(v); setDraft(v); }); }, []);
  if (!over) return <div className="empty">불러오는 중…</div>;
  const val = (k: string) => draft[k] ?? '';
  const changed = TEXT_DEFS.filter((d) => (draft[d.key] || '') !== (over[d.key] || ''));
  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, string | null> = {};
      changed.forEach((d) => { const v = (draft[d.key] || '').trim(); body[d.key] = !v || v === TEXT_DEFAULTS[d.key] ? null : v; });
      const next = await api.saveTexts(body);
      setOver(next); setDraft(next); setTextsCache(next);
      ui.toast('안내 문구를 저장했습니다. 임직원 화면과 메일에 바로 적용됩니다.');
    } catch (e) { ui.alert('저장하지 못했습니다', (e as Error).message); }
    finally { setBusy(false); }
  };
  const groups = [...new Set(TEXT_DEFS.map((d) => d.group))];
  return (
    <section className="card admin-section stack s24">
      <div className="row between">
        <div className="stack s8">
          <h2>안내 문구</h2>
          <p className="small muted">임직원이 보는 서약·응답 보호 안내·완료 화면과 독려 메일 문구입니다. 비워 두면 기본 문구를 씁니다. 메일 문구의 {'{이름}'} 같은 표시는 보낼 때 실제 값으로 바뀝니다.</p>
        </div>
        <button className="btn sm" onClick={save} disabled={busy || !changed.length}>{busy ? '저장하는 중…' : changed.length ? `변경 ${changed.length}건 저장` : '저장'}</button>
      </div>
      {groups.map((g) => (
        <div key={g} className="stack s16">
          <h3 className="small strong">{g}</h3>
          {TEXT_DEFS.filter((d) => d.group === g).map((d) => {
            const custom = !!(over[d.key] || '').trim();
            return (
              <div key={d.key} className="field text-edit">
                <label htmlFor={`tx-${d.key}`}>{d.label} {custom ? <span className="chip acc">바꿈</span> : <span className="chip line">기본</span>}</label>
                {d.help && <span className="help">{d.help}</span>}
                {d.multiline
                  ? <textarea id={`tx-${d.key}`} rows={d.key.startsWith('remind.') ? 7 : 3} value={val(d.key)} placeholder={TEXT_DEFAULTS[d.key]} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value })} />
                  : <input id={`tx-${d.key}`} type="text" value={val(d.key)} placeholder={TEXT_DEFAULTS[d.key]} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value })} />}
                <div className="row between">
                  <span className="tiny faint">{d.vars ? `쓸 수 있는 표시: ${d.vars}` : ''}</span>
                  {custom && <button type="button" className="btn xs ghost" onClick={() => setDraft({ ...draft, [d.key]: '' })}>기본 문구로</button>}
                </div>
                {d.key.startsWith('remind.') && d.multiline && (
                  <details className="tiny"><summary>미리보기</summary><p className="pre muted" style={{ marginTop: 6 }}>{fillPreview(val(d.key) || TEXT_DEFAULTS[d.key], {})}</p></details>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
