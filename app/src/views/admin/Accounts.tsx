// 계정·권한 관리 — 그룹사 담당자(hr_) 계정, 임직원 비밀번호 초기화, 위험 작업
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { GROUP_COMPANIES, type CompanyAdmin } from '../../types';
import { Icon, useUI } from '../../ui';

interface Props { companies: string[]; onResetAll: () => void }

export default function Accounts({ companies, onResetAll }: Props) {
  const ui = useUI();
  const [list, setList] = useState<CompanyAdmin[] | null>(null);
  const [id, setId] = useState('hr_');
  const [co, setCo] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetId, setResetId] = useState('');
  const opts = [...new Set([...GROUP_COMPANIES, ...companies])];

  useEffect(() => { api.listCompanyAdmins().then(setList).catch(() => setList([])); }, []);

  const save = async () => {
    setBusy(true);
    try {
      setList(await api.saveCompanyAdmin({ adminId: id.trim().toLowerCase(), company: co, password: pw }));
      ui.toast(`${id.trim().toLowerCase()} 계정을 저장했습니다. 비밀번호는 담당자에게 따로 전해 주세요.`);
      setId('hr_'); setCo(''); setPw('');
    } catch (e) { ui.alert('저장 실패', e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const remove = async (a: CompanyAdmin) => {
    const ok = await ui.confirm({ title: '담당자 계정 삭제', message: `${a.adminId} (${a.company}) 계정을 지웁니다. 바로 로그인할 수 없게 됩니다.`, confirmText: '삭제', cancelText: '취소', danger: true });
    if (!ok) return;
    try { setList(await api.deleteCompanyAdmin(a.adminId)); ui.toast('계정을 지웠습니다.'); }
    catch (e) { ui.alert('삭제 실패', (e as Error).message); }
  };

  const resetPw = async () => {
    const eid = resetId.trim().toUpperCase();
    if (!eid) return;
    const ok = await ui.confirm({ title: '비밀번호 초기화', message: `사번 ${eid}의 비밀번호를 지웁니다.\n해당 임직원은 다음 로그인 때 생년월일 6자리로 들어와 비밀번호를 다시 정합니다.`, confirmText: '초기화', cancelText: '취소' });
    if (!ok) return;
    try { await api.resetPassword(eid); ui.toast(`${eid} 비밀번호를 초기화했습니다.`); setResetId(''); }
    catch (e) { ui.alert('초기화 실패', (e as Error).message); }
  };

  const validId = /^hr_[a-z0-9_]{2,30}$/.test(id.trim().toLowerCase());
  const validPw = pw.length >= 10 && /[A-Za-z]/.test(pw) && /[0-9]/.test(pw);

  return (
    <>
      <section className="card admin-section stack s16">
        <div className="stack s8">
          <h2>그룹사 담당자 계정</h2>
          <p className="small muted">각 그룹사 HR 담당자가 자기 회사의 진단 참여 현황과 미참여자 명단만 볼 수 있는 계정입니다. 응답 내용과 분석 결과는 볼 수 없습니다. 1on1 진단은 각 그룹사가 응답률을 관리합니다(방안 p.8).</p>
        </div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>담당자 ID</th><th>그룹사</th><th>만든 날</th><th /></tr></thead>
          <tbody>
            {(list || []).map((a) => (
              <tr key={a.adminId}><td className="mono">{a.adminId}</td><td>{a.company}</td><td className="small faint">{String(a.createdAt || '').slice(0, 10)}</td>
                <td className="r"><button className="btn xs line" onClick={() => { setId(a.adminId); setCo(a.company); setPw(''); }}>비밀번호 바꾸기</button> <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => remove(a)}>삭제</button></td></tr>
            ))}
            {list && !list.length && <tr><td colSpan={4} className="faint" style={{ textAlign: 'center' }}>아직 담당자 계정이 없습니다.</td></tr>}
            {!list && <tr><td colSpan={4} className="faint" style={{ textAlign: 'center' }}>불러오는 중…</td></tr>}
          </tbody>
        </table></div>
        <div className="well stack s16">
          <b className="small">계정 만들기 · 비밀번호 바꾸기</b>
          <div className="grid g3" style={{ gap: 12 }}>
            <div className="field"><label htmlFor="ca-id">담당자 ID</label><span className="help">hr_로 시작 (예: hr_mitech)</span>
              <input id="ca-id" className="mono" value={id} onChange={(e) => setId(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())} aria-invalid={(id.length > 3 && !validId) || undefined} /></div>
            <div className="field"><label htmlFor="ca-co">그룹사</label><span className="help">이 회사 현황만 보입니다</span>
              <select id="ca-co" value={co} onChange={(e) => setCo(e.target.value)}><option value="">그룹사 선택</option>{opts.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
            <div className="field"><label htmlFor="ca-pw">초기 비밀번호</label><span className="help">영문·숫자 섞어 10자 이상</span>
              <input id="ca-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          </div>
          <div><button className="btn" onClick={save} disabled={busy || !validId || !co || !validPw}><Icon name="key" className="icon sm" />{list?.some((a) => a.adminId === id.trim().toLowerCase()) ? '비밀번호 바꾸기' : '계정 만들기'}</button></div>
        </div>
      </section>

      <section className="card admin-section stack s16">
        <h2>임직원 비밀번호 초기화</h2>
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ flex: '1 1 220px', maxWidth: 320 }}>
            <label htmlFor="rst">사번</label>
            <span className="help">비밀번호를 잊은 임직원은 초기화 후 생년월일로 다시 로그인합니다.</span>
            <input id="rst" type="text" value={resetId} onChange={(e) => setResetId(e.target.value)} placeholder="예: 2027001" />
          </div>
          <button className="btn line" onClick={resetPw} disabled={!resetId.trim()}><Icon name="key" className="icon sm" />비밀번호 초기화</button>
        </div>
      </section>

      <section className="card admin-section stack s8">
        <h2 style={{ color: 'var(--bad)' }}>위험 작업</h2>
        <p className="small muted">Group Survey와 SSI 1on1의 모든 진단 회차, 대상자 명단, 응답, 임직원 비밀번호를 지웁니다. 되돌릴 수 없으니 먼저 결과 엑셀을 내려받아 두세요.</p>
        <div><button className="btn sm danger" onClick={onResetAll}>전체 초기화</button></div>
      </section>
    </>
  );
}
