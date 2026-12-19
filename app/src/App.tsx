import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Crown, KeyRound, LayoutGrid, LogOut, Moon, RefreshCw, ShieldCheck, Sun } from 'lucide-react';
import { api, auth, IS_PREVIEW, type AuthState } from './api';
import { atLeast, moduleKey, moduleOf, type Assignment, type Module, type StaffUser, type SurveySession } from './types';
import { isOneOnOne, OO_PRESET } from './oneonone';
import { useTexts } from './texts';
import { Icon, LoadBar, useUI, todayKST } from './ui';
import { clearDraftsFor, sweepDrafts } from './drafts';
import Login from './views/Login';
import InviteAccept from './views/InviteAccept';
import ChangePassword from './views/ChangePassword';
import Dashboard, { type StartTarget } from './views/Dashboard';
import Survey from './views/Survey';
import { ConsentGate } from './views/Consent';
import type { DashboardItem } from './types';
const AdminHome = lazy(() => import('./views/admin/AdminHome'));
const SessionEdit = lazy(() => import('./views/admin/SessionEdit'));
import { suggestKey } from './views/admin/suggestKey';
const SessionResults = lazy(() => import('./views/admin/SessionResults'));
const Analysis = lazy(() => import('./views/admin/Analysis'));
const Hub = lazy(() => import('./views/admin/Hub'));
const Accounts = lazy(() => import('./views/admin/Accounts'));
const OneOnOneAdmin = lazy(() => import('./views/admin/OneOnOneAdmin'));
const CompanyHome = lazy(() => import('./views/admin/CompanyHome'));
const SharedResults = lazy(() => import('./views/admin/SharedResults'));

type View =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'survey'; sessionId: string; target: StartTarget | null }
  | { name: 'success'; sessionId: string }
  | { name: 'hub' }
  | { name: 'group' | 'oo' | 'analysis' | 'ooAnalysis' | 'groupProgress' | 'ooProgress' | 'groupShared' | 'ooShared' }
  | { name: 'edit'; session: SurveySession }
  | { name: 'results'; session: SurveySession }
  | { name: 'accounts' };

const THEME_KEY = 'v2v-theme';
const LOGO = `${import.meta.env.BASE_URL}brand/sangsangin-logo.png`;

const PRIVACY = [
  '1. 수집 항목: 사번, 이름, 소속(그룹사·본부·팀), 직위·직책, 입사일, 직군, 나이, 성별, 고용형태, 생년월일(최초 본인 확인용), 비밀번호(복원 불가능한 암호화 값으로만 저장), 진단 응답. HR 담당자 계정은 성명·이메일·소속',
  '2. 이용 목적: 조직문화·리더십 진단(Group Survey)과 1on1 진단(SSI 1on1) 운영, 참여 현황 관리, 결과의 통계 분석',
  '3. 공개 범위: Group Survey 개별 응답은 인재경영실 담당자만 열람하며, 결과는 집단 단위 통계로만 보고합니다. SSI 1on1 응답은 사번·이름과 분리해 저장하고 5명 이상 단위로만 집계합니다. 그룹사 HR은 자사 참여 여부만 봅니다.',
  '4. 보유 기간: 진단 종료일로부터 3년(연도별 추이 분석 목적). 기간이 지나면 지체 없이 파기하며, 생년월일과 비밀번호는 퇴사 또는 진단 대상 제외 시 함께 삭제합니다.',
].join('\n\n');

function useTheme() {
  const [dark, setDark] = useState(() => {
    const t = document.documentElement.getAttribute('data-theme');
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* noop */ }
    setDark(!dark);
  };
  return { dark, toggle };
}

