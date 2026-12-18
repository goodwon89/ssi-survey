import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Crown, KeyRound, LayoutGrid, LogOut, Moon, RefreshCw, ShieldCheck, Sun } from 'lucide-react';
import { api, auth, IS_PREVIEW, type AuthState } from './api';
import { atLeast, moduleKey, moduleOf, type Assignment, type Module, type StaffUser, type SurveySession } from './types';
import { OO_PRESET } from './oneonone';
import { Icon, LoadBar, useUI, todayKST } from './ui';
import { clearDraftsFor, sweepDrafts } from './drafts';
import Login from './views/Login';
import InviteAccept from './views/InviteAccept';
import ChangePassword from './views/ChangePassword';
import Dashboard, { type StartTarget } from './views/Dashboard';
import Survey from './views/Survey';
const AdminHome = lazy(() => import('./views/admin/AdminHome'));
const SessionEdit = lazy(() => import('./views/admin/SessionEdit'));
const SessionResults = lazy(() => import('./views/admin/SessionResults'));
const Analysis = lazy(() => import('./views/admin/Analysis'));
const Hub = lazy(() => import('./views/admin/Hub'));
const Accounts = lazy(() => import('./views/admin/Accounts'));
const OneOnOneAdmin = lazy(() => import('./views/admin/OneOnOneAdmin'));
const CompanyHome = lazy(() => import('./views/admin/CompanyHome'));

