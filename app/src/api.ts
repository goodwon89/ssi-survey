// API 클라이언트 — 운영: Apps Script 웹 앱 / 미리보기: 브라우저 안에서 같은 Code.gs 실행
import type { Assignment, DashboardItem, LoginResult, StaffLoginResult, StaffUser, SubmissionKey, SurveyResult, SurveySession } from './types';
import type { OoRow } from './oneonone';

export interface HubStat { sessionId: string; assigned: number; done: number }

export interface ShareMeta { id: string; kind: 'group' | 'oneonone'; sessionId: string; snapshotId: string; label: string; audience: string; sharedAt: string; sharedBy: string }
export interface LogRow { timestamp: string; actor: string; action: string; detail: string }
export interface CompanyRow { name: string; order: number; active: boolean }
export interface PurgeInfo { cutoff: string; sessions: string[]; assignments: number; results: number; oneonone: number; participation: number; accounts: number }
export interface DraftData { answers: Record<string, string | number | string[]>; pledged?: boolean; startedAt?: string; updatedAt?: string }

export interface ActionItem { id: string; sessionId: string; unit: string; area: string; text: string; owner: string; status: '계획' | '진행 중' | '완료'; createdAt: string; updatedAt: string; updatedBy: string }
export interface RemindStatus { on: boolean; steps: { step: 'open' | 'd7' | 'd3' | 'd1'; date: string; sent: number | null }[]; pending: number; withEmail: number; quota: number | null }

export interface SnapshotMeta { id: string; createdAt: string; adminId: string; label: string; size: number }

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || '';
export const IS_PREVIEW = !API_URL;

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

type Body = Record<string, unknown> & { action: string };

let mockCall: ((b: Body) => Promise<{ ok: boolean; data?: unknown; error?: string; code?: string }>) | null = null;

async function call<T>(body: Body): Promise<T> {
  let res: { ok: boolean; data?: unknown; error?: string; code?: string };
  if (IS_PREVIEW) {
    if (!mockCall) mockCall = (await import('./mock/mockBackend')).mockCall;
    res = await mockCall(body);
  } else {
    let r: Response;
    try {
      // text/plain → CORS 사전 요청 없이 Apps Script로 전송
      r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    } catch {
      throw new ApiError('네트워크 연결을 확인한 뒤 다시 시도해 주세요. 입력한 내용은 그대로 남아 있습니다.', 'NETWORK');
    }
    if (!r.ok) throw new ApiError('서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주세요.', 'NETWORK');
    res = await r.json();
  }
  if (!res.ok) throw new ApiError(res.error || '처리 중 오류가 발생했습니다.', res.code);
  return res.data as T;
}

// ---- 토큰 보관(탭을 닫으면 사라지도록 sessionStorage) ----
const TOKEN_KEY = 'ssi-survey-session';
export type AuthState =
  | { token: string; role: 'user'; name: string; empId: string; company: string; consented?: boolean }
  | { token: string; role: 'staff'; user: StaffUser };
const store = {
  get(): AuthState | null {
    try {
      const v = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
      return v && (v.role === 'user' || v.role === 'staff') ? v : null;
    } catch { return null; }
  },
  set(v: AuthState) { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  clear() { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* noop */ } },
};
export const auth = store;
const token = () => store.get()?.token;

