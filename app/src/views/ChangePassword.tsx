// HR 담당자 본인 비밀번호 변경
import { useRef, useState, type FormEvent } from 'react';
import { useModal } from '../ui';
import { api, ApiError } from '../api';

export default function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, true, onClose);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (pw !== pw2) return setError('새 비밀번호와 비밀번호 확인이 일치하지 않습니다.');
    setBusy(true);
    try { await api.changePassword(cur, pw); onDone(); }
    catch (err) { setError(err instanceof ApiError ? err.message : '비밀번호를 바꾸지 못했습니다.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby="cp-h" onSubmit={submit} noValidate>
        <div className="modal-h"><h2 id="cp-h">비밀번호 변경</h2></div>
        <div className="modal-b stack s16">
          {error && <div className="banner bad" role="alert">{error}</div>}
          <div className="field"><label htmlFor="cp-cur">현재 비밀번호</label><input id="cp-cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
          <div className="field"><label htmlFor="cp-new">새 비밀번호</label><span className="help">12자 이상, 영문과 숫자를 함께 넣어 주세요.</span><input id="cp-new" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="field"><label htmlFor="cp-new2">새 비밀번호 확인</label><input id="cp-new2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        </div>
        <div className="modal-f">
          <button type="button" className="btn line" onClick={onClose}>취소</button>
          <button className="btn" disabled={busy || !cur || pw.length < 12 || pw !== pw2}>{busy ? '저장하는 중…' : '변경'}</button>
        </div>
      </form>
    </div>
  );
}
