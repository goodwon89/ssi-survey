// 개인정보 수집·이용 안내와 동의 — 최초 비밀번호 설정 때, 그리고 도입 전에 가입한 임직원은 다음 로그인 때 한 번
import { useState } from 'react';
import { api, ApiError } from '../api';

export const RETENTION_YEARS = 3;

export function ConsentText() {
  return (
    <div className="consent-text">
      <table className="consent-tbl">
        <tbody>
          <tr><th scope="row">수집 항목</th><td>그룹사, 사번, 이름, 소속·직위·직책, 입사일, 생년월일(최초 본인 확인용), 진단 응답</td></tr>
          <tr><th scope="row">이용 목적</th><td>조직문화·리더십 진단과 1on1 운영 진단의 참여 확인, 통계 분석과 제도 개선</td></tr>
          <tr><th scope="row">보유 기간</th><td>진단 종료일로부터 {RETENTION_YEARS}년. 기간이 지나면 응답과 명단을 파기합니다.</td></tr>
          <tr><th scope="row">결과 공개</th><td>결과는 통계로만 보고하며, 5명 미만 집단은 따로 표시하지 않습니다. SSI 1on1 응답은 사번과 분리해 저장합니다.</td></tr>
        </tbody>
      </table>
      <p className="tiny faint">동의하지 않으셔도 불이익은 없습니다. 다만 진단에 참여할 수 없습니다. 문의: 그룹 인재경영실</p>
    </div>
  );
}

export function ConsentBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <fieldset className="consent">
      <legend className="small strong">개인정보 수집·이용 안내</legend>
      <ConsentText />
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>위 내용을 확인했고 동의합니다. (필수)</span>
      </label>
    </fieldset>
  );
}

/** 비밀번호는 있지만 동의 기록이 없는 임직원용 화면 */
export function ConsentGate({ name, onDone, onLogout }: { name: string; onDone: () => void; onLogout: () => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try { await api.consent(); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : '저장하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };
  return (
    <main className="container narrow stack s24" id="main">
      <div className="stack s8">
        <span className="label">진단 참여 전 확인</span>
        <h1 className="h2">{name} 님, 개인정보 안내를 확인해 주세요.</h1>
        <p className="muted small">한 번만 확인하면 다음부터는 바로 진단 목록이 열립니다.</p>
      </div>
      <section className="card stack s16">
        <ConsentBox checked={agree} onChange={setAgree} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row">
          <button className="btn" disabled={!agree || busy} onClick={go}>{busy ? '저장하는 중…' : '동의하고 계속'}</button>
          <button className="btn ghost" onClick={onLogout}>로그아웃</button>
        </div>
      </section>
    </main>
  );
}