export const api = {
  companies: () => call<string[]>({ action: 'companies' }),
  texts: () => call<Record<string, string>>({ action: 'texts' }),
  saveTexts: (texts: Record<string, string | null>) => call<Record<string, string>>({ action: 'saveTexts', token: token(), texts }),
  remindPreview: (sessionId: string) => call<RemindStatus>({ action: 'remindPreview', token: token(), sessionId }),
  listActions: (sessionIds: string[]) => call<ActionItem[]>({ action: 'listActions', token: token(), sessionIds }),
  saveAction: (item: Partial<ActionItem> & { sessionId: string; unit: string; text: string }) => call<ActionItem[]>({ action: 'saveAction', token: token(), item }),
  deleteAction: (id: string) => call<ActionItem[]>({ action: 'deleteAction', token: token(), id }),
  login: (company: string, empId: string, secret: string) => call<LoginResult>({ action: 'login', company, empId, secret }),
  setPassword: (setupToken: string, password: string, consent: boolean) => call<LoginResult>({ action: 'setPassword', setupToken, password, consent }),
  consent: () => call<boolean>({ action: 'consent', token: token() }),
  saveDraft: (p: { sessionId: string; targetKey?: string; answers: Record<string, unknown>; pledged?: boolean; startedAt?: string }) => call<{ savedAt: string } | false>({ action: 'saveDraft', token: token(), ...p }),
  loadDraft: (sessionId: string, targetKey?: string) => call<DraftData | null>({ action: 'loadDraft', token: token(), sessionId, targetKey }),
  logout: () => call<boolean>({ action: 'logout', token: token() }).catch(() => true),

  dashboard: () => call<DashboardItem[]>({ action: 'dashboard', token: token() }),
  getSession: (sessionId: string) => call<SurveySession>({ action: 'getSession', token: token(), sessionId }),
  /** 제출: 몰림·네트워크 오류면 잠시 뒤 두 번까지 다시 보냄(중복은 서버가 막음) */
  submit: async (p: { sessionId: string; targetEmpId?: string; relation?: string; answers: Record<string, string | number | string[]>; startedAt?: string }) => {
    for (let i = 0; ; i++) {
      try { return await call<{ submitted: true }>({ action: 'submit', token: token(), ...p }); }
      catch (e) {
        const busy = e instanceof ApiError && (e.code === 'NETWORK' || /몰려/.test(e.message));
        if (e instanceof ApiError && /이미 제출/.test(e.message) && i > 0) return { submitted: true as const };
        if (!busy || i >= 2) throw e;
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500 * (i + 1)));
      }
    }
  },

  hubStats: () => call<HubStat[]>({ action: 'hubStats', token: token() }),
  oneOnOneResults: (sessionId: string) => call<OoRow[]>({ action: 'oneOnOneResults', token: token(), sessionId }),
  staffLogin: (id: string, password: string) => call<StaffLoginResult>({ action: 'staffLogin', id, password }),
  register: (p: { name: string; email: string; password: string; requestedCompany: string }) => call<{ registered: true }>({ action: 'register', ...p }),
  checkInvite: (tok: string) => call<{ kind: 'invite' | 'reset'; name: string; email: string; company: string; roleLabel: string }>({ action: 'checkInvite', token: tok }),
  acceptInvite: (tok: string, password: string) => call<StaffLoginResult>({ action: 'acceptInvite', token: tok, password }),
  me: () => call<StaffUser>({ action: 'me', token: token() }),
  changePassword: (current: string, next: string) => call<boolean>({ action: 'changePassword', token: token(), current, next }),
  listUsers: () => call<StaffUser[]>({ action: 'listUsers', token: token() }),
  saveUser: (user: Partial<StaffUser> & { id: string }) => call<StaffUser[]>({ action: 'saveUser', token: token(), user }),
  deleteUser: (userId: string) => call<StaffUser[]>({ action: 'deleteUser', token: token(), userId }),
  issueReset: (userId: string) => call<{ token: string; link: string; expiresHours: number; name: string; email: string }>({ action: 'issueReset', token: token(), userId }),
  adminLoad: () => call<{ me: StaffUser; sessions: SurveySession[]; assignments: Assignment[]; errors24h?: number }>({ action: 'adminLoad', token: token() }),
  sessionImpact: (sessionId: string) => call<{ assignments: number; responses: number; shares: number }>({ action: 'sessionImpact', token: token(), sessionId }),
  archiveSession: (sessionId: string, archived: boolean) => call<SurveySession[]>({ action: 'archiveSession', token: token(), sessionId, archived }),
  remindMail: (p: { sessionId: string; company?: string; dryRun?: boolean; subject?: string; body?: string }) =>
    call<{ pending: number; withEmail: number; quota: number; sent?: number; skipped?: number }>({ action: 'remindMail', token: token(), ...p }),
  listShares: () => call<ShareMeta[]>({ action: 'listShares', token: token() }),
  shareResult: (p: { kind: 'group' | 'oneonone'; audience: string; label: string; snapshotId?: string; sessionId?: string }) => call<ShareMeta[]>({ action: 'shareResult', token: token(), ...p }),
  unshare: (id: string) => call<ShareMeta[]>({ action: 'unshare', token: token(), id }),
  sharedSnapshot: (id: string) => call<string>({ action: 'sharedSnapshot', token: token(), id }),
  sharedOneOnOne: (id: string) => call<OoRow[]>({ action: 'sharedOneOnOne', token: token(), id }),
  listLog: (q?: string) => call<LogRow[]>({ action: 'listLog', token: token(), q }),
  listErrors: () => call<{ timestamp: string; action: string; message: string }[]>({ action: 'listErrors', token: token() }),
  listCompanies: () => call<CompanyRow[]>({ action: 'listCompanies', token: token() }),
  saveCompanies: (companies: { name: string; active: boolean }[]) => call<CompanyRow[]>({ action: 'saveCompanies', token: token(), companies }),
  purgePreview: (years: number) => call<PurgeInfo>({ action: 'purgePreview', token: token(), years }),
  purgeOld: (years: number, confirmText: string) => call<PurgeInfo>({ action: 'purgeOld', token: token(), years, confirmText }),
  cleanDemo: (confirmText: string) => call<{ removed: number }>({ action: 'cleanDemo', token: token(), confirmText }),
  saveSession: (session: SurveySession) => call<SurveySession[]>({ action: 'saveSession', token: token(), session }),
  deleteSession: (sessionId: string) => call<SurveySession[]>({ action: 'deleteSession', token: token(), sessionId }),
  uploadAssignments: (sessionId: string, rows: Partial<Assignment>[]) => call<Assignment[]>({ action: 'uploadAssignments', token: token(), sessionId, rows }),
  deleteAssignment: (p: { sessionId: string; empId: string; targetEmpId?: string; relation?: string }) =>
    call<Assignment[]>({ action: 'deleteAssignment', token: token(), ...p }),
  submissions: (sessionId: string) => call<SubmissionKey[]>({ action: 'submissions', token: token(), sessionId }),
  exportResults: (sessionId: string) => call<SurveyResult[]>({ action: 'exportResults', token: token(), sessionId }),
  deleteResult: (p: { sessionId: string; empId: string; targetEmpId?: string; relation?: string }) =>
    call<SubmissionKey[]>({ action: 'deleteResult', token: token(), ...p }),
  resetPassword: (empId: string) => call<boolean>({ action: 'resetPassword', token: token(), empId }),
  saveSnapshot: (label: string, parts: string[]) => call<SnapshotMeta[]>({ action: 'saveSnapshot', token: token(), label, parts }),
  listSnapshots: () => call<SnapshotMeta[]>({ action: 'listSnapshots', token: token() }),
  getSnapshot: (id: string) => call<string>({ action: 'getSnapshot', token: token(), id }),
  deleteSnapshot: (id: string) => call<SnapshotMeta[]>({ action: 'deleteSnapshot', token: token(), id }),
  importResults: (sessionId: string, results: SurveyResult[]) => call<{ added: number; skipped: number }>({ action: 'importResults', token: token(), sessionId, results }),
  resetAll: (confirmText: string) => call<boolean>({ action: 'resetAll', token: token(), confirmText }),
};
