// 계정·권한 관리 — HR 플랫폼과 같은 방식(가입 승인 · 역할 · 기능별 권한 · 1회용 재설정 링크)
import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Pencil, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { api, ApiError } from '../../api';
import {
  GROUP_COMPANIES, LEVEL_LABEL, levelFor, MODULE_BRANDS, ROLE_LABEL, ROLE_MAX, ROLE_PRESETS,
  type AccessLevel, type ModuleKey, type StaffRole, type StaffUser,
} from '../../types';
import { useUI } from '../../ui';

interface Props { me: StaffUser; companies: string[]; onResetAll: () => void; onUsers: (u: StaffUser[]) => void }
const LEVELS: AccessLevel[] = ['none', 'view', 'edit', 'admin'];
const RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2, admin: 3 };
const MODS: ModuleKey[] = ['group', 'oneonone'];
const fmt = (iso: string) => (iso ? iso.slice(0, 10) : '—');
const roleFromRequest = (r: string): { role: StaffRole; company: string } =>
  r === 'all' ? { role: 'GROUP_HR', company: '' } : r === 'owner' ? { role: 'GROUP_OWNER', company: '' } : { role: 'AFFILIATE_MANAGER', company: r };

export default function Accounts({ me, companies, onResetAll, onUsers }: Props) {
  const ui = useUI();
  const [users, setUsers] = useState<StaffUser[] | null>(null);
  const [edit, setEdit] = useState<StaffUser | null>(null);
  const [link, setLink] = useState<{ link: string; name: string; email: string; expiresHours: number } | null>(null);
  const [resetId, setResetId] = useState('');
  const master = me.access.master;
  const opts = [...new Set([...GROUP_COMPANIES, ...companies])].sort((a, b) => a.localeCompare(b, 'ko'));

  const set = (list: StaffUser[]) => { setUsers(list); onUsers(list); };
  useEffect(() => { api.listUsers().then(set).catch((e) => { setUsers([]); ui.toast((e as Error).message, true); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = (users || []).filter((u) => u.status === 'PENDING');
  const others = (users || []).filter((u) => u.status !== 'PENDING');

  const approve = (u: StaffUser) => setEdit({ ...u, ...roleFromRequest(u.requestedCompany), permissions: {} });
  const remove = async (u: StaffUser) => {
    const ok = await ui.confirm({ title: u.status === 'PENDING' ? '가입 신청 거절' : '계정 삭제', message: `${u.name}(${u.email}) ${u.status === 'PENDING' ? '가입 신청을 거절하고 지웁니다.' : '계정을 지웁니다. 바로 로그인할 수 없게 됩니다.'}`, confirmText: u.status === 'PENDING' ? '거절' : '삭제', cancelText: '취소', danger: true });
    if (!ok) return;
    try { set(await api.deleteUser(u.id)); ui.toast(u.status === 'PENDING' ? '가입 신청을 거절했습니다.' : '계정을 삭제했습니다.'); }
    catch (e) { ui.alert('처리 실패', (e as Error).message); }
  };
  const issue = async (u: StaffUser) => {
    try { const r = await api.issueReset(u.id); setLink(r); }
    catch (e) { ui.alert('링크 발급 실패', e instanceof ApiError ? e.message : String(e)); }
  };
  const resetEmp = async () => {
    const id = resetId.trim().toUpperCase();
    if (!id) return;
    const ok = await ui.confirm({ title: '임직원 비밀번호 초기화', message: `사번 ${id}의 비밀번호를 지웁니다.\n해당 임직원은 다음 로그인 때 생년월일 6자리로 들어와 비밀번호를 다시 정합니다.`, confirmText: '초기화', cancelText: '취소' });
    if (!ok) return;
    try { await api.resetPassword(id); ui.toast(`${id} 비밀번호를 초기화했습니다.`); setResetId(''); }
    catch (e) { ui.alert('초기화 실패', (e as Error).message); }
  };

  return (
    <>
      {!master && <div className="banner info" style={{ marginBottom: 16 }}>조회 전용입니다. 계정 승인·권한 변경은 총괄관리자만 할 수 있습니다.</div>}

      <section className="card admin-section stack s16">
        <div className="row between">
          <h2 className="row" style={{ gap: 8 }}><UserCheck className="icon" />가입 승인 대기 {pending.length > 0 && <span className="chip warn">{pending.length}명</span>}</h2>
        </div>
        {users === null ? <div className="empty">불러오는 중…</div> : !pending.length ? <p className="small faint">승인 대기 중인 가입 신청이 없습니다.</p> : (
          <div className="tbl-wrap"><table>
            <thead><tr><th>성명</th><th>이메일</th><th>신청 소속</th><th>신청일</th><th /></tr></thead>
            <tbody>{pending.map((u) => (
              <tr key={u.id}><td>{u.name}</td><td className="mono small">{u.email}</td>
                <td>{u.requestedCompany === 'all' ? '인재경영실' : u.requestedCompany === 'owner' ? '그룹 경영진' : `${u.requestedCompany} HR`}</td>
                <td className="small faint">{fmt(u.createdAt)}</td>
                <td className="r">{master && <><button className="btn xs" onClick={() => approve(u)}>승인</button> <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => remove(u)}>거절</button></>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card admin-section stack s16">
        <div className="stack s8">
          <h2 className="row" style={{ gap: 8 }}><ShieldCheck className="icon" />계정 · 권한</h2>
          <p className="small muted">역할이 기본 권한을 정하고, 계정별로 기능마다 조정할 수 있습니다. 그룹사 HR은 자사 참여 현황만, 그룹 경영진은 조회만 할 수 있습니다. 비밀번호는 관리자가 정하지 않고 1회용 링크로 본인이 정합니다.</p>
        </div>
        <div className="tbl-wrap perm-cards"><table>
          <thead><tr><th>성명</th><th>이메일·계정 ID</th><th>역할</th><th>상태</th>{MODS.map((m) => <th key={m}>{MODULE_BRANDS[m].name}</th>)}<th>최근 로그인</th><th /></tr></thead>
          <tbody>{others.map((u) => (
            <tr key={u.id}>
              <td data-label="성명"><b>{u.name}</b>{u.isMaster && <span className="chip acc" style={{ marginLeft: 6 }}>총괄</span>}{u.id === me.id && <span className="chip" style={{ marginLeft: 6 }}>나</span>}</td>
              <td data-label="계정" className="mono small">{u.email}</td>
              <td data-label="역할">{u.role ? ROLE_LABEL[u.role] : '—'}{u.company && <span className="small faint"> · {u.company}</span>}</td>
              <td data-label="상태"><span className={`chip ${u.status === 'ACTIVE' ? 'ok' : 'bad'}`}>{u.status === 'ACTIVE' ? '사용' : '중지'}</span>{!u.hasPassword && <span className="chip warn" style={{ marginLeft: 4 }}>비밀번호 미설정</span>}</td>
              {MODS.map((m) => <td key={m} data-label={MODULE_BRANDS[m].name}>{LEVEL_LABEL[u.access[m]]}</td>)}
              <td data-label="최근 로그인" className="small faint">{fmt(u.lastLoginAt)}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>{master && <>
                <button className="icon-btn" title="편집" aria-label={`${u.name} 편집`} onClick={() => setEdit(u)}><Pencil /></button>
                <button className="icon-btn" title="비밀번호 설정 링크" aria-label={`${u.name} 비밀번호 설정 링크`} onClick={() => issue(u)} disabled={u.status !== 'ACTIVE'}><KeyRound /></button>
                {u.id !== me.id && <button className="icon-btn" title="삭제" aria-label={`${u.name} 삭제`} onClick={() => remove(u)}><Trash2 /></button>}
              </>}</td>
            </tr>
          ))}
          {users && !others.length && <tr><td colSpan={8} className="faint" style={{ textAlign: 'center' }}>계정이 없습니다.</td></tr>}
          </tbody>
        </table></div>
        <div className="well small stack s8" style={{ alignItems: 'flex-start' }}>
          <b>권한 단계</b>
          <span className="muted">조회: 참여 현황(그룹사 HR은 자사만), SSI 1on1 익명 분석(경영진 이상) · 편집: 진단 만들기·명단 올리기·분석 · 관리: 삭제·지난 결과 가져오기까지. Group Survey 분석은 개인 응답이 보여 인재경영실만 열 수 있습니다.</span>
        </div>
      </section>

      <section className="card admin-section stack s16">
        <h2>임직원 비밀번호 초기화</h2>
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ flex: '1 1 220px', maxWidth: 320 }}>
            <label htmlFor="rst">사번</label>
            <span className="help">진단에 응답하는 임직원이 비밀번호를 잊었을 때 씁니다. 초기화 후 생년월일로 다시 로그인합니다.</span>
            <input id="rst" type="text" value={resetId} onChange={(e) => setResetId(e.target.value)} placeholder="예: 2027001" />
          </div>
          <button className="btn line" onClick={resetEmp} disabled={!resetId.trim()}><KeyRound className="icon sm" />비밀번호 초기화</button>
        </div>
      </section>

      {master && (
        <section className="card admin-section stack s8">
          <h2 style={{ color: 'var(--bad)' }}>위험 작업</h2>
          <p className="small muted">Group Survey와 SSI 1on1의 모든 진단 회차, 대상자 명단, 응답, 임직원 비밀번호를 지웁니다. HR 담당자 계정은 남습니다. 되돌릴 수 없으니 먼저 결과 엑셀을 내려받아 두세요.</p>
          <div><button className="btn sm danger" onClick={onResetAll}>전체 초기화</button></div>
        </section>
      )}

      {edit && <UserEditor user={edit} me={me} companies={opts} onClose={() => setEdit(null)} onSaved={(list, wasPending, saved) => {
        set(list); setEdit(null);
        ui.toast(wasPending ? `${saved.name} 님 가입을 승인했습니다.` : '계정을 저장했습니다.');
      }} />}
      {link && <LinkDialog info={link} onClose={() => setLink(null)} />}
    </>
  );
}

function UserEditor({ user, me, companies, onClose, onSaved }: { user: StaffUser; me: StaffUser; companies: string[]; onClose: () => void; onSaved: (l: StaffUser[], wasPending: boolean, u: StaffUser) => void }) {
  const [u, setU] = useState<StaffUser>(user);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const role = (u.role || 'AFFILIATE_MANAGER') as StaffRole;
  const approving = user.status === 'PENDING';
  const up = (p: Partial<StaffUser>) => setU((v) => ({ ...v, ...p }));
  const save = async () => {
    setBusy(true); setErr('');
    try { onSaved(await api.saveUser({ ...u, role, status: approving ? 'ACTIVE' : u.status }), approving, u); }
    catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ue-h" style={{ maxWidth: 560 }}>
        <div className="modal-h"><h2 id="ue-h">{approving ? '가입 승인' : '계정 편집'} · {user.email}</h2></div>
        <div className="modal-b stack s16">
          {err && <div className="banner bad" role="alert">{err}</div>}
          <div className="field"><label htmlFor="ue-name">성명</label><input id="ue-name" value={u.name} onChange={(e) => up({ name: e.target.value })} /></div>
          <div className="grid g2" style={{ gap: 12 }}>
            <div className="field"><label htmlFor="ue-role">역할</label>
              <select id="ue-role" value={role} onChange={(e) => up({ role: e.target.value as StaffRole, permissions: {}, isMaster: false })}>
                {(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select></div>
            {role === 'AFFILIATE_MANAGER'
              ? <div className="field"><label htmlFor="ue-co">소속 그룹사</label>
                  <select id="ue-co" value={u.company} onChange={(e) => up({ company: e.target.value })}><option value="">그룹사 선택</option>{companies.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              : !approving && <div className="field"><label htmlFor="ue-st">상태</label>
                  <select id="ue-st" value={u.status} onChange={(e) => up({ status: e.target.value as StaffUser['status'] })}><option value="ACTIVE">사용</option><option value="BLOCKED">중지</option></select></div>}
          </div>
          {role === 'AFFILIATE_MANAGER' && !approving && (
            <div className="field"><label htmlFor="ue-st2">상태</label>
              <select id="ue-st2" value={u.status} onChange={(e) => up({ status: e.target.value as StaffUser['status'] })}><option value="ACTIVE">사용</option><option value="BLOCKED">중지</option></select></div>
          )}
          <div className="stack s8">
            <b className="small">기능별 권한 <span className="faint">(역할 상한: {LEVEL_LABEL[ROLE_MAX[role]]})</span></b>
            {MODS.map((m) => (
              <div key={m} className="row between" style={{ gap: 12 }}>
                <span className="small">{MODULE_BRANDS[m].name} <span className="faint">· {MODULE_BRANDS[m].subtitle}</span></span>
                <select aria-label={`${MODULE_BRANDS[m].name} 권한`} style={{ width: 200 }} value={u.permissions[m] || ''} onChange={(e) => up({ permissions: { ...u.permissions, [m]: (e.target.value || undefined) as AccessLevel | undefined } })}>
                  <option value="">역할 기본값 ({LEVEL_LABEL[ROLE_PRESETS[role][m]]})</option>
                  {LEVELS.filter((l) => RANK[l] <= RANK[ROLE_MAX[role]]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                </select>
              </div>
            ))}
            <span className="tiny faint">적용 결과: {MODS.map((m) => `${MODULE_BRANDS[m].name} ${LEVEL_LABEL[levelFor(role, u.permissions, m)]}`).join(' · ')}</span>
          </div>
          {role === 'GROUP_HR' && (
            <label className="check small"><input type="checkbox" checked={u.isMaster} onChange={(e) => up({ isMaster: e.target.checked })} disabled={u.id === me.id && u.isMaster} />
              총괄관리자 (가입 승인·권한 변경·재설정 링크·전체 초기화){u.id === me.id && u.isMaster && <span className="faint"> — 본인 해제는 다른 총괄관리자가</span>}</label>
          )}
        </div>
        <div className="modal-f">
          <button className="btn line" onClick={onClose}>취소</button>
          <button className="btn" onClick={save} disabled={busy}>{busy ? '저장하는 중…' : approving ? '승인' : '저장'}</button>
        </div>
      </div>
    </div>
  );
}

function LinkDialog({ info, onClose }: { info: { link: string; name: string; email: string; expiresHours: number }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(info.link); setCopied(true); } catch { setCopied(false); } };
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ld-h">
        <div className="modal-h"><h2 id="ld-h">비밀번호 설정 링크</h2></div>
        <div className="modal-b stack s16">
          <p className="small">{info.name}({info.email}) 님에게 이 링크를 전해 주세요. 본인이 링크를 열어 새 비밀번호를 정합니다. {info.expiresHours}시간 안에 한 번만 쓸 수 있습니다.</p>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input readOnly value={info.link} onFocus={(e) => e.target.select()} className="mono small" aria-label="설정 링크" />
            <button className="btn sm" onClick={copy}>{copied ? <><Check className="icon sm" />복사됨</> : <><Copy className="icon sm" />복사</>}</button>
          </div>
          <p className="tiny faint">창을 닫으면 링크를 다시 볼 수 없습니다. 새로 발급하면 이전 링크는 바로 쓸 수 없게 됩니다.</p>
        </div>
        <div className="modal-f"><button className="btn" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}