type View =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'survey'; sessionId: string; target: StartTarget | null }
  | { name: 'success' }
  | { name: 'hub' }
  | { name: 'group' | 'oo' | 'analysis' | 'ooAnalysis' | 'groupProgress' | 'ooProgress' }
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
  groupProgress: 'Group Survey 참여 현황', ooProgress: 'SSI 1on1 참여 현황',
};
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

  const signIn = (s: AuthState) => { auth.set(s); setWho(s); setView(homeOf(s)); ui.toast(s.role === 'staff' ? `${s.user.name}님, 환영합니다.` : `${s.name} 님, 환영합니다.`); };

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

  const loadStaff = useCallback(async (notify = false) => {
    setSyncing(true);
    try {
      const d = await api.adminLoad();
      setSessions(d.sessions); setAssignments(d.assignments);
      const cur = auth.get();
      if (cur?.role === 'staff') { const next = { ...cur, user: d.me }; auth.set(next); setWho(next); }
      if (d.me.role === 'GROUP_HR') api.listUsers().then(setUsers).catch(() => setUsers(null));
      if (notify) ui.toast('최신 내용으로 새로 고쳤습니다.');
    } catch (e) {
      if ((e as { code?: string }).code === 'AUTH') authLost();
      else ui.alert('불러오기 오류', `데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.\n(${(e as Error).message})`);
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
    catch (e) { ui.alert('초기화 오류', `초기화 과정 중 오류가 발생했습니다: ${(e as Error).message}`); }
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
    return { id: 'S' + Math.random().toString(36).substring(2, 8).toUpperCase(), title: '', description: '', guidanceText: '', type: '조직문화', surveyType: '일반', startDate: t, endDate: end, createdAt: '', questions: [], sectionHeaders: [] };
  };

  // 초대·재설정 링크는 로그인 여부와 관계없이 먼저 처리하고, 토큰은 주소에서 곧바로 지움
  if (invite) {
    const leave = () => { window.history.replaceState(null, '', window.location.pathname + window.location.search); setInvite(''); };
    return <InviteAccept token={invite} onCancel={() => { leave(); if (!who) setView({ name: 'login' }); }} onDone={(s) => { leave(); signIn(s); }} />;
  }
  if (view.name === 'login' || !who) return <><a className="skip" href="#main">본문 바로가기</a><Login onLoggedIn={signIn} /></>;

  // ---------- 권한 ----------
  const hr = me?.role === 'GROUP_HR';
  const lv = (m: Module) => (me ? me.access[moduleKey(m)] : 'none');
  const canManage = (m: Module) => hr && atLeast(lv(m), 'edit');
  const canAnalyze = (m: Module) => !!me && me.role !== 'AFFILIATE_MANAGER' && (m === '1on1' ? atLeast(lv(m), 'view') : hr && atLeast(lv(m), 'view'));
  const openModule = (m: Module, page: 'manage' | 'analysis' | 'progress') => {
    if (page === 'analysis' && canAnalyze(m)) return setView({ name: m === 'group' ? 'analysis' : 'ooAnalysis' });
    if (page === 'manage' && canManage(m)) return setView({ name: m === 'group' ? 'group' : 'oo' });
    setView({ name: m === 'group' ? 'groupProgress' : 'ooProgress' });
  };
  const backTo = (s: SurveySession) => openModule(moduleOf(s), 'manage');
  const viewModule: Module | null = ['group', 'analysis', 'groupProgress'].includes(view.name) ? 'group'
    : ['oo', 'ooAnalysis', 'ooProgress'].includes(view.name) ? '1on1'
    : (view.name === 'edit' || view.name === 'results') ? moduleOf(view.session) : null;
  const go = (fn: () => void) => (e: React.MouseEvent) => { e.preventDefault(); fn(); };

  // 기능 안의 메뉴(머리글): 관리 · 분석 · 참여 현황 — 선택한 기능의 화면만
  const moduleNav = (m: Module) => {
    const items: { name: View['name']; label: string }[] = [];
    if (canManage(m)) items.push({ name: m === 'group' ? 'group' : 'oo', label: m === 'group' ? '진단 관리' : '회차·명단 관리' });
    else items.push({ name: m === 'group' ? 'groupProgress' : 'ooProgress', label: '참여 현황' });
    if (canAnalyze(m)) items.push({ name: m === 'group' ? 'analysis' : 'ooAnalysis', label: '분석' });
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
          <nav className="nav" aria-label="주 메뉴">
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
          <Dashboard name={who.name} onAuthLost={authLost} onStart={(sessionId, target) => setView({ name: 'survey', sessionId, target })} />
        )}
        {view.name === 'survey' && who.role === 'user' && (
          <Survey sessionId={view.sessionId} target={view.target} me={{ empId: who.empId, name: who.name }}
            onBack={() => setView({ name: 'dashboard' })} onDone={() => setView({ name: 'success' })} onAuthLost={authLost} />
        )}
        {view.name === 'success' && (
          <div className="done card pad-lg stack s24">
            <div className="ok-mark"><Icon name="checkCircle" /></div>
            <div className="stack s8">
              <h1>수고하셨습니다.</h1>
              <p className="muted">{who.role === 'user' ? who.name : '임직원'} 님의 진단 결과가<br />안전하게 전송되었습니다.</p>
            </div>
            <div className="btns stack-sm" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={() => setView({ name: 'dashboard' })}><Icon name="back" className="icon sm" />대시보드로 돌아가기</button>
              <button className="btn line" onClick={logout}>기기에서 로그아웃</button>
            </div>
          </div>
        )}

        {me && view.name === 'hub' && (
          <Hub me={me} sessions={sessions} users={hr ? users : null} onAccounts={() => setView({ name: 'accounts' })} onOpen={openModule} />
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
          <SessionEdit initial={view.session} sessions={sessions} onBack={() => backTo(view.session)}
            onSaved={(list) => { setSessions(list); backTo(view.session); }} />
        )}
        {me && view.name === 'results' && (
          <SessionResults session={view.session} assignments={assignments} setAssignments={setAssignments} onBack={() => backTo(view.session)} />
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
            <OneOnOneAdmin sessions={sessions} assignments={assignments} />
          </>
        )}
        {me && view.name === 'accounts' && hr && (
          <>
            <div className="page-head"><span className="label">인재경영실</span><h1>계정·권한 관리</h1></div>
            <Accounts me={me} companies={[...new Set(assignments.map((a) => a.그룹사명 || '').filter(Boolean))]} onResetAll={resetAll} onUsers={setUsers} />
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
