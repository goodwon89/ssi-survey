// 초대·비밀번호 재설정 링크(#/invite/<토큰>) — 본인이 비밀번호를 정하면 바로 로그인
import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound } from 'lucide-react';
import { api, ApiError, type AuthState } from '../api';

const LOGO = `${import.meta.env.BASE_URL}brand/sangsangin-logo.png`;

export default function InviteAccept({ token, onDone, onCancel }: { token: string; onDone: (s: AuthState) => void; onCancel: () => void }) {
  const [info, setInfo] = useState<{ kind: string; name: string; email: string; company: string; roleLabel: string } | null>(null);
  const [error, setError] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.checkInvite(token).then(setInfo).catch((e) => setError(e instanceof ApiError ? e.message : '링크를 확인하지 못했습니다.')); }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (pw !== pw2) return setError('새 비밀번호와 비밀번호 확인이 일치하지 않습니다.');
    setBusy(true);
    try { const r = await api.acceptInvite(token, pw); onDone({ token: r.token, role: 'staff', user: r.user }); }
    catch (err) { setError(err instanceof ApiError ? err.message : '비밀번호를 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="auth-wrap">
      <section className="auth-side" aria-label="시스템 소개">
        <img className="logo" src={LOGO} alt="상상인그룹" />
        <div className="stack" style={{ gap: 16 }}>
          <span className="label" style={{ color: '#2CC4C4' }}>SANGSANGIN GROUP · 인재경영실</span>
          <h1 className="display">SSI Survey</h1>
          <p className="lead">비밀번호 설정</p>
        </div>
        <div className="stack auth-help" style={{ gap: 4 }}><span>인재경영실 헬프데스크</span><span>운영: 08:00 ~ 17:00 (평일)</span></div>
      </section>
      <main className="auth-main" id="main">
        <form className="stack s24" onSubmit={submit} noValidate>
          <div className="stack s8">
            <span className="label">{info?.kind === 'invite' ? '계정 초대' : '비밀번호 재설정'}</span>
            <h2 className="auth-h">새 비밀번호를 정해 주세요</h2>
            <p className="muted small">이 링크는 한 번만 쓸 수 있습니다. 비밀번호는 본인만 알고, 인재경영실도 볼 수 없습니다.</p>
          </div>
          {info && (
            <div className="banner info"><KeyRound className="icon sm" /><span>{info.name} · {info.email}{info.roleLabel ? ` · ${info.roleLabel}` : ''}{info.company ? ` (${info.company})` : ''}</span></div>
          )}
          {error && <div className="banner bad" role="alert"><AlertCircle className="icon sm" /><span>{error}</span></div>}
          {info && (
            <>
              <div className="field">
                <label htmlFor="i-pw">새 비밀번호</label>
                <span className="help">12자 이상, 영문과 숫자를 함께 넣어 주세요.</span>
                <input id="i-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="i-pw2">새 비밀번호 확인</label>
                <input id="i-pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={(!!pw2 && pw !== pw2) || undefined} />
              </div>
              <button className="btn block" disabled={busy || pw.length < 12 || pw !== pw2}>{busy ? '저장하는 중…' : '비밀번호 저장 후 시작'}</button>
            </>
          )}
          <button type="button" className="btn ghost block" onClick={onCancel}>로그인 화면으로</button>
        </form>
      </main>
    </div>
  );
}
