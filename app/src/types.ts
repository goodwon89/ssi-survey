export type QuestionType = 'score' | 'choice' | 'multi' | 'text';

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  options?: string[];
  /** 구분(예: 방향성, 디레일러) */
  area?: string;
  /** 측정요소 */
  factor?: string;
  /** 해석 방향(정방향·부정 동기 등) */
  direction?: string;
  /** 응답하지 않아도 제출 가능(서술형 선택 문항) */
  optional?: boolean;
  /** 서술형 최대 글자 수(기본 500) */
  maxLength?: number;
}

export interface SectionHeader {
  startIndex: number;
  title: string;
  subtitle?: string;
  questionIndices?: number[];
}

export interface SurveySession {
  id: string;
  title: string;
  description: string;
  guidanceText?: string;
  type: string; // 조직문화 | 리더십 등
  surveyType: '일반' | '다면';
  startDate: string; // YYYY-MM-DD (KST)
  endDate: string;
  createdAt: string;
  questions: Question[];
  sectionHeaders?: SectionHeader[];
  /** 보관(목록·임직원 화면에서 숨김, 응답은 보존) */
  archived?: boolean;
  /** 자동 독려 메일(오픈일·마감 7·3·1일 전) */
  autoRemind?: boolean;
  /** 관리 화면용: 들어온 응답 수(인재경영실만) */
  responses?: number;
}

/** 회차 상태 — 날짜와 보관 여부로 계산 */
export type SessionStatus = '준비' | '진행 중' | '마감' | '보관';
export function sessionStatus(s: Pick<SurveySession, 'startDate' | 'endDate' | 'archived'>, today = kstToday()): SessionStatus {
  if (s.archived) return '보관';
  if (s.startDate && today < s.startDate) return '준비';
  if (s.endDate && today > s.endDate) return '마감';
  return '진행 중';
}
export function kstToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function daysLeft(endDate: string, today = kstToday()): number {
  return Math.round((Date.parse(endDate) - Date.parse(today)) / 86400000);
}

/** 진단 배정 1행 (기존 16열 + 생년월일 + sessionId) */
export interface Assignment {
  sessionId: string;
  사번: string;
  이름: string;
  그룹사명?: string;
  '본부(실)'?: string;
  팀?: string;
  직위?: string;
  직책?: string;
  입사일?: string;
  직군?: string;
  한국나이?: string;
  성별?: string;
  고용형태?: string;
  생년월일?: string; // YYMMDD
  '진단 구분': '일반' | '다면';
  '피진단자와의 관계'?: string;
  '피진단자 성명'?: string;
  '피진단자 사번'?: string;
  /** 독려 메일용(선택) */
  이메일?: string;
}

export interface SurveyResult {
  timestamp: string;
  sessionId: string;
  empId: string;
  name: string;
  targetEmpId?: string;
  targetEmpName?: string;
  relation?: string;
  employeeInfo?: Record<string, string>;
  answers: Record<string, string | number | string[]>;
  /** 응답 시작(서약 완료) 시각 */
  startedAt?: string;
}

/** 참여 현황 화면용(응답 내용 없이 제출 여부만) */
export interface SubmissionKey {
  empId: string;
  targetEmpId?: string;
  relation?: string;
  timestamp: string;
}

export interface UserProfile {
  empId: string;
  name: string;
  company: string;
}

export type LoginResult =
  | { status: 'ok'; token: string; role: 'user'; profile: UserProfile; consented?: boolean }
  | { status: 'needPassword'; setupToken: string; profile: UserProfile };

