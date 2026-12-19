// 로그인 — HR 플랫폼과 같은 앱형 2단(왼쪽 먹색 면 · 오른쪽 양식)
// 임직원: 그룹사·사번·생년월일 → 비밀번호 / HR 담당자: 이메일(계정 ID)·비밀번호, 회원가입 신청 → 총괄관리자 승인
import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { api, ApiError, IS_PREVIEW, type AuthState } from '../api';
import { GROUP_COMPANIES, MODULE_BRANDS, type UserProfile } from '../types';
import { ConsentBox } from './Consent';
import { useTexts } from '../texts';

interface Props { onLoggedIn: (s: AuthState) => void }
type Tab = 'user' | 'staff';
const LOGO = `${import.meta.env.BASE_URL}brand/sangsangin-logo.png`;

export default function Login({ onLoggedIn }: Props) {
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('ssi-login-tab') === 'staff' ? 'staff' : 'user'));
  const [companies, setCompanies] = useState<string[]>(GROUP_COMPANIES);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.companies().then(setCompanies).catch(() => {}); }, []);
  const pick = (t: Tab) => { setTab(t); setError(''); setNotice(''); try { sessionStorage.setItem('ssi-login-tab', t); } catch { /* noop */ } };
  const fail = (e: unknown, fallback: string) => setError(e instanceof ApiError ? e.message : fallback);

  const ErrorBox = error ? <div className="banner bad" role="alert"><AlertCircle className="icon sm" /><span className="pre">{error}</span></div> : null;

  return (
    <div className="auth-wrap">
      <section className="auth-side" aria-label="시스템 소개">
        <img className="logo" src={LOGO} alt="상상인그룹" />
        <div className="stack" style={{ gap: 16 }}>
          <span className="label" style={{ color: '#2CC4C4' }}>SANGSANGIN GROUP · 인재경영실</span>
          <h1 className="display">SSI Survey</h1>
          <p className="lead">그룹 진단을 한 곳에서</p>
          <div className="auth-mods">
            {Object.values(MODULE_BRANDS).map((m) => (
              <div key={m.name}><b>{m.name}</b><span>{m.subtitle}</span></div>
            ))}
          </div>
        </div>
        <div className="stack auth-help" style={{ gap: 4 }}>
          <span>인재경영실 헬프데스크</span>
          <span>운영: 08:00 ~ 17:00 (평일)</span>
        </div>
      </section>

      <main className="auth-main" id="main">
        {IS_PREVIEW && (
          <div className="banner warn small">
            <span>미리보기 모드입니다. 데이터는 이 브라우저에만 저장됩니다.<br />
              임직원: 상상인 · 2027001 · 900115<br />HR 담당자: hr@ssi.test · owner@ssi.test · sangsangin@ssi.test (비밀번호 preview-2027)</span>
          </div>
        )}
        <div className="seg" role="tablist" aria-label="로그인 구분">
          <button role="tab" aria-selected={tab === 'user'} onClick={() => pick('user')}>진단 참여</button>
          <button role="tab" aria-selected={tab === 'staff'} onClick={() => pick('staff')}>HR 담당자</button>
        </div>
        {notice && <div className="banner info" role="status">{notice}</div>}
        {tab === 'user'
          ? <EmployeeLogin companies={companies} busy={busy} setBusy={setBusy} setError={setError} fail={fail} ErrorBox={ErrorBox} onLoggedIn={onLoggedIn} />
          : <StaffLogin companies={companies} busy={busy} setBusy={setBusy} setError={setError} setNotice={setNotice} fail={fail} ErrorBox={ErrorBox} onLoggedIn={onLoggedIn} />}
      </main>
    </div>
  );
}

interface Common {
  busy: boolean; setBusy: (b: boolean) => void; setError: (s: string) => void; fail: (e: unknown, f: string) => void;
  ErrorBox: ReactElement | null; onLoggedIn: (s: AuthState) => void; companies: string[];
}