const SCREEN_TITLES: Record<View['name'], string> = {
  login: '로그인', dashboard: '내 진단', survey: '진단 참여', success: '제출 완료', hub: '홈', group: 'Group Survey', oo: 'SSI 1on1',
  edit: '진단 상세 설정', results: '참여 현황', analysis: 'Group Survey 분석', ooAnalysis: 'SSI 1on1 분석', accounts: '계정·권한 관리',
  groupProgress: 'Group Survey 참여 현황', ooProgress: 'SSI 1on1 참여 현황', groupShared: 'Group Survey 결과', ooShared: 'SSI 1on1 결과',
};
const IDLE_MIN = { staff: 30, user: 60 };
const homeOf = (s: AuthState | null): View => (!s ? { name: 'login' } : s.role === 'staff' ? { name: 'hub' } : { name: 'dashboard' });
const inviteFromHash = () => window.location.hash.match(/^#\/invite\/([A-Za-z0-9_-]{40,64})/)?.[1] || '';

export default function App() {
  const ui = useUI();
  const theme = useTheme();
  const [who, setWho] = useState<AuthState | null>(auth.get());
  const [view, setView] = useState<View>(() => homeOf(auth.get()));
  const [sessions, setSessions] = useState<SurveySession[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [users, setUsers] = useState<StaffUser[] | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [invite, setInvite] = useState(inviteFromHash);
  const [pwOpen, setPwOpen] = useState(false);

  const me = who?.role === 'staff' ? who.user : null;
  useEffect(() => { document.title = `${SCREEN_TITLES[view.name]} · SSI Survey`; window.scrollTo(0, 0); }, [view]);
  useEffect(() => { sweepDrafts(); }, []);
  // 이미 열린 탭에 링크를 붙여 넣어도(주소의 # 부분만 바뀜) 비밀번호 설정 화면으로
  useEffect(() => { const on = () => { const t = inviteFromHash(); if (t) setInvite(t); }; window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);

  // 환영 알림은 띄우지 않음(머리글에 이름이 보이고, 알림이 버튼을 가림)
  const signIn = (s: AuthState) => { auth.set(s); setWho(s); setView(homeOf(s)); };
  const [errors24h, setErrors24h] = useState(0);

  const logout = useCallback(async () => {
    const cur = auth.get();
    if (cur?.role === 'user') clearDraftsFor(cur.empId); // 직접 로그아웃하면 임시저장도 지움(공용 PC 대비)
    await api.logout();
    auth.clear();
    setWho(null); setUsers(null);
    setSessions([]); setAssignments([]);
    setView({ name: 'login' });
  }, []);

  const authLost = useCallback(async () => {
    auth.clear();
    setWho(null);
    await ui.alert('다시 로그인해 주세요', '로그인이 만료되었거나 계정 상태가 바뀌었습니다. 다시 로그인해 주세요.');
    setView({ name: 'login' });
  }, [ui]);

  // 일정 시간 아무 조작이 없으면 자동 로그아웃(공용 PC 대비). 응답은 임시저장되어 있음
  useEffect(() => {
    if (!who) return;
    const limit = IDLE_MIN[who.role === 'staff' ? 'staff' : 'user'] * 60000;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'scroll'] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(async () => {
      if (Date.now() - last < limit) return;
      window.clearInterval(t);
      await api.logout(); auth.clear(); setWho(null); setUsers(null); setSessions([]); setAssignments([]);
      setView({ name: 'login' });
      ui.alert('자동 로그아웃', `${limit / 60000}분 동안 사용하지 않아 로그아웃했습니다. 작성하던 응답은 임시저장되어 있습니다.`);
    }, 30000);
    return () => { window.clearInterval(t); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, [who?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadStaff = useCallback(async (notify = false) => {
    setSyncing(true);
    try {
      const d = await api.adminLoad();
      setSessions(d.sessions); setAssignments(d.assignments); setErrors24h(d.errors24h || 0);
      const cur = auth.get();
      if (cur?.role === 'staff') { const next = { ...cur, user: d.me }; auth.set(next); setWho(next); }
      if (d.me.role === 'GROUP_HR') api.listUsers().then(setUsers).catch(() => setUsers(null));
      if (notify) ui.toast('최신 내용으로 새로 고쳤습니다.');
    } catch (e) {
      if ((e as { code?: string }).code === 'AUTH') authLost();
      else ui.alert('불러오지 못했습니다', `잠시 후 [새로고침]을 눌러 주세요.\n(${(e as Error).message})`);
    } finally { setSyncing(false); }
  }, [ui, authLost]);

  useEffect(() => { if (who?.role === 'staff') loadStaff(); }, [who?.role, who?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetAll = async () => {
    const ok = await ui.confirm({
      title: '전체 데이터 초기화 실행',
      message: 'Group Survey와 SSI 1on1의 모든 진단 회차, 대상자 명단, 응답, 임직원 비밀번호를 지웁니다. HR 담당자 계정은 남습니다.\n되돌릴 수 없습니다. 먼저 결과 엑셀을 내려받아 두세요.',
      confirmText: '전체 초기화', cancelText: '취소', danger: true, typeToConfirm: '전체 초기화',
    });
    if (!ok) return;
    try { await api.resetAll('전체 초기화'); await loadStaff(); ui.alert('초기화 완료', '전체 데이터를 지웠습니다.'); }
    catch (e) { ui.alert('초기화하지 못했습니다', (e as Error).message); }
  };

  const newSession = (m: Module): SurveySession => {
    const t = todayKST();
    if (m === '1on1') {
      // 응답 기간 2주(방안 p.4)
      const y = t.slice(0, 4);
      const end = new Date(Date.parse(t + 'T00:00:00Z') + 13 * 86400000).toISOString().slice(0, 10);
      const id = sessions.some((s) => s.id === `O${y}`) ? `O${y}` + Math.random().toString(36).substring(2, 4).toUpperCase() : `O${y}`;
      return { id, title: `${y} SSI 1on1 진단`, startDate: t, endDate: end, createdAt: '', ...OO_PRESET, questions: [...OO_PRESET.questions], sectionHeaders: [...(OO_PRESET.sectionHeaders || [])] };
    }
    const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const base = { type: '조직문화', surveyType: '일반' as const, startDate: t };
    return { id: suggestKey(base, sessions.map((x) => x.id)), title: '', description: '', guidanceText: '', ...base, endDate: end, createdAt: '', questions: [], sectionHeaders: [] };
  };

  // 초대·재설정 링크는 로그인 여부와 관계없이 먼저 처리하고, 토큰은 주소에서 곧바로 지움
  if (invite) {
    const leave = () => { window.history.replaceState(null, '', window.location.pathname + window.location.search); setInvite(''); };
    return <InviteAccept token={invite} onCancel={() => { leave(); if (!who) setView({ name: 'login' }); }} onDone={(s) => { leave(); signIn(s); }} />;
  }
  if (view.name === 'login' || !who) return <><a className="skip" href="#main">본문 바로가기</a><Login onLoggedIn={signIn} /></>;
  if (who.role === 'user' && who.consented === false) {
    return <ConsentGate name={who.name} onLogout={logout} onDone={() => { const n = { ...who, consented: true }; auth.set(n); setWho(n); }} />;
  }

  // ---------- 권한 ----------
  const hr = me?.role === 'GROUP_HR';
  const lv = (m: Module) => (me ? me.access[moduleKey(m)] : 'none');
  const canManage = (m: Module) => hr && atLeast(lv(m), 'edit');
  const canAnalyze = (m: Module) => hr && atLeast(lv(m), 'view');
  const openModule = (m: Module, page: 'manage' | 'analysis' | 'progress') => {
    if (page === 'analysis' && canAnalyze(m)) return setView({ name: m === 'group' ? 'analysis' : 'ooAnalysis' });
    if (page === 'manage' && canManage(m)) return setView({ name: m === 'group' ? 'group' : 'oo' });
    if (page === 'analysis' && !hr) return setView({ name: m === 'group' ? 'groupShared' : 'ooShared' });
    setView({ name: m === 'group' ? 'groupProgress' : 'ooProgress' });
  };
  const backTo = (s: SurveySession) => openModule(moduleOf(s), 'manage');
  const viewModule: Module | null = ['group', 'analysis', 'groupProgress', 'groupShared'].includes(view.name) ? 'group'
    : ['oo', 'ooAnalysis', 'ooProgress', 'ooShared'].includes(view.name) ? '1on1'
    : (view.name === 'edit' || view.name === 'results') ? moduleOf(view.session) : null;
  const go = (fn: () => void) => (e: React.MouseEvent) => { e.preventDefault(); fn(); };

  // 기능 안의 메뉴(머리글): 관리 · 분석 · 참여 현황 — 선택한 기능의 화면만
  const moduleNav = (m: Module) => {
    const items: { name: View['name']; label: string }[] = [];
    if (canManage(m)) items.push({ name: m === 'group' ? 'group' : 'oo', label: m === 'group' ? '진단 관리' : '회차·명단 관리' });
    else items.push({ name: m === 'group' ? 'groupProgress' : 'ooProgress', label: '참여 현황' });
    if (canAnalyze(m)) items.push({ name: m === 'group' ? 'analysis' : 'ooAnalysis', label: '분석' });
    else if (atLeast(lv(m), 'view')) items.push({ name: m === 'group' ? 'groupShared' : 'ooShared', label: '결과 보고서' });
    return items;
  };
  const navCurrent = (n: View['name']) => view.name === n || ((view.name === 'edit' || view.name === 'results') && (n === 'group' || n === 'oo'));
  const Head = ({ label, title }: { label: string; title: string }) => (
    <div className="page-head"><span className="label">{label}</span><h1>{title}</h1></div>
  );
  const MODULE_TITLE: Record<Module, string> = { group: 'Group Survey', '1on1': 'SSI 1on1' };

  return (
    <>
      <a className="skip" href="#main">본문 바로가기</a>
      {IS_PREVIEW && <div className="preview-strip">미리보기 모드 · 데이터는 이 브라우저에만 저장됩니다</div>}
      <LoadBar on={syncing} />
      <header className="hdr">
        <div className="wrap wide hdr-in">
          <a className="brand" href="./" aria-label="SSI Survey 처음 화면" onClick={go(() => { if (view.name !== 'survey') setView(homeOf(who)); })}>
            <img src={LOGO} alt="상상인그룹" />
            <span className="sep" aria-hidden="true" />
            <b>{me && viewModule ? MODULE_TITLE[viewModule] : 'SSI Survey'}<i>.</i></b>
            {me && viewModule && <span className="brand-sub hide-sm">SSI Survey</span>}
          </a>
          <nav className={`nav ${me ? "" : "nav-user"}`} aria-label="주 메뉴">
            {me ? (
              viewModule ? moduleNav(viewModule).map((it) => (
                <a key={it.name} href="#" aria-current={navCurrent(it.name) ? 'page' : undefined} onClick={go(() => setView({ name: it.name } as View))}>{it.label}</a>
              )) : null
            ) : (
              <a href="#" aria-current={view.name === 'dashboard' ? 'page' : undefined} onClick={go(() => { if (view.name !== 'survey') setView({ name: 'dashboard' }); })}>내 진단</a>
            )}
          </nav>
          <div className="hdr-tools">
            {me && view.name !== 'hub' && (
              <button type="button" className="btn sm line platform-home" onClick={() => setView({ name: 'hub' })} aria-label="SSI Survey 홈(기능 선택)" title="SSI Survey 홈(기능 선택)"><LayoutGrid className="icon sm" /><span>SSI Survey 홈</span></button>
            )}
            {me && <button className="icon-btn hide-sm" onClick={() => loadStaff(true)} disabled={syncing} aria-label="새로고침" title="새로고침"><RefreshCw /></button>}
            <button className="icon-btn" onClick={theme.toggle} aria-label={theme.dark ? '라이트 모드' : '다크 모드'} title={theme.dark ? '라이트 모드' : '다크 모드'}>{theme.dark ? <Sun /> : <Moon />}</button>
            <div className="acct">
              <div className="acct-text">
                <div className="acct-name">
                  {me?.role === 'GROUP_HR' && <ShieldCheck size={13} color="var(--accent-strong)" aria-hidden="true" />}
                  {me?.role === 'GROUP_OWNER' && <Crown size={13} color="var(--warn)" aria-hidden="true" />}
                  {me ? me.name : who.role === 'user' ? who.name : ''}
                </div>
                <div className="acct-sub">{me ? (me.role === 'AFFILIATE_MANAGER' ? `${me.company} HR` : me.roleLabel) : who.role === 'user' ? who.company : ''}</div>
              </div>
              {me && <button className="icon-btn" onClick={() => setPwOpen(true)} aria-label="비밀번호 변경" title="비밀번호 변경"><KeyRound /></button>}
              <button className="icon-btn" onClick={logout} aria-label="로그아웃" title="로그아웃"><LogOut /></button>
            </div>
          </div>
        </div>
      </header>

      <main id="main" className={`wrap ${me ? 'wide' : ''}`} tabIndex={-1}>
        <Suspense fallback={<div className="empty">불러오는 중…</div>}>
        {view.name === 'dashboard' && who.role === 'user' && (
          <Dashboard name={who.name} empId={who.empId} onAuthLost={authLost} onStart={(sessionId, target) => setView({ name: 'survey', sessionId, target })} />
        )}
        {view.name === 'survey' && who.role === 'user' && (
          <Survey sessionId={view.sessionId} target={view.target} me={{ empId: who.empId, name: who.name }}
            onBack={() => setView({ name: 'dashboard' })} onDone={(sid) => setView({ name: 'success', sessionId: sid })} onAuthLost={authLost} />
        )}
        {view.name === 'success' && who.role === 'user' && (
          <Success name={who.name} sessionId={view.sessionId} onDashboard={() => setView({ name: 'dashboard' })} onLogout={logout}
            onNext={(sid, t) => setView({ name: 'survey', sessionId: sid, target: t })} />
        )}

        {me && view.name === 'hub' && (
          <Hub me={me} sessions={sessions} users={hr ? users : null} errors24h={hr ? errors24h : 0} onAccounts={() => setView({ name: 'accounts' })} onOpen={openModule} />
        )}
        {me && (view.name === 'group' || view.name === 'oo') && (
          <>
            <Head label={view.name === 'group' ? '조직문화 · 리더십 진단' : '1on1 운영 진단 · 익명'} title={view.name === 'group' ? '진단 관리' : '회차·명단 관리'} />
            <AdminHome key={view.name} module={view.name === 'group' ? 'group' : '1on1'} sessions={sessions} assignments={assignments} setSessions={setSessions} setAssignments={setAssignments}
              onEdit={(s) => setView({ name: 'edit', session: s })} onNew={() => setView({ name: 'edit', session: newSession(view.name === 'group' ? 'group' : '1on1') })}
              onResults={(s) => setView({ name: 'results', session: s })} onAnalysis={() => openModule(view.name === 'group' ? 'group' : '1on1', 'analysis')} />
          </>
        )}
        {me && (view.name === 'groupProgress' || view.name === 'ooProgress') && (
          <>
            <Head label={me.role === 'AFFILIATE_MANAGER' ? `${me.company} HR` : MODULE_TITLE[view.name === 'groupProgress' ? 'group' : '1on1']} title="참여 현황" />
            <CompanyHome key={view.name} me={me} module={view.name === 'groupProgress' ? 'group' : '1on1'} sessions={sessions} assignments={assignments} />
          </>
        )}
        {me && view.name === 'edit' && (
          <>
          <Head label={MODULE_TITLE[moduleOf(view.session)]} title={view.session.createdAt ? `회차 수정 · ${view.session.title}` : '새 회차'} />
          <SessionEdit initial={view.session} sessions={sessions} onBack={() => backTo(view.session)}
            onSaved={(list) => { setSessions(list); backTo(view.session); }} />
          </>
        )}
        {me && view.name === 'results' && (
          <>
          <Head label={MODULE_TITLE[moduleOf(view.session)]} title="참여 현황" />
          <SessionResults session={view.session} assignments={assignments} setAssignments={setAssignments} onBack={() => backTo(view.session)} />
          </>
        )}
        {me && view.name === 'analysis' && canAnalyze('group') && (
          <>
            <Head label="인재경영실 · 대외비" title="진단 분석" />
            <Analysis sessions={sessions} assignments={assignments} setSessions={setSessions} />
          </>
        )}
        {me && view.name === 'ooAnalysis' && canAnalyze('1on1') && (
          <>
            <Head label="대외비 · 5명 이상 단위만" title="1on1 분석" />
            <OneOnOneAdmin sessions={sessions} assignments={assignments} me={me} />
          </>
        )}
        {me && (view.name === 'groupShared' || view.name === 'ooShared') && (
          <>
            <Head label={me.role === 'AFFILIATE_MANAGER' ? `${me.company} HR` : me.roleLabel} title="결과 보고서" />
            <SharedResults key={view.name} module={view.name === 'groupShared' ? 'group' : '1on1'} me={me} sessions={sessions} />
          </>
        )}
        {me && view.name === 'accounts' && hr && (
          <>
            <div className="page-head"><span className="label">인재경영실</span><h1>계정·권한 관리</h1></div>
            <Accounts me={me} onResetAll={resetAll} onUsers={setUsers} />
          </>
        )}
        </Suspense>
      </main>

      <footer className="ftr no-print">
        <div className={`wrap ${me ? 'wide' : ''}`}>
          <span>상상인그룹 인재경영실 · 헬프데스크 평일 08:00~17:00</span>
          <span><a href="#" onClick={(e) => { e.preventDefault(); ui.alert('개인정보 수집·이용 안내', PRIVACY); }}>개인정보 수집·이용 안내</a> · © 2027 상상인그룹 인재경영실</span>
        </div>
      </footer>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); ui.toast('비밀번호를 바꿨습니다.'); }} />}
    </>
  );
}

/** 제출 완료: 같은 진단에서 남은 평가 대상이 있으면 바로 이어서 */
function Success({ name, sessionId, onDashboard, onLogout, onNext }: {
  name: string; sessionId: string; onDashboard: () => void; onLogout: () => void; onNext: (sid: string, t: StartTarget | null) => void;
}) {
  const [items, setItems] = useState<DashboardItem[] | null>(null);
  useEffect(() => { api.dashboard().then(setItems).catch(() => setItems([])); }, []);
  const same = items?.find((x) => x.session.id === sessionId);
  const nextT = same?.targets?.find((t) => !t.submitted) || null;
  const leftHere = same?.targets ? same.targets.filter((t) => !t.submitted).length : 0;
  const other = items?.find((x) => x.session.id !== sessionId && (x.targets ? x.targets.some((t) => !t.submitted) : !x.general?.submitted));
  const headRef = useRef<HTMLHeadingElement>(null);
  const tx = useTexts();
  useEffect(() => { headRef.current?.focus(); }, []);
  const oo = same ? isOneOnOne(same.session) : false;
  return (
    <div className="done card pad-lg stack s24">
      <div className="ok-mark"><Icon name="checkCircle" /></div>
      <div className="stack s8">
        <h1 ref={headRef} tabIndex={-1}>제출했습니다.</h1>
        <p className="muted">{name} 님, 시간 내 참여해 주셔서 감사합니다.</p>
        {items && <p className="small">{tx(oo ? 'oo.done' : 'group.done')}</p>}
        {leftHere > 0 && <p className="small">이 진단에서 평가할 리더가 <b>{leftHere}명</b> 남았습니다.</p>}
      </div>
      <div className="btns stack-sm" style={{ justifyContent: 'center' }}>
        {nextT ? (
          <button className="btn" onClick={() => onNext(sessionId, nextT)}>다음 대상: {nextT.name}({nextT.relation}) 시작</button>
        ) : other ? (
          <button className="btn" onClick={onDashboard}>남은 진단 보기</button>
        ) : null}
        <button className={`btn ${nextT || other ? 'line' : ''}`} onClick={onDashboard}><Icon name="back" className="icon sm" />내 진단</button>
        <button className="btn ghost" onClick={onLogout}>로그아웃</button>
      </div>
    </div>
  );
}