/* ---------- HR 담당자 계정 (HR 플랫폼과 같은 방식) ---------- */
export type StaffRole = 'GROUP_HR' | 'AFFILIATE_MANAGER' | 'GROUP_OWNER';
export type AccessLevel = 'none' | 'view' | 'edit' | 'admin';
export type ModuleKey = 'group' | 'oneonone';
export interface StaffAccess { group: AccessLevel; oneonone: AccessLevel; master: boolean }
export interface StaffUser {
  id: string; email: string; name: string; role: StaffRole | ''; roleLabel: string; company: string;
  status: 'ACTIVE' | 'PENDING' | 'BLOCKED'; isMaster: boolean; permissions: Partial<Record<ModuleKey, AccessLevel>>;
  access: StaffAccess; createdAt: string; lastLoginAt: string; requestedCompany: string; hasPassword: boolean;
}
export interface StaffLoginResult { status: 'ok'; role: 'staff'; token: string; user: StaffUser }
export const ROLE_LABEL: Record<StaffRole, string> = { GROUP_HR: '인재경영실', AFFILIATE_MANAGER: '그룹사 HR', GROUP_OWNER: '그룹 경영진' };
export const LEVEL_LABEL: Record<AccessLevel, string> = { none: '없음', view: '조회', edit: '편집', admin: '관리' };
export const ROLE_PRESETS: Record<StaffRole, Record<ModuleKey, AccessLevel>> = {
  GROUP_HR: { group: 'admin', oneonone: 'admin' },
  GROUP_OWNER: { group: 'none', oneonone: 'view' },
  AFFILIATE_MANAGER: { group: 'view', oneonone: 'view' },
};
export const ROLE_MAX: Record<StaffRole, AccessLevel> = { GROUP_HR: 'admin', GROUP_OWNER: 'view', AFFILIATE_MANAGER: 'view' };
const RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2, admin: 3 };
export const atLeast = (lv: AccessLevel | undefined, need: AccessLevel) => RANK[lv || 'none'] >= RANK[need];
/** 화면 표시용(서버가 최종 판단) */
export function levelFor(role: StaffRole, perms: Partial<Record<ModuleKey, AccessLevel>>, m: ModuleKey): AccessLevel {
  const lv = perms[m] || ROLE_PRESETS[role][m];
  return RANK[lv] > RANK[ROLE_MAX[role]] ? ROLE_MAX[role] : lv;
}
/** 기능(모듈) 이름 — HR 플랫폼 MODULE_BRANDS와 같은 형식 */
export const MODULE_BRANDS: Record<ModuleKey, { name: string; subtitle: string; description: string; features: string }> = {
  group: { name: 'Group Survey', subtitle: '조직문화·리더십 진단', description: '전 임직원 조직문화 진단과 리더십 다면진단 운영·분석', features: '진단 운영 · 참여 현황 · 회사·조직·리더 분석' },
  oneonone: { name: 'SSI 1on1', subtitle: '1on1 운영 진단', description: '1on1의 일관성과 대화 효과성을 익명으로 진단하고 팀 유형별 처방', features: '4분면 유형 · 맞춤 솔루션 · 리더 리포트' },
};

export interface DashboardItem {
  session: Omit<SurveySession, 'questions' | 'sectionHeaders'>;
  /** 일반: targets 비어 있음 */
  general?: { submitted: boolean };
  targets?: { empId: string; name: string; relation: string; position?: string; submitted: boolean }[];
}


/** 플랫폼 기능(허브 카드) */
export type Module = 'group' | '1on1';
export const moduleOf = (s: { type: string }): Module => (s.type === '1on1' ? '1on1' : 'group');
export const moduleKey = (m: Module): ModuleKey => (m === '1on1' ? 'oneonone' : 'group');

export const GROUP_COMPANIES = [
  '상상인',
  '상상인증권',
  '상상인저축은행',
  '상상인플러스저축은행',
  '상상인선박기계',
  '시너지이노베이션',
  '엠아이텍',
  '바스노바',
  '메디카코리아',
].sort();

export const RELATIONS = ['본인', '상사', '동료', '구성원'];

export const SCORE_LABEL_MAP: Record<number, string> = {
  1: '전혀 그렇지 않다',
  2: '그렇지 않다',
  3: '다소 그렇지 않다',
  4: '다소 그렇다',
  5: '그렇다',
  6: '매우 그렇다',
};