function PwInput({ id, value, onChange, auto, placeholder, invalid }: { id: string; value: string; onChange: (v: string) => void; auto: string; placeholder?: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input id={id} type={show ? 'text' : 'password'} autoComplete={auto} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />
      <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? '비밀번호 숨기기' : '비밀번호 보기'} title={show ? '비밀번호 숨기기' : '비밀번호 보기'}>
        {show ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}

function EmployeeLogin({ companies, busy, setBusy, setError, fail, ErrorBox, onLoggedIn }: Common) {
  const tx = useTexts();
  const [company, setCompany] = useState('');
  const [empId, setEmpId] = useState('');
  const [secret, setSecret] = useState('');
  const [setup, setSetup] = useState<{ token: string; profile: UserProfile } | null>(null);
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [agree, setAgree] = useState(false);

  const done = (r: Awaited<ReturnType<typeof api.login>>) => {
    if (r.status !== 'ok') return;
    onLoggedIn({ token: r.token, role: 'user', empId: r.profile.empId, name: r.profile.name, company: r.profile.company, consented: r.consented !== false });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!company) return setError('그룹사를 선택해 주세요.');
    setBusy(true);
    try {
      const r = await api.login(company, empId.trim(), secret.trim());
      if (r.status === 'needPassword') { setSetup({ token: r.setupToken, profile: r.profile }); setSecret(''); } else done(r);
    } catch (err) { fail(err, '사용자 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };
  const submitPw = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (pw1 !== pw2) return setError('두 번 입력한 비밀번호가 서로 다릅니다. 다시 확인해 주세요.');
    setBusy(true);
    if (!agree) return setError('개인정보 수집·이용 안내를 확인하고 동의해 주세요.');
    try { done(await api.setPassword(setup!.token, pw1, agree)); }
    catch (err) { fail(err, '비밀번호를 저장하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };

  if (setup) return (
    <form className="stack s24" onSubmit={submitPw} noValidate>
      <div className="stack s8">
        <span className="label">최초 로그인</span>
        <h2 className="auth-h">{setup.profile.name} 님, 비밀번호를 정해 주세요.</h2>
        <p className="muted small">다음 로그인부터는 생년월일 대신 이 비밀번호를 사용합니다.</p>
      </div>
      {ErrorBox}
      <div className="field">
        <label htmlFor="pw1">새 비밀번호</label>
        <span className="help">8자 이상, 영문과 숫자를 함께 넣어 주세요. 생년월일은 넣을 수 없습니다.</span>
        <PwInput id="pw1" value={pw1} onChange={setPw1} auto="new-password" />
      </div>
      <div className="field">
        <label htmlFor="pw2">새 비밀번호 확인</label>
        <PwInput id="pw2" value={pw2} onChange={setPw2} auto="new-password" invalid={!!pw2 && pw1 !== pw2} />
        {!!pw2 && pw1 !== pw2 && <span className="err">두 번 입력한 비밀번호가 서로 다릅니다.</span>}
      </div>
      <ConsentBox checked={agree} onChange={setAgree} />
      <button className="btn block" type="submit" disabled={busy || pw1.length < 8 || pw1 !== pw2 || !agree}>{busy ? '저장하는 중…' : '비밀번호 저장 후 시작'}</button>
      <button type="button" className="btn ghost block" onClick={() => { setSetup(null); setPw1(''); setPw2(''); setError(''); }}>처음으로</button>
    </form>
  );

  return (
    <form className="stack s24" onSubmit={submit} noValidate>
      <div className="stack s8">
        <span className="label">진단 참여</span>
        <h2 className="auth-h">본인 인증</h2>
        <p className="muted small">{tx('login.help')}</p>
      </div>
      {ErrorBox}
      <div className="field">
        <label htmlFor="company">그룹사</label>
        <select id="company" value={company} onChange={(e) => setCompany(e.target.value)} translate="no">
          <option value="">그룹사를 선택하세요</option>
          {companies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="emp">사번</label>
        <input id="emp" type="text" autoComplete="username" placeholder="사번을 입력하세요" value={empId} onChange={(e) => setEmpId(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="secret">비밀번호</label>
        <PwInput id="secret" value={secret} onChange={setSecret} auto="current-password" placeholder="비밀번호 또는 생년월일 6자리" />
      </div>
      <button className="btn block" type="submit" disabled={busy || !empId || !secret}>{busy ? '확인하는 중…' : '로그인'}</button>
      <p className="tiny faint">비밀번호를 잊으셨다면 소속 그룹사 HR 담당자나 인재경영실에 초기화를 요청해 주세요. 초기화 후에는 다시 생년월일로 로그인합니다.</p>
    </form>
  );
}

function StaffLogin({ companies, busy, setBusy, setError, setNotice, fail, ErrorBox, onLoggedIn }: Common & { setNotice: (s: string) => void }) {
  const [step, setStep] = useState<'login' | 'register'>('login');
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [name, setName] = useState('');
  const [reqCo, setReqCo] = useState('');

  const login = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!id.trim()) return setError('이메일 또는 계정 ID를 입력해 주세요.');
    if (!pw) return setError('비밀번호를 입력해 주세요.');
    setBusy(true);
    try { const r = await api.staffLogin(id.trim(), pw); onLoggedIn({ token: r.token, role: 'staff', user: r.user }); }
    catch (err) { fail(err, '서버 연결 실패 또는 네트워크 오류입니다.'); }
    finally { setBusy(false); }
  };
  const register = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (pw !== pw2) return setError('비밀번호가 일치하지 않습니다.');
    setBusy(true);
    try {
      await api.register({ name: name.trim(), email: id.trim(), password: pw, requestedCompany: reqCo });
      setNotice('가입 신청이 완료되었습니다. 인재경영실 승인 후 로그인할 수 있습니다.');
      setStep('login'); setPw(''); setPw2('');
    } catch (err) { fail(err, '가입 신청에 실패했습니다.'); }
    finally { setBusy(false); }
  };

  if (step === 'register') return (
    <form className="stack s16" onSubmit={register} noValidate>
      <div className="stack s8">
        <span className="label">HR 담당자</span>
        <h2 className="auth-h">회원가입</h2>
        <p className="muted small">신청 소속을 선택해 주세요. 총괄관리자 승인 후 이용할 수 있습니다.</p>
      </div>
      {ErrorBox}
      <div className="field">
        <label htmlFor="r-co">역할 · 소속</label>
        <select id="r-co" value={reqCo} onChange={(e) => setReqCo(e.target.value)}>
          <option value="">소속 선택</option>
          <option value="all">인재경영실 (전체 그룹사 조회)</option>
          <option value="owner">그룹 경영진</option>
          {companies.map((c) => <option key={c} value={c}>{c} HR</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="r-name">성명</label><input id="r-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="r-email">회사 이메일</label><input id="r-email" type="email" autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} /></div>
      <div className="field"><label htmlFor="r-pw">비밀번호 (12자 이상, 영문·숫자)</label><PwInput id="r-pw" value={pw} onChange={setPw} auto="new-password" /></div>
      <div className="field"><label htmlFor="r-pw2">비밀번호 확인</label><PwInput id="r-pw2" value={pw2} onChange={setPw2} auto="new-password" invalid={!!pw2 && pw !== pw2} /></div>
      <button className="btn block" disabled={busy || !reqCo || !name.trim() || !id.trim() || pw.length < 12 || pw !== pw2}>{busy ? '신청하는 중…' : '가입 신청'}</button>
      <button type="button" className="btn line block" onClick={() => { setStep('login'); setError(''); setPw(''); setPw2(''); }}>로그인으로 돌아가기</button>
    </form>
  );

  return (
    <form className="stack s24" onSubmit={login} noValidate>
      <div className="stack s8">
        <span className="label">HR 담당자</span>
        <h2 className="auth-h">SSI Survey</h2>
        <p className="muted small">승인된 계정으로 로그인해 주세요. 인재경영실 · 그룹사 HR · 그룹 경영진</p>
      </div>
      {ErrorBox}
      <div className="field">
        <label htmlFor="s-id">이메일 또는 계정 ID</label>
        <input id="s-id" autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="s-pw">비밀번호</label>
        <PwInput id="s-pw" value={pw} onChange={setPw} auto="current-password" placeholder="비밀번호" />
      </div>
      <button type="submit" className="btn block" disabled={busy}>{busy ? '확인하는 중…' : '로그인'}</button>
      <p className="tiny faint">비밀번호를 잊으셨다면 인재경영실에 비밀번호 재설정 링크를 요청해 주세요.</p>
      <button type="button" className="btn line block" onClick={() => { setStep('register'); setError(''); setNotice(''); setPw(''); }}>회원가입 신청</button>
    </form>
  );
}
