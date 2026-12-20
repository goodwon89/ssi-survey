/**
 * SSI Survey — 상상인그룹 진단 플랫폼 API (Google Apps Script 웹 앱)
 *   기능: Group Survey(조직문화·리더십 진단), SSI 1on1(1on1 운영 진단)
 *
 * 시트 탭(최초 setup() 실행 시 자동 생성)
 *   sessions     진단 세션(문항·소배너는 JSON 열)
 *   assignments  진단 배정 명단(대상자 엑셀 업로드분)
 *   accounts     임직원 비밀번호(솔트+해시만 저장)
 *   results      제출 결과(응답은 JSON 열)
 *   users        HR 담당자 계정(인재경영실·그룹사 HR·경영진) — 역할·기능별 권한·솔트+해시
 *   invites      계정 초대·비밀번호 재설정 1회용 링크(토큰은 해시로만 저장)
 *   log          관리자 작업 기록
 *   oneonone     SSI 1on1 응답 — 사번·이름 없이 소속·직위만(응답과 사람을 잇지 않음)
 *   participation SSI 1on1 참여 기록 — 누가 냈는지만(응답 내용 없음)
 *
 * 보안 원칙
 *   - 응답 결과는 관리자 토큰으로만 조회됩니다. 임직원에게는 '제출 여부'만 돌려줍니다.
 *   - 비밀번호는 평문으로 저장하지 않습니다.
 *   - 로그인 5회 실패 시 10분 잠금.
 *   - HR 담당자 계정: 회원가입 신청 → 총괄관리자 승인. 비밀번호는 본인만 정하고(초대·재설정 링크), 관리자는 볼 수 없습니다.
 */

const TZ = 'Asia/Seoul';
const RELATIONS_ = ['본인', '상사', '동료', '구성원'];
const TOKEN_TTL = 21600; // 6시간(CacheService 최대치)
const HASH_ROUNDS = 300;
const MAX_FAIL = 5;
const LOCK_MINUTES = 10;

const SHEETS = {
  sessions: ['id', 'title', 'description', 'guidanceText', 'type', 'surveyType', 'startDate', 'endDate', 'createdAt', 'questions', 'sectionHeaders', 'archived', 'autoRemind'],
  assignments: ['sessionId', '사번', '이름', '그룹사명', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번', '이메일'],
  accounts: ['사번', 'salt', 'hash', 'updatedAt', 'failCount', 'lockedUntil', 'consentAt'],
  results: ['resultId', 'timestamp', 'sessionId', 'empId', 'name', 'targetEmpId', 'targetEmpName', 'relation', 'employeeInfo', 'answers', 'startedAt'],
  users: ['id', 'email', 'name', 'role', 'company', 'status', 'isMaster', 'permissions', 'salt', 'hash', 'failCount', 'lockedUntil', 'createdAt', 'lastLoginAt', 'requestedCompany'],
  invites: ['tokenHash', 'userId', 'kind', 'expiresAt', 'usedAt', 'createdBy', 'createdAt'],
  log: ['timestamp', 'actor', 'action', 'detail'],
  snapshots: ['id', 'createdAt', 'adminId', 'label', 'part', 'data'],
  oneonone: ['responseId', 'date', 'sessionId', '그룹사명', '본부(실)', '팀', '직위', '직책', '직책자', '근속', 'answers'],
  participation: ['sessionId', '사번', 'date'],
  drafts: ['key', 'sessionId', 'empId', 'targetKey', 'updatedAt', 'data'],
  companies: ['name', 'order', 'active'],
  shares: ['id', 'kind', 'sessionId', 'snapshotId', 'label', 'audience', 'sharedAt', 'sharedBy'],
  errors: ['timestamp', 'action', 'message'],
  remindLog: ['sessionId', 'step', 'date', 'sent'],
  texts: ['key', 'value', 'updatedAt', 'updatedBy'],
  actions: ['id', 'sessionId', 'unit', 'area', 'text', 'owner', 'status', 'createdAt', 'updatedAt', 'updatedBy'],
};
/* 안내 문구 기본값(메일). 화면 문구 기본값은 app/src/texts.ts — 같은 키는 같은 문구로 맞춤 */
const TEXT_DEFAULTS_ = {
  'remind.subject': '[{제목}] 참여 안내',
  'remind.open': '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」을 오늘부터 {마감}까지 진행합니다. {소요} 정도 걸리며, 중간에 나가도 응답은 저장됩니다.\n\n참여: {링크}\n(그룹사 선택 → 사번 → 비밀번호 또는 생년월일 6자리)\n\n응답은 통계로만 보고하며, 응답 때문에 불이익을 받는 일은 없습니다.',
  'remind.mid': '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」 마감이 {마감}({남은일}일 남음)입니다. 아직 참여 기록이 없어 다시 안내드립니다. {소요} 정도 걸립니다.\n\n참여: {링크}\n\n이미 참여하셨다면 이 메일은 넘기셔도 됩니다.',
  'remind.last': '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」이 내일({마감}) 마감됩니다. 아직 참여 기록이 없어 마지막으로 안내드립니다.\n\n참여: {링크}\n\n바쁘신 중에 시간 내주셔서 감사합니다.',
  'group.duration': '10분',
  'oo.duration': '5분',
};
const REMIND_STEPS_ = [{ step: 'open', days: null }, { step: 'd7', days: 7 }, { step: 'd3', days: 3 }, { step: 'd1', days: 1 }];
/* SSI 1on1은 방안 p.3대로 독려 1~2회: 오픈 안내 + 마감 3일 전 */
const OO_REMIND_STEPS_ = ['open', 'd3'];
function remindSteps_(s) { return s.type === OO_TYPE_ ? REMIND_STEPS_.filter(function (x) { return OO_REMIND_STEPS_.indexOf(x.step) >= 0; }) : REMIND_STEPS_; }
const DEFAULT_COMPANIES_ = ['상상인', '상상인증권', '상상인저축은행', '상상인플러스저축은행', '상상인선박기계', '시너지이노베이션', '엠아이텍', '바스노바', '메디카코리아'];
const BACKUP_FOLDER_ = 'SSI Survey 백업';
const BACKUP_KEEP_ = 30;
const OO_TYPE_ = '1on1';
/** 화면 주소 — 초대·재설정 링크에 씀 */
const APP_URL_ = 'https://goodwon89.github.io/ssi-survey/';
/** 기능(모듈)별 권한. 역할은 기본값이고 계정별로 칸 단위 조정(상한은 역할별) — HR 플랫폼과 같은 방식 */
const MODULES_ = ['group', 'oneonone'];
const LEVEL_RANK_ = { none: 0, view: 1, edit: 2, admin: 3 };
const ROLE_PRESETS_ = {
  GROUP_HR: { group: 'admin', oneonone: 'admin' },
  GROUP_OWNER: { group: 'none', oneonone: 'view' },
  AFFILIATE_MANAGER: { group: 'view', oneonone: 'view' },
};
const ROLE_MAX_ = { GROUP_HR: 'admin', GROUP_OWNER: 'view', AFFILIATE_MANAGER: 'view' };
const ROLE_LABEL_ = { GROUP_HR: '인재경영실', GROUP_OWNER: '그룹 경영진', AFFILIATE_MANAGER: '그룹사 HR' };
const MANAGER_KW_ = ['대표', 'CEO', '임원', '본부장', '실장', '팀장', '지점장', '센터장', '부문장'];

/* =========================================================
 * 1. 최초 설정 — 편집기에서 한 번 실행
 * ========================================================= */

/** 시트 탭을 만들고 머리글을 넣습니다. 여러 번 실행해도 안전합니다. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else {
      ensureHeader_(name);
    }
    // 사번·생년월일이 숫자로 바뀌어 앞자리 0이 사라지지 않도록 전체를 텍스트 형식으로
    sh.getRange(1, 1, sh.getMaxRows(), SHEETS[name].length).setNumberFormat('@');
  });
  const def = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  Logger.log('시트 준비 완료. 스프레드시트 메뉴 [진단 플랫폼 → 관리자 비밀번호 설정]에서 관리자 비밀번호를 정해 주세요.');
}

/** 스프레드시트 상단에 '진단 플랫폼' 메뉴를 만듭니다. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SSI Survey')
    .addItem('총괄관리자 설정·비밀번호 재설정 링크', 'promptMasterSetup')
    .addItem('자동 백업·독려 켜기', 'installBackupTrigger')
    .addItem('지금 백업하기', 'dailyBackup')
    .addItem('시트 초기 설정(setup)', 'setup')
    .addToUi();
}

/**
 * 총괄관리자 계정 만들기·복구 — 스프레드시트 메뉴 [SSI Survey → 총괄관리자 설정·비밀번호 재설정 링크].
 * 이메일(또는 계정 ID)과 이름을 넣으면 인재경영실 총괄관리자로 지정하고, 본인이 비밀번호를 정하는 1회용 링크(24시간)를 보여 줍니다.
 * 비밀번호를 잊었을 때도 같은 메뉴로 새 링크를 받습니다. 기존 비밀번호는 링크를 쓰는 순간 바뀝니다.
 */
function promptMasterSetup() {
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('총괄관리자 설정', '로그인에 쓸 이메일 또는 계정 ID를 입력해 주세요.', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const b = ui.prompt('총괄관리자 설정', '이름을 입력해 주세요.', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  let link;
  try { link = bootstrapMaster_(a.getResponseText(), b.getResponseText()).link; }
  catch (e) { ui.alert(e.message || String(e)); return; }
  const html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:13px;line-height:1.6">' +
    '<p>아래 링크를 열어 비밀번호를 정해 주세요. 24시간 동안 한 번만 쓸 수 있습니다.</p>' +
    '<input style="width:100%;padding:6px;font-size:12px" readonly onclick="this.select()" value="' + link + '">' +
    '<p style="color:#79716B">이 창을 닫으면 링크를 다시 볼 수 없습니다. 필요하면 메뉴를 다시 실행하세요.</p></div>'
  ).setWidth(520).setHeight(180);
  ui.showModalDialog(html, '총괄관리자 비밀번호 설정 링크');
}

function bootstrapMaster_(loginId, name) {
  ensureSheet_('users'); ensureSheet_('invites');
  const id = normLogin_(loginId);
  const nm = str_(name);
  if (!nm) throw userError_('이름을 입력해 주세요.');
  const rows = readAll_('users');
  let u = rows.filter(function (r) { return r.email === id; })[0];
  if (u) {
    writeUser_(Object.assign({}, u, { name: nm, role: 'GROUP_HR', company: '', status: 'ACTIVE', isMaster: 'Y', failCount: '0', lockedUntil: '' }));
  } else {
    u = { id: Utilities.getUuid(), email: id, name: nm, role: 'GROUP_HR', company: '', status: 'ACTIVE', isMaster: 'Y', permissions: '{}', salt: '', hash: '', failCount: '0', lockedUntil: '', createdAt: now_(), lastLoginAt: '', requestedCompany: 'all' };
    writeUser_(u);
  }
  const tok = issueInvite_(u.id, 'reset', 'spreadsheet', 24);
  log_('spreadsheet', 'bootstrapMaster', id);
  return { token: tok, link: APP_URL_ + '#/invite/' + tok };
}

/* =========================================================
 * 2. 웹 요청 진입점
 * ========================================================= */

function doGet() {
  return json_({ ok: true, service: 'ssi-survey', time: now_() });
}

function doPost(e) {
  positionCache_ = null; sessionsCache_ = null; assignCache_ = null; textsCache_ = null;
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: '요청 형식이 올바르지 않습니다.' });
  }
  try {
    const fn = ROUTES[req.action];
    if (!fn) throw userError_('알 수 없는 요청입니다.');
    const data = fn(req);
    return json_({ ok: true, data: data });
  } catch (err) {
    const msg = err && err.userFacing ? err.message : '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
    if (!(err && err.userFacing)) {
      console.error(req.action, err && err.stack ? err.stack : err);
      logError_(req.action, err);
    }
    return json_({ ok: false, error: msg, code: err && err.code });
  }
}

const ROUTES = {
  // 공개
  companies: function () { return companies_(); },
  texts: function () { return textsMap_(); },
  login: login_,
  setPassword: setPassword_,
  staffLogin: staffLogin_,
  register: register_,
  checkInvite: checkInvite_,
  acceptInvite: acceptInvite_,
  // 임직원
  dashboard: function (req) { return dashboard_(auth_(req, 'user')); },
  getSession: function (req) { return getSessionForUser_(auth_(req, 'user'), req.sessionId); },
  submit: function (req) { return submit_(auth_(req, 'user'), req); },
  logout: function (req) { CacheService.getScriptCache().remove('t_' + req.token); return true; },
  consent: function (req) { return consent_(auth_(req, 'user')); },
  saveDraft: function (req) { return saveDraft_(auth_(req, 'user'), req); },
  loadDraft: function (req) { return loadDraft_(auth_(req, 'user'), req); },
  // HR 담당자 공통
  me: function (req) { return publicUser_(staff_(req)); },
  changePassword: function (req) { return changePassword_(staff_(req), req); },
  adminLoad: function (req) { return staffLoad_(staff_(req)); },
  hubStats: function (req) { return hubStats_(staff_(req)); },
  submissions: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'view'); return scopeSubs_(u, req.sessionId, submissions_(req.sessionId)); },
  // 분석(그룹사 HR 제외). Group Survey 응답은 개인 단위라 인재경영실만
  oneOnOneResults: function (req) { const u = staff_(req); needAnalysis_(u, 'oneonone'); log_(u.adminId, 'oneOnOneResults', req.sessionId); return oneOnOneRows_(req.sessionId); },
  exportResults: function (req) { const u = staff_(req); needAnalysis_(u, 'group'); log_(u.adminId, 'exportResults', req.sessionId); return resultsFor_(req.sessionId); },
  listSnapshots: function (req) { needAnalysis_(staff_(req), 'group'); return listSnapshots_(); },
  getSnapshot: function (req) { const u = staff_(req); needAnalysis_(u, 'group'); log_(u.adminId, 'getSnapshot', req.id); return getSnapshot_(req.id); },
  // 운영(편집 권한)
  saveSession: function (req) { const u = staff_(req); need_(u, moduleOfSession_(req.session), 'edit'); return saveSession_(u, req.session); },
  deleteSession: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'admin'); return deleteSession_(u, req.sessionId); },
  uploadAssignments: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'edit'); return uploadAssignments_(u, req.sessionId, req.rows); },
  deleteAssignment: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'edit'); return deleteAssignment_(u, req); },
  deleteResult: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'admin'); return deleteResult_(u, req); },
  importResults: function (req) { const u = staff_(req); need_(u, 'group', 'admin'); return importResults_(u, req.sessionId, req.results); },
  saveSnapshot: function (req) { const u = staff_(req); need_(u, 'group', 'edit'); return saveSnapshot_(u, req.label, req.parts); },
  deleteSnapshot: function (req) { const u = staff_(req); need_(u, 'group', 'admin'); return deleteSnapshot_(u, req.id); },
  resetPassword: function (req) { return resetPassword_(staff_(req), req.empId); },
  sessionImpact: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'view'); return sessionImpact_(req.sessionId); },
  archiveSession: function (req) { const u = staff_(req); needSession_(u, req.sessionId, 'admin'); return archiveSession_(u, req.sessionId, !!req.archived); },
  remindMail: function (req) { const u = staff_(req); needHr_(u); needSession_(u, req.sessionId, 'edit'); return remindMail_(u, req); },
  mailQuota: function (req) { needHr_(staff_(req)); return mailQuota_(); },
  // 결과 공유본(경영진·그룹사)
  listShares: function (req) { return listShares_(staff_(req)); },
  shareResult: function (req) { const u = staff_(req); needHr_(u); need_(u, req.kind === 'oneonone' ? 'oneonone' : 'group', 'edit'); return shareResult_(u, req); },
  unshare: function (req) { const u = staff_(req); needHr_(u); return unshare_(u, req.id); },
  sharedSnapshot: function (req) { const u = staff_(req); const sh = shareFor_(u, req.id, 'group'); log_(u.adminId, 'sharedSnapshot', sh.id); return getSnapshot_(sh.snapshotId); },
  sharedOneOnOne: function (req) { const u = staff_(req); const sh = shareFor_(u, req.id, 'oneonone'); log_(u.adminId, 'sharedOneOnOne', sh.id); return sharedOneOnOne_(u, sh); },
  // 운영
  saveTexts: function (req) { const u = staff_(req); needHr_(u); needAny_(u, 'edit'); return saveTexts_(u, req.texts); },
  remindPreview: function (req) { const u = staff_(req); needHr_(u); needSession_(u, req.sessionId, 'view'); return remindStatus_(req.sessionId); },
  listActions: function (req) { return listActions_(staff_(req), req.sessionIds); },
  saveAction: function (req) { return saveAction_(staff_(req), req.item); },
  deleteAction: function (req) { return deleteAction_(staff_(req), req.id); },
  listLog: function (req) { needHr_(staff_(req)); return listLog_(req); },
  listErrors: function (req) { needHr_(staff_(req)); return listErrors_(); },
  listCompanies: function (req) { staff_(req); return companyRows_(); },
  saveCompanies: function (req) { return saveCompanies_(needMaster_(staff_(req)), req.companies); },
  purgePreview: function (req) { needMaster_(staff_(req)); return purge_(null, req.years, true); },
  purgeOld: function (req) { const u = needMaster_(staff_(req)); if (req.confirmText !== '파기') throw userError_("확인 문구 '파기'를 정확히 입력해 주세요."); return purge_(u, req.years, false); },
  cleanDemo: function (req) { const u = needMaster_(staff_(req)); if (req.confirmText !== '예시 정리') throw userError_("확인 문구 '예시 정리'를 정확히 입력해 주세요."); return cleanDemo_(u); },
  // 계정·권한(조회는 인재경영실, 변경은 총괄관리자)
  listUsers: function (req) { const u = staff_(req); needHr_(u); return listUsers_(); },
  saveUser: function (req) { return saveUser_(needMaster_(staff_(req)), req.user); },
  deleteUser: function (req) { return deleteUser_(needMaster_(staff_(req)), req.userId); },
  issueReset: function (req) { return issueReset_(needMaster_(staff_(req)), req.userId); },
  resetAll: function (req) { return resetAll_(needMaster_(staff_(req)), req.confirmText); },
};

/* =========================================================
 * 3. 로그인 · 비밀번호
 * ========================================================= */

function login_(req) {
  const company = str_(req.company);
  const empIdRaw = str_(req.empId);
  const secret = str_(req.secret);
  if (!empIdRaw || !secret) throw userError_('사번과 비밀번호(또는 생년월일)를 입력해 주세요.');

  if (!company) throw userError_('그룹사를 선택해 주세요.');
  const empId = empIdRaw.toUpperCase();
  const mine = assignments_().filter(function (r) { return normId_(r['사번']) === empId; });
  if (!mine.length) throw userError_('등록되지 않은 사번입니다. 소속 그룹사 HR 담당자에게 문의해 주세요.');
  const myCompany = mine[0]['그룹사명'] || '상상인';
  if (myCompany !== company) throw userError_('선택한 그룹사와 사번 정보가 일치하지 않습니다.');
  const profile = { empId: empId, name: mine[0]['이름'], company: myCompany };

  const accRows = readAll_('accounts');
  const accIdx = accRows.findIndex(function (r) { return normId_(r['사번']) === empId; });
  const acc = accIdx >= 0 ? accRows[accIdx] : null;

  if (acc && acc.hash) {
    checkLock_(acc);
    if (hashSecret_(secret, acc.salt) !== acc.hash) {
      bumpFail_('accounts', accIdx, acc);
      throw userError_('비밀번호가 일치하지 않습니다. 비밀번호를 잊으셨다면 인재경영실에 초기화를 요청해 주세요.');
    }
    clearFail_('accounts', accIdx);
    return { status: 'ok', role: 'user', profile: profile, consented: !!acc.consentAt, token: issueToken_({ role: 'user', empId: empId, name: profile.name, company: myCompany }) };
  }

  // 최초 로그인: 생년월일 확인
  const births = mine.map(function (r) { return normBirth_(r['생년월일']); }).filter(String);
  if (!births.length) throw userError_('생년월일 정보가 등록되어 있지 않습니다. 인재경영실에 문의해 주세요.');
  if (births.indexOf(normBirth_(secret)) < 0) {
    // 최초 로그인 실패도 잠금 대상으로 집계
    if (acc) { checkLock_(acc); bumpFail_('accounts', accIdx, acc); }
    else sheet_('accounts').appendRow([empId, '', '', now_(), '1', '']);
    throw userError_('생년월일이 일치하지 않습니다. 최초 로그인은 생년월일 6자리(예: 900115)를 입력해 주세요.');
  }
  const setupToken = Utilities.getUuid();
  CacheService.getScriptCache().put('s_' + setupToken, JSON.stringify({ empId: empId, birth: normBirth_(secret), profile: profile }), 900);
  return { status: 'needPassword', setupToken: setupToken, profile: profile };
}

function setPassword_(req) {
  const raw = CacheService.getScriptCache().get('s_' + str_(req.setupToken));
  if (!raw) throw userError_('비밀번호 설정 시간이 지났습니다. 처음부터 다시 로그인해 주세요.');
  const s = JSON.parse(raw);
  const pw = str_(req.password);
  validatePassword_(pw, s.birth);
  if (!req.consent) throw userError_('개인정보 수집·이용 안내를 확인하고 동의해 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureHeader_('accounts');
    const salt = Utilities.getUuid();
    const row = [s.empId, salt, hashSecret_(pw, salt), now_(), '0', '', now_()];
    const rows = readAll_('accounts');
    const idx = rows.findIndex(function (r) { return normId_(r['사번']) === s.empId; });
    if (idx >= 0 && rows[idx].hash) throw userError_('이미 비밀번호가 설정되어 있습니다. 다시 로그인해 주세요.');
    if (idx >= 0) sheet_('accounts').getRange(idx + 2, 1, 1, row.length).setValues([row]);
    else sheet_('accounts').appendRow(row);
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('s_' + req.setupToken);
  return { status: 'ok', role: 'user', profile: s.profile, consented: true, token: issueToken_({ role: 'user', empId: s.empId, name: s.profile.name, company: s.profile.company }) };
}

/** 이미 비밀번호가 있는 임직원의 개인정보 동의(도입 전 가입자) */
function consent_(user) {
  ensureHeader_('accounts');
  const rows = readAll_('accounts');
  const idx = rows.findIndex(function (r) { return normId_(r['사번']) === user.empId; });
  if (idx < 0) throw userError_('계정을 찾을 수 없습니다. 다시 로그인해 주세요.');
  sheet_('accounts').getRange(idx + 2, SHEETS.accounts.indexOf('consentAt') + 1).setValue(now_());
  return true;
}

function validatePassword_(pw, birth) {
  if (pw.length < 8) throw userError_('비밀번호는 8자 이상으로 정해 주세요.');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw userError_('비밀번호에는 영문과 숫자를 함께 넣어 주세요.');
  if (birth && pw.indexOf(birth) >= 0) throw userError_('비밀번호에 생년월일을 넣을 수 없습니다.');
}

/** 임직원 비밀번호 초기화: 인재경영실(편집 이상) 또는 그룹사 HR(자사 사번만) */
function resetPassword_(admin, empId) {
  const id = normId_(empId);
  if (admin.role === 'AFFILIATE_MANAGER') {
    const own = assignments_().some(function (r) { return normId_(r['사번']) === id && r['그룹사명'] === admin.company; });
    if (!own) throw userError_('자사(' + admin.company + ') 명단에 있는 사번만 초기화할 수 있습니다.');
  } else {
    needHr_(admin); needAny_(admin, 'edit');
  }
  const rows = readAll_('accounts');
  const idx = rows.findIndex(function (r) { return normId_(r['사번']) === id; });
  if (idx < 0) throw userError_('비밀번호를 설정한 기록이 없는 사번입니다.');
  sheet_('accounts').deleteRow(idx + 2);
  log_(admin.adminId, 'resetPassword', id);
  return true;
}

/* =========================================================
 * 4. 임직원 기능
 * ========================================================= */

function dashboard_(user) {
  const today = today_();
  const mine = assignments_().filter(function (r) { return normId_(r['사번']) === user.empId; });
  const subs = readCols_('results', ['sessionId', 'empId', 'targetEmpId', 'relation']).filter(function (r) { return r.empId === user.empId; });
  ensureSheet_('participation');
  const joined = readAll_('participation').filter(function (r) { return normId_(r['사번']) === user.empId; }).map(function (r) { return r.sessionId; });
  return listSessions_()
    .filter(function (s) { return !s.archived && s.startDate <= today && s.endDate >= today; })
    .map(function (s) {
      const meta = sessionMeta_(s);
      const rows = mine.filter(function (r) { return r.sessionId === s.id; });
      if (!rows.length) return null;
      if (s.surveyType === '다면') {
        const targets = rows.filter(function (r) { return r['진단 구분'] === '다면'; }).map(function (r) {
          return {
            empId: normId_(r['피진단자 사번']),
            name: r['피진단자 성명'],
            relation: r['피진단자와의 관계'],
            position: positionOf_(r['피진단자 사번']),
            submitted: subs.some(function (x) { return x.sessionId === s.id && x.targetEmpId === normId_(r['피진단자 사번']) && x.relation === r['피진단자와의 관계']; }),
          };
        });
        return targets.length ? { session: meta, targets: targets } : null;
      }
      if (s.type === OO_TYPE_) return { session: meta, general: { submitted: joined.indexOf(s.id) >= 0 } };
      return { session: meta, general: { submitted: subs.some(function (x) { return x.sessionId === s.id && !x.targetEmpId; }) } };
    })
    .filter(Boolean);
}

function getSessionForUser_(user, sessionId) {
  const s = findSession_(sessionId);
  const today = today_();
  if (!s || s.archived || s.startDate > today || s.endDate < today) throw userError_('현재 참여할 수 없는 진단입니다. 응답 기간이 끝났거나 회차가 정리되었습니다.');
  const assigned = assignments_().some(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; });
  if (!assigned) throw userError_('본 진단의 진단 대상자(배정)가 아닙니다.');
  if (!s.questions || !s.questions.length) throw userError_('선택하신 진단 세션에 등록된 문항이 없습니다. 관리자에게 문의하여 문항을 업로드해 주세요.');
  return s;
}

/** 문항 검사 — 미응답 자동 채움 없음. 선택 문항(optional)만 비워 둘 수 있음 */
function cleanAnswers_(s, answers) {
  const clean = {};
  for (let i = 0; i < s.questions.length; i++) {
    const q = s.questions[i];
    const v = answers[q.id];
    const empty = v === undefined || v === null || (Array.isArray(v) ? !v.length : String(v).trim() === '');
    if (empty) {
      if (q.optional) continue;
      throw userError_('진단 제출을 위해서는 모든 문항에 응답해야 합니다.\n아직 답변하지 않은 문항이 있습니다. 모두 응답한 후 다시 시도해 주세요.');
    }
    if (q.type === 'score') {
      const n = Number(v);
      if (!(n >= 1 && n <= 6 && Math.floor(n) === n)) throw userError_('점수 응답 값이 올바르지 않습니다.');
      clean[q.id] = n;
    } else if (q.type === 'choice') {
      if ((q.options || []).indexOf(String(v)) < 0) throw userError_('선택형 응답 값이 올바르지 않습니다.');
      clean[q.id] = String(v);
    } else if (q.type === 'multi') {
      const arr = (Array.isArray(v) ? v : [v]).map(String);
      if (arr.some(function (x) { return (q.options || []).indexOf(x) < 0; })) throw userError_('선택형 응답 값이 올바르지 않습니다.');
      clean[q.id] = arr.filter(function (x, k) { return arr.indexOf(x) === k; });
    } else {
      clean[q.id] = String(v).slice(0, Number(q.maxLength) || 500);
    }
  }
  return clean;
}

function isManager_(title) {
  const t = str_(title);
  return MANAGER_KW_.some(function (k) { return t.indexOf(k) >= 0; });
}

/** 입사일 → 근속 구간(Q5를 묻지 않고 명단으로 계산) */
function tenureBand_(hire) {
  const m = str_(hire).match(/(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})?/);
  if (!m) return '미기재';
  const y = (Date.now() - new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3] || 1)).getTime()) / (365.25 * 86400000);
  if (!(y >= 0)) return '미기재';
  return y < 1 ? '1년 미만' : y < 3 ? '1~3년' : y < 5 ? '3~5년' : y < 10 ? '5~10년' : '10년 이상';
}

/**
 * SSI 1on1 제출 — 1on1 방안 p.4 '완전 익명' 반영.
 * 응답(oneonone)에는 사번·이름 없이 소속·직위·직책·근속 구간만, 참여 기록(participation)에는 사번만 남긴다.
 * 두 시트 모두 날짜만 기록하고, 응답 행은 임의 위치에 넣어 행 순서로도 연결되지 않게 한다.
 */
function submitOneOnOne_(user, s, req) {
  const row = assignments_().filter(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; })[0];
  if (!row) throw userError_('본 진단의 진단 대상자(배정)가 아닙니다.');
  const clean = cleanAnswers_(s, req.answers || {});
  ensureSheet_('oneonone'); ensureSheet_('participation');
  const date = today_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw userError_('지금 제출이 몰려 잠시 처리하지 못했습니다. 응답은 그대로 남아 있으니 잠시 후 다시 [제출]을 눌러 주세요.');
  try {
    const done = readAll_('participation').some(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; });
    if (done) throw userError_('이미 제출이 완료된 진단입니다.');
    const vals = [Utilities.getUuid(), date, s.id, str_(row['그룹사명']), str_(row['본부(실)']), str_(row['팀']), str_(row['직위']), str_(row['직책']),
      isManager_(row['직책']) ? 'Y' : 'N', tenureBand_(row['입사일']), JSON.stringify(clean)];
    const sh = sheet_('oneonone');
    const last = sh.getLastRow();
    const at = last <= 1 ? 2 : 2 + Math.floor(Math.random() * last);
    if (at > last) sh.appendRow(vals);
    else { sh.insertRowBefore(at); sh.getRange(at, 1, 1, vals.length).setNumberFormat('@').setValues([vals]); }
    sheet_('participation').appendRow([s.id, user.empId, date]);
  } finally {
    lock.releaseLock();
  }
  return { submitted: true };
}

function submit_(user, req) {
  const s = getSessionForUser_(user, req.sessionId);
  if (s.type === OO_TYPE_) return submitOneOnOne_(user, s, req);
  const answers = req.answers || {};
  const isMulti = s.surveyType === '다면';
  const targetEmpId = isMulti ? normId_(req.targetEmpId) : '';
  const relation = isMulti ? str_(req.relation) : '';

  // 배정 확인
  const myRows = assignments_().filter(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; });
  const row = isMulti
    ? myRows.filter(function (r) { return normId_(r['피진단자 사번']) === targetEmpId && r['피진단자와의 관계'] === relation; })[0]
    : myRows[0];
  if (!row) throw userError_('본 진단의 진단 대상자(배정)가 아닙니다.');

  // 문항 검증 — 미응답 자동 채움 없음
  const clean = cleanAnswers_(s, answers);

  const resultId = isMulti ? [s.id, user.empId, targetEmpId, relation].join('_') : [s.id, user.empId].join('_');
  const info = {};
  SHEETS.assignments.forEach(function (k) {
    if (['sessionId', '생년월일'].indexOf(k) >= 0) return;
    if (!isMulti && ['피진단자와의 관계', '피진단자 성명', '피진단자 사번'].indexOf(k) >= 0) return;
    if (row[k] !== '') info[k] = row[k];
  });
  info['진단 구분'] = isMulti ? '다면' : '일반';

  // 응답 시작 시각(서약 완료 시점): 형식이 맞고 지금보다 이전일 때만 저장
  let startedAt = '';
  const st = new Date(str_(req.startedAt));
  if (!isNaN(st.getTime()) && st.getTime() <= Date.now() + 60000 && Date.now() - st.getTime() < 7 * 86400000) startedAt = st.toISOString();

  const values = [
    resultId, now_(), s.id, user.empId, row['이름'] || user.name,
    targetEmpId, isMulti ? row['피진단자 성명'] : '', relation,
    JSON.stringify(info), JSON.stringify(clean), startedAt,
  ];
  // 잠금은 중복 확인 + 행 추가에만(검사·가공은 잠금 밖에서 끝냄)
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw userError_('지금 제출이 몰려 잠시 처리하지 못했습니다. 응답은 그대로 남아 있으니 잠시 후 다시 [제출]을 눌러 주세요.');
  try {
    const exists = readColumn_('results', 'resultId').indexOf(resultId) >= 0;
    if (exists) throw userError_('이미 제출이 완료된 진단입니다.');
    sheet_('results').appendRow(values);
  } finally {
    lock.releaseLock();
  }
  deleteDraft_(s.id, user.empId, isMulti ? targetEmpId + '|' + relation : '');
  return { submitted: true };
}

/* =========================================================
 * 5. 관리자 기능
 * ========================================================= */

function saveSession_(admin, session) {
  const id = str_(session && session.id);
  if (!id) throw userError_('회차 코드를 입력해 주세요. (예: C2027)');
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(id)) throw userError_('회차 코드는 영문·숫자 2~20자로 정해 주세요. (예: C2027)');
  if (!str_(session.title)) throw userError_('진단 제목을 입력해 주세요.');
  if (str_(session.startDate) && str_(session.endDate) && str_(session.startDate) > str_(session.endDate)) throw userError_('종료일이 시작일보다 빠릅니다.');
  const prev = findSession_(id);
  // 응답이 들어온 회차는 문항·구분을 바꿀 수 없음(쌓인 응답과 분석이 어긋나지 않게)
  if (prev) {
    const n = responseCount_(id);
    const changed = JSON.stringify(prev.questions || []) !== JSON.stringify(session.questions || []) || prev.surveyType !== (session.surveyType === '다면' ? '다면' : '일반') || prev.type !== str_(session.type);
    if (n > 0 && changed) throw userError_('응답이 ' + n + '건 들어온 회차라 문항·진단 분류·구분은 바꿀 수 없습니다. 기간·제목·안내문만 수정할 수 있습니다.');
  }
  const row = [
    id, str_(session.title), str_(session.description), str_(session.guidanceText), str_(session.type),
    session.surveyType === '다면' ? '다면' : '일반', str_(session.startDate), str_(session.endDate),
    (prev && prev.createdAt) || session.createdAt || now_(), JSON.stringify(session.questions || []), JSON.stringify(session.sectionHeaders || []),
    prev && prev.archived ? 'Y' : '',
    session.autoRemind ? 'Y' : '',
  ];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureHeader_('sessions');
    const ids = readColumn_('sessions', 'id');
    const idx = ids.indexOf(id);
    if (idx >= 0) sheet_('sessions').getRange(idx + 2, 1, 1, row.length).setValues([row]);
    else sheet_('sessions').appendRow(row);
  } finally {
    lock.releaseLock();
  }
  sessionsCache_ = null;
  log_(admin.adminId, 'saveSession', id);
  return listSessions_();
}

function responseCount_(sessionId) {
  const s = findSession_(sessionId);
  if (s && s.type === OO_TYPE_) { ensureSheet_('oneonone'); return readColumn_('oneonone', 'sessionId').filter(function (x) { return x === sessionId; }).length; }
  return readColumn_('results', 'sessionId').filter(function (x) { return x === sessionId; }).length;
}

/** 삭제·보관 전에 보여 줄 영향 건수 */
function sessionImpact_(sessionId) {
  return {
    assignments: readColumn_('assignments', 'sessionId').filter(function (x) { return x === sessionId; }).length,
    responses: responseCount_(sessionId),
    shares: (ensureSheet_('shares'), readColumn_('shares', 'sessionId').filter(function (x) { return x === sessionId; }).length),
  };
}

/** 응답이 있는 회차는 지우지 않고 보관. 응답이 없으면 회차와 그 명단을 함께 지움 */
function deleteSession_(admin, sessionId) {
  const idx = readColumn_('sessions', 'id').indexOf(sessionId);
  if (idx < 0) throw userError_('해당 회차를 찾을 수 없습니다.');
  const imp = sessionImpact_(sessionId);
  if (imp.responses > 0) throw userError_('응답이 ' + imp.responses + '건 있는 회차는 지울 수 없습니다. [보관]하면 목록과 임직원 화면에서 숨겨지고 응답은 남습니다.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    sheet_('sessions').deleteRow(idx + 2);
    const sh = sheet_('assignments');
    const ids = readColumn_('assignments', 'sessionId');
    for (let i = ids.length - 1; i >= 0; i--) if (ids[i] === sessionId) sh.deleteRow(i + 2);
  } finally { lock.releaseLock(); }
  sessionsCache_ = null; assignCache_ = null;
  log_(admin.adminId, 'deleteSession', sessionId + ' / 명단 ' + imp.assignments + '건 함께 삭제');
  return listSessions_();
}

function archiveSession_(admin, sessionId, archived) {
  ensureHeader_('sessions');
  const idx = readColumn_('sessions', 'id').indexOf(sessionId);
  if (idx < 0) throw userError_('해당 회차를 찾을 수 없습니다.');
  sheet_('sessions').getRange(idx + 2, SHEETS.sessions.indexOf('archived') + 1).setValue(archived ? 'Y' : '');
  sessionsCache_ = null;
  log_(admin.adminId, archived ? 'archiveSession' : 'restoreSession', sessionId);
  return listSessions_();
}

/** 해당 세션의 기존 배정을 모두 지우고 새 명단으로 교체 */
function uploadAssignments_(admin, sessionId, rows) {
  if (!sessionId) throw userError_('업로드하기 전에 진단 키를 먼저 선택하거나 입력해 주세요.');
  if (!rows || !rows.length) throw userError_('엑셀 파일 형식이 올바르지 않거나 유효한 데이터가 없습니다.');
  const known = companies_();
  const bad = {};
  rows.forEach(function (r) { const c = str_(r['그룹사명']); if (!c || known.indexOf(c) < 0) bad[c || '(빈칸)'] = 1; });
  if (Object.keys(bad).length) throw userError_('그룹사 목록에 없는 이름이 있습니다: ' + Object.keys(bad).join(', ') + '. 오타를 고치거나, 새 그룹사면 [계정·권한 → 그룹사 목록]에 먼저 추가해 주세요.');
  ensureHeader_('assignments');
  const cols = SHEETS.assignments;
  const values = rows.map(function (r) {
    return cols.map(function (k) {
      if (k === 'sessionId') return sessionId;
      if (k === '사번' || k === '피진단자 사번') return normId_(r[k]);
      if (k === '생년월일') return normBirth_(r[k]);
      if (k === '이메일') { const m = str_(r[k]).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m) ? m : ''; }
      return str_(r[k]);
    });
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_('assignments');
    const all = sh.getDataRange().getValues();
    const keep = all.slice(1).filter(function (r) { return String(r[0]) !== sessionId; });
    const next = keep.concat(values);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).clearContent();
    if (next.length) {
      sh.getRange(2, 1, next.length, cols.length).setNumberFormat('@').setValues(next);
    }
  } finally {
    lock.releaseLock();
  }
  assignCache_ = null;
  log_(admin.adminId, 'uploadAssignments', sessionId + ' / ' + values.length + '건');
  return readAll_('assignments');
}

function deleteAssignment_(admin, req) {
  const sh = sheet_('assignments');
  const rows = readAll_('assignments');
  const id = normId_(req.empId);
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.sessionId !== req.sessionId || normId_(r['사번']) !== id) continue;
    if (req.targetEmpId && (normId_(r['피진단자 사번']) !== normId_(req.targetEmpId) || r['피진단자와의 관계'] !== req.relation)) continue;
    sh.deleteRow(i + 2);
  }
  log_(admin.adminId, 'deleteAssignment', [req.sessionId, id, req.targetEmpId || '', req.relation || ''].join('/'));
  return readAll_('assignments');
}

function submissions_(sessionId) {
  const s = findSession_(sessionId);
  if (s && s.type === OO_TYPE_) {
    ensureSheet_('participation');
    return readAll_('participation').filter(function (r) { return r.sessionId === sessionId; }).map(function (r) { return { empId: normId_(r['사번']), timestamp: r.date }; });
  }
  return readCols_('results', ['sessionId', 'empId', 'targetEmpId', 'relation', 'timestamp'])
    .filter(function (r) { return r.sessionId === sessionId; })
    .map(function (r) { return { empId: r.empId, targetEmpId: r.targetEmpId || undefined, relation: r.relation || undefined, timestamp: r.timestamp }; });
}

function resultsFor_(sessionId) {
  return readAll_('results')
    .filter(function (r) { return r.sessionId === sessionId; })
    .map(function (r) {
      return {
        timestamp: r.timestamp, sessionId: r.sessionId, empId: r.empId, name: r.name,
        targetEmpId: r.targetEmpId || undefined, targetEmpName: r.targetEmpName || undefined, relation: r.relation || undefined,
        employeeInfo: parse_(r.employeeInfo, {}), answers: parse_(r.answers, {}),
        startedAt: r.startedAt || undefined,
      };
    });
}

/**
 * 지난 진단 결과 가져오기('26 예전 플랫폼 등). 화면에서 변환한 응답을 한 번에 최대 500건씩 받는다.
 * 같은 응답(세션·사번·피진단자·관계)이 이미 있으면 건너뛴다. 문항 값은 세션 문항 기준으로 다시 검사한다.
 */
function importResults_(admin, sessionId, results) {
  const s = findSession_(sessionId);
  if (!s) throw userError_('가져올 진단 세션을 먼저 만들어 주세요.');
  if (!Array.isArray(results) || !results.length) throw userError_('가져올 응답이 없습니다.');
  if (results.length > 500) throw userError_('한 번에 500건까지 가져올 수 있습니다.');
  const isMulti = s.surveyType === '다면';
  const infoKeys = SHEETS.assignments.filter(function (k) { return ['sessionId', '생년월일', '피진단자와의 관계', '피진단자 성명', '피진단자 사번'].indexOf(k) < 0; });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let added = 0, skipped = 0;
  try {
    ensureHeader_('results');
    const seen = {};
    readColumn_('results', 'resultId').forEach(function (id) { seen[id] = true; });
    const rows = [];
    results.forEach(function (r) {
      const empId = normId_(r && r.empId);
      const target = normId_(r && r.targetEmpId);
      const relation = str_(r && r.relation);
      if (!empId || (isMulti && (!target || RELATIONS_.indexOf(relation) < 0))) { skipped++; return; }
      const resultId = isMulti ? [s.id, empId, target, relation].join('_') : [s.id, empId].join('_');
      if (seen[resultId]) { skipped++; return; }
      seen[resultId] = true;
      const clean = {};
      const ans = (r && r.answers) || {};
      s.questions.forEach(function (q) {
        const v = ans[q.id];
        if (v === undefined || v === null || String(v).trim() === '') return;
        if (q.type === 'score') { const n = Number(v); if (n >= 1 && n <= 6 && Math.floor(n) === n) clean[q.id] = n; }
        else clean[q.id] = String(v).slice(0, 500);
      });
      const info = {};
      const src = (r && r.employeeInfo) || {};
      infoKeys.forEach(function (k) { if (str_(src[k])) info[k] = str_(src[k]); });
      info['진단 구분'] = isMulti ? '다면' : '일반';
      const ts = new Date(str_(r && r.timestamp));
      rows.push([
        resultId, isNaN(ts.getTime()) ? now_() : ts.toISOString(), s.id, empId, str_(r && r.name),
        isMulti ? target : '', isMulti ? str_(r && r.targetEmpName) : '', isMulti ? relation : '',
        JSON.stringify(info), JSON.stringify(clean), '',
      ]);
    });
    if (rows.length) {
      const sh = sheet_('results');
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, SHEETS.results.length).setNumberFormat('@').setValues(rows);
    }
    added = rows.length;
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'importResults', sessionId + ' / ' + added + '건 추가, ' + skipped + '건 건너뜀');
  return { added: added, skipped: skipped };
}

/* ---------- 분석 스냅샷: 분석 결과(JSON)를 조각으로 나눠 저장, 보고 시점 값 고정 ---------- */
function snapSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('snapshots');
  if (!sh) {
    sh = ss.insertSheet('snapshots');
    sh.getRange(1, 1, 1, SHEETS.snapshots.length).setValues([SHEETS.snapshots]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function saveSnapshot_(admin, label, parts) {
  if (!str_(label)) throw userError_('스냅샷 이름을 입력해 주세요.');
  if (!Array.isArray(parts) || !parts.length || parts.length > 80) throw userError_('스냅샷 크기가 올바르지 않습니다.');
  parts.forEach(function (x) { if (typeof x !== 'string' || x.length > 45000) throw userError_('스냅샷 조각 크기가 올바르지 않습니다.'); });
  const id = 'SNAP' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHHmmss');
  const at = now_();
  const rows = parts.map(function (x, i) { return [id, at, admin.adminId, str_(label).slice(0, 100), i, x]; });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = snapSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, SHEETS.snapshots.length).setNumberFormat('@').setValues(rows);
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'saveSnapshot', id + ' ' + label);
  return listSnapshots_();
}

function listSnapshots_() {
  snapSheet_();
  const m = {};
  readAll_('snapshots').forEach(function (r) {
    if (!m[r.id]) m[r.id] = { id: r.id, createdAt: r.createdAt, adminId: r.adminId, label: r.label, size: 0 };
    m[r.id].size += String(r.data).length;
  });
  return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.id < b.id ? 1 : -1; });
}

function getSnapshot_(id) {
  snapSheet_();
  const rows = readAll_('snapshots').filter(function (r) { return r.id === id; });
  if (!rows.length) throw userError_('스냅샷을 찾을 수 없습니다.');
  rows.sort(function (a, b) { return Number(a.part) - Number(b.part); });
  return rows.map(function (r) { return r.data; }).join('');
}

function deleteSnapshot_(admin, id) {
  const sh = snapSheet_();
  const ids = readColumn_('snapshots', 'id');
  for (let i = ids.length - 1; i >= 0; i--) if (ids[i] === id) sh.deleteRow(i + 2);
  log_(admin.adminId, 'deleteSnapshot', id);
  return listSnapshots_();
}

/* ---------- SSI 1on1 · 허브 · 그룹사 담당자 ---------- */
function ensureSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), SHEETS[name].length).setNumberFormat('@'); // 사번 앞자리 0 보존
  }
  return sh;
}

/** 1on1 응답(사번 없음). 화면에서 5명 이상 단위로만 묶어 보여 준다 */
function oneOnOneRows_(sessionId) {
  ensureSheet_('oneonone');
  return readAll_('oneonone').filter(function (r) { return r.sessionId === sessionId; }).map(function (r) {
    return { date: r.date, 그룹사명: r['그룹사명'], '본부(실)': r['본부(실)'], 팀: r['팀'], 직위: r['직위'], 직책: r['직책'], 직책자: r['직책자'], 근속: r['근속'], answers: parse_(r.answers, {}) };
  });
}

/** 허브 첫 화면: 진단별 대상 인원(또는 배정 건수)·응답 수 */
function hubStats_(u) {
  ensureSheet_('participation');
  const co = u.role === 'AFFILIATE_MANAGER' ? u.company : '';
  const asg = readAll_('assignments').filter(function (r) { return !co || r['그룹사명'] === co; });
  const ids = {}; asg.forEach(function (r) { ids[r.sessionId + '|' + normId_(r['사번'])] = 1; });
  const mine = function (sid, emp) { return !co || ids[sid + '|' + normId_(emp)]; };
  const res = readAll_('results').filter(function (r) { return mine(r.sessionId, r.empId); });
  const par = readAll_('participation').filter(function (r) { return mine(r.sessionId, r['사번']); });
  return visibleSessions_(u).map(function (s) {
    const rows = asg.filter(function (r) { return r.sessionId === s.id; });
    let assigned, done;
    if (s.type === OO_TYPE_) {
      const ids = {}; rows.forEach(function (r) { ids[normId_(r['사번'])] = 1; });
      assigned = Object.keys(ids).length;
      done = par.filter(function (r) { return r.sessionId === s.id; }).length;
    } else if (s.surveyType === '다면') {
      assigned = rows.filter(function (r) { return r['진단 구분'] === '다면'; }).length;
      done = res.filter(function (r) { return r.sessionId === s.id; }).length;
    } else {
      const ids2 = {}; rows.forEach(function (r) { ids2[normId_(r['사번'])] = 1; });
      assigned = Object.keys(ids2).length;
      done = res.filter(function (r) { return r.sessionId === s.id; }).length;
    }
    return { sessionId: s.id, assigned: assigned, done: done };
  });
}


/* ---------- HR 담당자 계정 · 권한 (HR 플랫폼과 같은 방식) ---------- */
function normLogin_(v) {
  const id = str_(v).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id) && !/^[a-z0-9._-]{3,40}$/.test(id)) throw userError_('이메일 또는 계정 ID(영문 소문자·숫자 3자 이상)를 입력해 주세요.');
  return id;
}

function validateStaffPassword_(pw, loginId) {
  if (pw.length < 12) throw userError_('비밀번호는 12자 이상으로 정해 주세요.');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw userError_('비밀번호에는 영문과 숫자를 함께 넣어 주세요.');
  const local = String(loginId || '').split('@')[0];
  if (local.length >= 4 && pw.toLowerCase().indexOf(local) >= 0) throw userError_('비밀번호에 계정 ID를 넣을 수 없습니다.');
}

function parsePerms_(v) { const p = parse_(v, {}); return p && typeof p === 'object' ? p : {}; }

function accessOf_(u, users) {
  const preset = ROLE_PRESETS_[u.role] || {};
  const perms = parsePerms_(u.permissions);
  const max = ROLE_MAX_[u.role] || 'none';
  const out = {};
  MODULES_.forEach(function (m) {
    let lv = LEVEL_RANK_[perms[m]] !== undefined ? perms[m] : (preset[m] || 'none');
    if (LEVEL_RANK_[lv] > LEVEL_RANK_[max]) lv = max;
    out[m] = lv;
  });
  const masters = (users || readAll_('users')).filter(function (r) { return r.isMaster === 'Y' && r.role === 'GROUP_HR' && r.status === 'ACTIVE'; });
  out.master = u.role === 'GROUP_HR' && u.status === 'ACTIVE' && (u.isMaster === 'Y' || !masters.length);
  return out;
}

function publicUser_(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, roleLabel: ROLE_LABEL_[u.role] || '', company: u.company || '', status: u.status,
    isMaster: u.isMaster === 'Y', permissions: parsePerms_(u.permissions), access: u.access || accessOf_(u), createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || '',
    requestedCompany: u.requestedCompany || '', hasPassword: !!u.hash };
}

function writeUser_(u) {
  ensureSheet_('users'); ensureHeader_('users');
  const cols = SHEETS.users;
  const row = cols.map(function (c) { return u[c] === undefined || u[c] === null ? '' : String(u[c]); });
  const rows = readAll_('users');
  const idx = rows.findIndex(function (r) { return r.id === u.id; });
  const sh = sheet_('users');
  if (idx >= 0) sh.getRange(idx + 2, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
  else sh.appendRow(row);
}

function tokenHash_(t) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'inv|' + t, Utilities.Charset.UTF_8));
}

function issueInvite_(userId, kind, by, hours) {
  ensureSheet_('invites');
  const tok = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 48);
  // 같은 계정의 쓰지 않은 이전 링크는 무효화(새 링크 하나만 유효)
  const sh = sheet_('invites');
  readAll_('invites').forEach(function (r, i) { if (r.userId === userId && !r.usedAt) sh.getRange(i + 2, SHEETS.invites.indexOf('usedAt') + 1).setValue('revoked ' + now_()); });
  sheet_('invites').appendRow([tokenHash_(tok), userId, kind, new Date(Date.now() + hours * 3600000).toISOString(), '', by, now_()]);
  return tok;
}

function findInvite_(token) {
  ensureSheet_('invites');
  const h = tokenHash_(str_(token));
  const rows = readAll_('invites');
  const idx = rows.findIndex(function (r) { return r.tokenHash === h; });
  if (idx < 0 || rows[idx].usedAt || new Date(rows[idx].expiresAt).getTime() < Date.now()) throw userError_('링크가 만료되었거나 이미 사용되었습니다. 인재경영실에 새 링크를 요청해 주세요.');
  const u = readAll_('users').filter(function (r) { return r.id === rows[idx].userId; })[0];
  if (!u || u.status === 'BLOCKED') throw userError_('사용할 수 없는 계정입니다. 인재경영실에 문의해 주세요.');
  return { idx: idx, row: rows[idx], user: u };
}

function staffSession_(u) {
  u.lastLoginAt = now_();
  u.failCount = '0'; u.lockedUntil = '';
  writeUser_(u);
  log_(u.email, 'staffLogin', '');
  const users = readAll_('users');
  const pub = publicUser_(Object.assign({}, u, { access: accessOf_(u, users) }));
  return { status: 'ok', role: 'staff', user: pub, token: issueToken_({ role: 'staff', userId: u.id }) };
}

function staffLogin_(req) {
  ensureSheet_('users');
  const id = str_(req.id).toLowerCase();
  const pw = String(req.password || '');
  if (!id || !pw) throw userError_('이메일(또는 계정 ID)과 비밀번호를 입력해 주세요.');
  const rows = readAll_('users');
  const idx = rows.findIndex(function (r) { return r.email === id; });
  const bad = '이메일(계정 ID) 또는 비밀번호가 일치하지 않습니다.';
  if (idx < 0) throw userError_(bad);
  const u = rows[idx];
  checkLock_(u);
  if (!u.hash || hashSecret_(pw, u.salt) !== u.hash) { bumpFail_('users', idx, u); throw userError_(bad); }
  if (u.status === 'PENDING') throw userError_('가입 신청을 검토하고 있습니다. 인재경영실 승인 후 로그인할 수 있습니다.');
  if (u.status !== 'ACTIVE') throw userError_('사용이 중지된 계정입니다. 인재경영실에 문의해 주세요.');
  return staffSession_(u);
}

function register_(req) {
  ensureSheet_('users');
  const id = normLogin_(req.email);
  if (!/@/.test(id)) throw userError_('회사 이메일을 입력해 주세요.');
  const name = str_(req.name);
  if (!name) throw userError_('성명을 입력해 주세요.');
  const reqCo = str_(req.requestedCompany);
  if (!reqCo) throw userError_('역할·소속을 선택해 주세요.');
  if (reqCo !== 'all' && reqCo !== 'owner' && companies_().indexOf(reqCo) < 0) throw userError_('소속을 목록에서 골라 주세요.');
  const pw = String(req.password || '');
  validateStaffPassword_(pw, id);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (readAll_('users').some(function (r) { return r.email === id; })) throw userError_('이미 가입 신청했거나 등록된 이메일입니다. 인재경영실에 문의해 주세요.');
    const salt = Utilities.getUuid();
    writeUser_({ id: Utilities.getUuid(), email: id, name: name, role: '', company: '', status: 'PENDING', isMaster: '', permissions: '{}',
      salt: salt, hash: hashSecret_(pw, salt), failCount: '0', lockedUntil: '', createdAt: now_(), lastLoginAt: '', requestedCompany: reqCo });
  } finally { lock.releaseLock(); }
  log_(id, 'register', reqCo);
  notifyMasters_('[SSI Survey] 가입 승인 요청: ' + name, name + '(' + id + ') 님이 ' + (reqCo === 'all' ? '인재경영실' : reqCo === 'owner' ? '그룹 경영진' : reqCo + ' HR') + '(으)로 가입을 신청했습니다.\n\n승인: ' + APP_URL_ + ' → 계정·권한 관리');
  return { registered: true };
}

function checkInvite_(req) {
  const f = findInvite_(req.token);
  return { kind: f.row.kind, name: f.user.name, email: f.user.email, company: f.user.company || '', roleLabel: ROLE_LABEL_[f.user.role] || '' };
}

function acceptInvite_(req) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const f = findInvite_(req.token);
    const pw = String(req.password || '');
    validateStaffPassword_(pw, f.user.email);
    const u = f.user;
    u.salt = Utilities.getUuid(); u.hash = hashSecret_(pw, u.salt);
    if (u.status !== 'ACTIVE') throw userError_('아직 승인되지 않은 계정입니다. 인재경영실에 문의해 주세요.');
    sheet_('invites').getRange(f.idx + 2, SHEETS.invites.indexOf('usedAt') + 1).setValue(now_());
    log_(u.email, 'acceptInvite', f.row.kind);
    return staffSession_(u);
  } finally { lock.releaseLock(); }
}

/** 요청마다 시트에서 계정 상태·권한을 다시 읽음(중지·권한 변경이 바로 반영) */
function staff_(req) {
  const p = auth_(req, 'staff');
  const users = readAll_('users');
  const u = users.filter(function (r) { return r.id === p.userId; })[0];
  if (!u || u.status !== 'ACTIVE') { const e = userError_('사용할 수 없는 계정입니다. 다시 로그인해 주세요.'); e.code = 'AUTH'; throw e; }
  u.access = accessOf_(u, users);
  u.adminId = u.email; // 작업 기록용
  return u;
}

function denied_() { const e = userError_('이 작업을 할 권한이 없습니다. 인재경영실에 권한을 요청해 주세요.'); e.code = 'FORBIDDEN'; return e; }
function need_(u, mod, level) { if (LEVEL_RANK_[u.access[mod] || 'none'] < LEVEL_RANK_[level]) throw denied_(); return u; }
function needAny_(u, level) { if (!MODULES_.some(function (m) { return LEVEL_RANK_[u.access[m]] >= LEVEL_RANK_[level]; })) throw denied_(); return u; }
function needHr_(u) { if (u.role !== 'GROUP_HR') throw denied_(); return u; }
function needMaster_(u) { if (!u.access.master) throw denied_(); return u; }
/** 분석: 그룹사 HR은 자사 참여 현황만. Group Survey는 개인 응답이 보여 인재경영실만 */
/** 원자료 분석은 인재경영실만. 경영진·그룹사는 인재경영실이 확정한 공유본(listShares)으로 봄 */
function needAnalysis_(u, mod) {
  if (u.role !== 'GROUP_HR') throw denied_();
  return need_(u, mod, 'view');
}
function moduleOfSession_(s) { return s && s.type === OO_TYPE_ ? 'oneonone' : 'group'; }
function needSession_(u, sessionId, level) {
  const s = findSession_(sessionId);
  return need_(u, s ? moduleOfSession_(s) : 'group', level);
}
function visibleSessions_(u) {
  return listSessions_().filter(function (s) { return LEVEL_RANK_[u.access[moduleOfSession_(s)]] >= 1; });
}

/** 화면 첫 자료: 볼 수 있는 진단과 명단(그룹사 HR은 자사만, 생년월일은 인재경영실 편집 권한만) */
function staffLoad_(u) {
  const sessions = visibleSessions_(u);
  const ids = {}; sessions.forEach(function (s) { ids[s.id] = moduleOfSession_(s); });
  const co = u.role === 'AFFILIATE_MANAGER' ? u.company : '';
  const assignments = readAll_('assignments').filter(function (r) { return ids[r.sessionId] && (!co || r['그룹사명'] === co); }).map(function (r) {
    if (u.role === 'GROUP_HR' && LEVEL_RANK_[u.access[ids[r.sessionId]]] >= 2) return r;
    const o = {}; Object.keys(r).forEach(function (k) { if (k !== '생년월일') o[k] = r[k]; }); return o;
  });
  const counts = {};
  if (u.role === 'GROUP_HR') {
    readColumn_('results', 'sessionId').forEach(function (x) { counts[x] = (counts[x] || 0) + 1; });
    ensureSheet_('oneonone');
    readColumn_('oneonone', 'sessionId').forEach(function (x) { counts[x] = (counts[x] || 0) + 1; });
  }
  const list = (u.role === 'GROUP_HR' ? sessions : sessions.map(sessionMeta_)).map(function (s) { return Object.assign({}, s, { responses: counts[s.id] || 0 }); });
  return { me: publicUser_(u), sessions: list, assignments: assignments, errors24h: u.role === 'GROUP_HR' ? recentErrors_() : 0 };
}

function scopeSubs_(u, sessionId, list) {
  if (u.role !== 'AFFILIATE_MANAGER') return list;
  const mine = {};
  readAll_('assignments').forEach(function (r) { if (r.sessionId === sessionId && r['그룹사명'] === u.company) mine[normId_(r['사번'])] = 1; });
  return list.filter(function (x) { return mine[x.empId]; });
}

function changePassword_(u, req) {
  if (!u.hash || hashSecret_(String(req.current || ''), u.salt) !== u.hash) throw userError_('현재 비밀번호가 일치하지 않습니다.');
  const pw = String(req.next || '');
  validateStaffPassword_(pw, u.email);
  if (pw === String(req.current)) throw userError_('새 비밀번호는 지금 비밀번호와 달라야 합니다.');
  u.salt = Utilities.getUuid(); u.hash = hashSecret_(pw, u.salt);
  delete u.access; delete u.adminId;
  writeUser_(u);
  log_(u.email, 'changePassword', '');
  return true;
}

function listUsers_() {
  ensureSheet_('users');
  const users = readAll_('users');
  return users.map(function (u) { return publicUser_(Object.assign({}, u, { access: accessOf_(u, users) })); })
    .sort(function (a, b) { return (a.status === 'PENDING' ? 0 : 1) - (b.status === 'PENDING' ? 0 : 1) || String(a.name).localeCompare(String(b.name), 'ko'); });
}

/** 총괄관리자: 승인·역할·소속·기능별 권한·상태·총괄 지정 */
function saveUser_(admin, input) {
  const users = readAll_('users');
  const u = users.filter(function (r) { return r.id === str_(input && input.id); })[0];
  if (!u) throw userError_('계정을 찾을 수 없습니다.');
  const role = str_(input.role);
  if (!ROLE_PRESETS_[role]) throw userError_('역할을 골라 주세요.');
  const company = role === 'AFFILIATE_MANAGER' ? str_(input.company) : '';
  if (role === 'AFFILIATE_MANAGER' && companies_().indexOf(company) < 0) throw userError_('그룹사 HR은 소속 그룹사를 골라 주세요.');
  const status = ['ACTIVE', 'BLOCKED', 'PENDING'].indexOf(input.status) >= 0 ? input.status : u.status;
  const perms = {};
  MODULES_.forEach(function (m) { const v = input.permissions && input.permissions[m]; if (LEVEL_RANK_[v] !== undefined) perms[m] = v; });
  const isMaster = role === 'GROUP_HR' && !!input.isMaster;
  if (u.id === admin.id && (status !== 'ACTIVE' || !isMaster)) {
    const others = users.some(function (r) { return r.id !== u.id && r.isMaster === 'Y' && r.role === 'GROUP_HR' && r.status === 'ACTIVE'; });
    if (!others) throw userError_('다른 총괄관리자를 먼저 지정한 뒤 본인의 총괄 권한·상태를 바꿀 수 있습니다.');
  }
  Object.assign(u, { name: str_(input.name) || u.name, role: role, company: company, status: status, isMaster: isMaster ? 'Y' : '', permissions: JSON.stringify(perms) });
  writeUser_(u);
  log_(admin.email, 'saveUser', u.email + ' / ' + role + ' / ' + status);
  return listUsers_();
}

function deleteUser_(admin, userId) {
  if (str_(userId) === admin.id) throw userError_('본인 계정은 지울 수 없습니다.');
  const rows = readAll_('users');
  const idx = rows.findIndex(function (r) { return r.id === str_(userId); });
  if (idx < 0) throw userError_('계정을 찾을 수 없습니다.');
  sheet_('users').deleteRow(idx + 2);
  log_(admin.email, 'deleteUser', rows[idx].email);
  return listUsers_();
}

/** 비밀번호 재설정(또는 최초 설정) 1회용 링크 — 72시간. 관리자는 비밀번호를 정하거나 볼 수 없음 */
function issueReset_(admin, userId) {
  const u = readAll_('users').filter(function (r) { return r.id === str_(userId); })[0];
  if (!u) throw userError_('계정을 찾을 수 없습니다.');
  if (u.status !== 'ACTIVE') throw userError_('승인된(사용 중) 계정만 링크를 보낼 수 있습니다.');
  const tok = issueInvite_(u.id, u.hash ? 'reset' : 'invite', admin.email, 72);
  log_(admin.email, 'issueReset', u.email);
  return { token: tok, link: APP_URL_ + '#/invite/' + tok, expiresHours: 72, name: u.name, email: u.email };
}


/* ---------- 임시저장(서버) — Group Survey만. 1on1은 익명 원칙상 기기 안에만 ---------- */
function draftKey_(sessionId, empId, targetKey) { return [sessionId, empId, targetKey || ''].join('|'); }
function saveDraft_(user, req) {
  const s = findSession_(str_(req.sessionId));
  if (!s || s.type === OO_TYPE_) return false;
  const data = JSON.stringify({ answers: req.answers || {}, pledged: !!req.pledged, startedAt: str_(req.startedAt) });
  if (data.length > 40000) throw userError_('임시저장 내용이 너무 깁니다.');
  ensureSheet_('drafts');
  const key = draftKey_(s.id, user.empId, str_(req.targetKey));
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return false; // 임시저장은 다음 기회에
  try {
    const keys = readColumn_('drafts', 'key');
    const idx = keys.indexOf(key);
    const row = [key, s.id, user.empId, str_(req.targetKey), now_(), data];
    if (idx >= 0) sheet_('drafts').getRange(idx + 2, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    else sheet_('drafts').appendRow(row);
  } finally { lock.releaseLock(); }
  return { savedAt: now_() };
}
function loadDraft_(user, req) {
  ensureSheet_('drafts');
  const key = draftKey_(str_(req.sessionId), user.empId, str_(req.targetKey));
  const r = readAll_('drafts').filter(function (x) { return x.key === key; })[0];
  return r ? Object.assign({ updatedAt: r.updatedAt }, parse_(r.data, {})) : null;
}
function deleteDraft_(sessionId, empId, targetKey) {
  try {
    ensureSheet_('drafts');
    const keys = readColumn_('drafts', 'key');
    const idx = keys.indexOf(draftKey_(sessionId, empId, targetKey));
    if (idx >= 0) sheet_('drafts').deleteRow(idx + 2);
  } catch (e) { /* 임시저장 정리 실패는 제출에 영향 없음 */ }
}

/* ---------- 결과 공유본: 경영진(audience=owner) 또는 그룹사(audience=그룹사명) ---------- */
function shareResult_(admin, req) {
  const kind = req.kind === 'oneonone' ? 'oneonone' : 'group';
  const audience = str_(req.audience);
  if (audience !== 'owner' && companies_().indexOf(audience) < 0) throw userError_('공유 대상을 골라 주세요.');
  const label = str_(req.label).slice(0, 100);
  if (!label) throw userError_('공유본 이름을 입력해 주세요. 예: 2027 조직문화 진단 결과(경영진)');
  let sessionId = '', snapshotId = '';
  if (kind === 'group') {
    snapshotId = str_(req.snapshotId);
    if (!listSnapshots_().some(function (x) { return x.id === snapshotId; })) throw userError_('공유할 스냅샷을 골라 주세요. 분석 화면에서 먼저 스냅샷으로 저장합니다.');
  } else {
    sessionId = str_(req.sessionId);
    const s = findSession_(sessionId);
    if (!s || s.type !== OO_TYPE_) throw userError_('공유할 1on1 회차를 골라 주세요.');
  }
  ensureSheet_('shares');
  const id = 'SH' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
  sheet_('shares').appendRow([id, kind, sessionId, snapshotId, label, audience, now_(), admin.adminId]);
  log_(admin.adminId, 'shareResult', id + ' / ' + kind + ' / ' + audience + ' / ' + label);
  return listShares_(admin);
}
function unshare_(admin, id) {
  ensureSheet_('shares');
  const ids = readColumn_('shares', 'id');
  const idx = ids.indexOf(str_(id));
  if (idx < 0) throw userError_('공유본을 찾을 수 없습니다.');
  sheet_('shares').deleteRow(idx + 2);
  log_(admin.adminId, 'unshare', id);
  return listShares_(admin);
}
function listShares_(u) {
  ensureSheet_('shares');
  return readAll_('shares').filter(function (r) {
    if (u.role === 'GROUP_HR') return true;
    const mod = r.kind === 'oneonone' ? 'oneonone' : 'group';
    if (LEVEL_RANK_[u.access[mod] || 'none'] < 1) return false;
    return u.role === 'GROUP_OWNER' ? r.audience === 'owner' : r.audience === u.company;
  }).map(function (r) { return { id: r.id, kind: r.kind, sessionId: r.sessionId, snapshotId: r.snapshotId, label: r.label, audience: r.audience, sharedAt: r.sharedAt, sharedBy: r.sharedBy }; })
    .sort(function (a, b) { return a.sharedAt < b.sharedAt ? 1 : -1; });
}
function shareFor_(u, id, kind) {
  const sh = listShares_(u).filter(function (x) { return x.id === str_(id) && x.kind === kind; })[0];
  if (!sh) throw denied_();
  return sh;
}
/** 1on1 공유본: 그룹사 대상이면 그 회사 응답만(5명 기준은 화면에서 동일 적용) */
function sharedOneOnOne_(u, sh) {
  const rows = oneOnOneRows_(sh.sessionId);
  return sh.audience === 'owner' ? rows : rows.filter(function (r) { return r['그룹사명'] === sh.audience; });
}

/* ---------- 미참여 독려 메일(명단의 이메일 열) ---------- */
function mailQuota_() {
  try { return { remaining: MailApp.getRemainingDailyQuota() }; } catch (e) { return { remaining: 0, error: '메일 권한이 아직 없습니다. 스프레드시트 메뉴에서 한 번 승인해 주세요.' }; }
}
function remindMail_(admin, req) {
  const s = findSession_(str_(req.sessionId));
  if (!s) throw userError_('회차를 찾을 수 없습니다.');
  const co = str_(req.company);
  const list = pendingPeople_(s, co);
  const withMail = list.filter(function (x) { return x.email; });
  let quota = 0;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { throw userError_('메일 보내기 권한이 아직 없습니다. 스프레드시트에서 [SSI Survey → 지금 백업하기]를 한 번 실행해 권한을 승인해 주세요.'); }
  if (req.dryRun) return { pending: list.length, withEmail: withMail.length, quota: quota };
  if (!withMail.length) throw userError_('보낼 대상이 없습니다. 명단의 [이메일] 열을 채워 다시 올려 주세요.');
  if (withMail.length > quota) throw userError_('오늘 보낼 수 있는 메일이 ' + quota + '통 남았습니다(대상 ' + withMail.length + '명). 그룹사를 나눠 보내거나 내일 다시 보내 주세요.');
  const subject = str_(req.subject) || '[' + s.title + '] 응답 마감 전 참여 부탁드립니다';
  const body = str_(req.body);
  if (!body) throw userError_('메일 본문을 입력해 주세요.');
  withMail.forEach(function (x) {
    MailApp.sendEmail({ to: x.email, subject: fillText_(subject, s, x), body: fillText_(body, s, x), name: '상상인그룹 인재경영실' });
  });
  log_(admin.adminId, 'remindMail', s.id + (co ? ' / ' + co : '') + ' / ' + withMail.length + '통');
  return { sent: withMail.length, skipped: list.length - withMail.length };
}
function notifyMasters_(subject, body) {
  try {
    const to = readAll_('users').filter(function (r) { return r.isMaster === 'Y' && r.status === 'ACTIVE' && /@/.test(r.email); }).map(function (r) { return r.email; });
    if (to.length && MailApp.getRemainingDailyQuota() > 0) MailApp.sendEmail({ to: to.join(','), subject: subject, body: body, name: 'SSI Survey' });
  } catch (e) { /* 알림 실패는 가입 신청에 영향 없음 */ }
}

/* ---------- 작업 기록 · 오류 기록 ---------- */
function listLog_(req) {
  const sh = sheet_('log');
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const take = Math.min(n, 500);
  const q = str_(req && req.q).toLowerCase();
  return sh.getRange(sh.getLastRow() - take + 1, 1, take, 4).getValues().reverse()
    .map(function (r) { return { timestamp: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), actor: String(r[1]), action: String(r[2]), detail: String(r[3]) }; })
    .filter(function (r) { return !q || (r.actor + ' ' + r.action + ' ' + r.detail).toLowerCase().indexOf(q) >= 0; });
}
function logError_(action, err) {
  try { ensureSheet_('errors'); sheet_('errors').appendRow([now_(), String(action || ''), String((err && err.message) || err).slice(0, 500)]); } catch (e) { /* noop */ }
}
function listErrors_() {
  ensureSheet_('errors');
  return readAll_('errors').reverse().slice(0, 200);
}
function recentErrors_() {
  try {
    ensureSheet_('errors');
    const since = Date.now() - 86400000;
    return readColumn_('errors', 'timestamp').filter(function (t) { return new Date(t).getTime() >= since; }).length;
  } catch (e) { return 0; }
}

/* ---------- 보유 기간 지난 회차 파기(개인정보 안내: 종료일로부터 3년) ---------- */
function purge_(admin, years, preview) {
  const y = Math.max(1, Math.min(10, Number(years) || 3));
  const cut = Utilities.formatDate(new Date(Date.now() - y * 365.25 * 86400000), TZ, 'yyyy-MM-dd');
  const old = listSessions_().filter(function (s) { return s.endDate && s.endDate < cut; }).map(function (s) { return s.id; });
  const isOld = function (id) { return old.indexOf(id) >= 0; };
  const count = function (name) { return name === 'drafts' || name === 'oneonone' || name === 'participation' ? (ensureSheet_(name), readColumn_(name, 'sessionId').filter(isOld).length) : readColumn_(name, 'sessionId').filter(isOld).length; };
  const out = { cutoff: cut, sessions: old.slice(), assignments: count('assignments'), results: count('results'), oneonone: count('oneonone'), participation: count('participation'), accounts: 0 };
  // 남는 회차에 배정이 없는 임직원 계정(생년월일·비밀번호)도 함께
  const keepIds = {};
  assignments_().forEach(function (r) { if (!isOld(r.sessionId)) keepIds[normId_(r['사번'])] = 1; });
  const accIds = readColumn_('accounts', '사번').map(normId_);
  out.accounts = accIds.filter(function (id) { return id && !keepIds[id]; }).length;
  if (preview || !old.length) return out;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ['assignments', 'results', 'oneonone', 'participation', 'drafts'].forEach(function (name) {
      ensureSheet_(name);
      const sh = sheet_(name);
      const ids = readColumn_(name, 'sessionId');
      for (let i = ids.length - 1; i >= 0; i--) if (isOld(ids[i])) sh.deleteRow(i + 2);
    });
    const acc = sheet_('accounts');
    for (let i = accIds.length - 1; i >= 0; i--) if (accIds[i] && !keepIds[accIds[i]]) acc.deleteRow(i + 2);
    const ss = sheet_('sessions');
    const sids = readColumn_('sessions', 'id');
    for (let i = sids.length - 1; i >= 0; i--) if (isOld(sids[i])) ss.deleteRow(i + 2);
  } finally { lock.releaseLock(); }
  sessionsCache_ = null; assignCache_ = null;
  log_(admin.adminId, 'purgeOld', '기준 ' + cut + ' / 회차 ' + old.join(',') + ' / 응답 ' + out.results + ' / 1on1 ' + out.oneonone + ' / 계정 ' + out.accounts);
  return out;
}

/** 운영 직전: '27 예시 응답(사번 DM27…·이름 '(더미)')과 그 명단을 지움 */
function cleanDemo_(admin) {
  let removed = 0;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ['results', 'assignments'].forEach(function (name) {
      const sh = sheet_(name);
      const col = name === 'results' ? 'empId' : '사번';
      const ids = readColumn_(name, col);
      for (let i = ids.length - 1; i >= 0; i--) if (/^DM27/i.test(ids[i])) { sh.deleteRow(i + 2); removed++; }
    });
  } finally { lock.releaseLock(); }
  assignCache_ = null;
  log_(admin.adminId, 'cleanDemo', removed + '행');
  return { removed: removed };
}

/* ---------- 자동 백업: 스프레드시트 사본을 Drive 폴더에, 최근 30개 보관 ---------- */
function dailyBackup() {
  try { ensureRemindTrigger_(); } catch (e) { /* 권한 승인 전 */ }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER_);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER_);
  DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' 백업 ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HHmm'), folder);
  const files = [];
  const fit = folder.getFiles();
  while (fit.hasNext()) files.push(fit.next());
  files.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  files.slice(BACKUP_KEEP_).forEach(function (f) { f.setTrashed(true); });
  log_('system', 'backup', files.length > BACKUP_KEEP_ ? BACKUP_KEEP_ + '개 보관' : files.length + '개 보관');
}
function installBackupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dailyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(2).inTimezone(TZ).create();
  ensureRemindTrigger_();
  dailyBackup();
  try { SpreadsheetApp.getUi().alert('매일 밤 2시에 Drive [' + BACKUP_FOLDER_ + '] 폴더로 백업합니다(최근 ' + BACKUP_KEEP_ + '개 보관). 첫 백업을 방금 만들었습니다. 자동 독려 메일은 매일 오전 9시에 확인해 보냅니다(회차에서 켠 경우만).'); } catch (e) { /* 편집기 실행 */ }
}


/* ---------- 미참여자 · 안내 문구 채우기 ---------- */
function pendingPeople_(s, co) {
  const done = {};
  submissions_(s.id).forEach(function (x) { done[x.empId + (x.targetEmpId ? '|' + x.targetEmpId + '|' + x.relation : '')] = 1; });
  const pending = {};
  assignments_().filter(function (r) { return r.sessionId === s.id && (!co || r['그룹사명'] === co); }).forEach(function (r) {
    const id = normId_(r['사번']);
    const key = s.surveyType === '다면' && r['진단 구분'] === '다면' ? id + '|' + normId_(r['피진단자 사번']) + '|' + r['피진단자와의 관계'] : id;
    if (done[key] || (s.type === OO_TYPE_ && done[id])) return;
    if (!pending[id]) pending[id] = { email: str_(r['이메일']), name: r['이름'], n: 0 };
    pending[id].n++;
  });
  return Object.keys(pending).map(function (k) { return pending[k]; });
}
function fillText_(t, s, person) {
  const tx = textsMap_();
  const left = Math.round((Date.parse(s.endDate) - Date.parse(today_())) / 86400000);
  const dur = tx[s.type === OO_TYPE_ ? 'oo.duration' : 'group.duration'] || TEXT_DEFAULTS_[s.type === OO_TYPE_ ? 'oo.duration' : 'group.duration'];
  return String(t || '')
    .replace(/\{이름\}/g, (person && person.name) || '')
    .replace(/\{제목\}/g, s.title || '')
    .replace(/\{마감\}/g, s.endDate || '')
    .replace(/\{남은일\}/g, String(Math.max(0, left)))
    .replace(/\{소요\}/g, dur)
    .replace(/\{링크\}/g, APP_URL_);
}

/* ---------- 안내 문구 관리(texts 시트: 바꾼 것만 저장, 없으면 기본값) ---------- */
let textsCache_ = null;
function textsMap_() {
  if (textsCache_) return textsCache_;
  ensureSheet_('texts');
  const out = {};
  readAll_('texts').forEach(function (r) { if (str_(r.key)) out[r.key] = String(r.value); });
  textsCache_ = out;
  return out;
}
function saveTexts_(admin, texts) {
  if (!texts || typeof texts !== 'object') throw userError_('저장할 문구가 없습니다.');
  ensureSheet_('texts');
  const sh = sheet_('texts');
  const keys = readColumn_('texts', 'key');
  Object.keys(texts).forEach(function (k) {
    if (!/^[a-z0-9.]{3,40}$/i.test(k)) throw userError_('문구 이름이 올바르지 않습니다: ' + k);
    const v = texts[k] === null ? null : String(texts[k]).slice(0, 4000);
    const idx = keys.indexOf(k);
    if (v === null || v === '') { if (idx >= 0) { sh.deleteRow(idx + 2); keys.splice(idx, 1); } return; }
    const row = [k, v, now_(), admin.adminId];
    if (idx >= 0) sh.getRange(idx + 2, 1, 1, 4).setNumberFormat('@').setValues([row]);
    else { sh.appendRow(row); keys.push(k); }
  });
  textsCache_ = null;
  log_(admin.adminId, 'saveTexts', Object.keys(texts).join(', '));
  return textsMap_();
}

/* ---------- 자동 독려: 오픈일 · 마감 7·3·1일 전, 미참여자 중 이메일 있는 사람에게 한 번씩 ---------- */
function remindStep_(s, today) {
  const left = Math.round((Date.parse(s.endDate) - Date.parse(today)) / 86400000);
  let step = '';
  if (s.startDate === today) step = 'open';
  else if (left === 7) step = 'd7';
  else if (left === 3) step = 'd3';
  else if (left === 1) step = 'd1';
  return remindSteps_(s).some(function (x) { return x.step === step; }) ? step : '';
}
function remindStatus_(sessionId) {
  ensureSheet_('remindLog');
  const s = findSession_(sessionId);
  const log = readAll_('remindLog').filter(function (r) { return r.sessionId === sessionId; });
  const steps = remindSteps_(s).map(function (x) {
    const date = x.days === null ? s.startDate : Utilities.formatDate(new Date(Date.parse(s.endDate) - x.days * 86400000), TZ, 'yyyy-MM-dd');
    const hit = log.filter(function (r) { return r.step === x.step; })[0];
    return { step: x.step, date: date, sent: hit ? Number(hit.sent) : null };
  });
  let quota = null;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { quota = null; }
  const pend = pendingPeople_(s, '');
  return { on: !!s.autoRemind, steps: steps, pending: pend.length, withEmail: pend.filter(function (x) { return x.email; }).length, quota: quota };
}
function autoRemind() {
  positionCache_ = null; sessionsCache_ = null; assignCache_ = null; textsCache_ = null;
  const today = today_();
  ensureSheet_('remindLog');
  const sent = readAll_('remindLog');
  const tx = textsMap_();
  listSessions_().filter(function (s) { return s.autoRemind && !s.archived && s.startDate <= today && today <= s.endDate; }).forEach(function (s) {
    const step = remindStep_(s, today);
    if (!step || sent.some(function (r) { return r.sessionId === s.id && r.step === step; })) return;
    const tKey = step === 'open' ? 'remind.open' : step === 'd1' ? 'remind.last' : 'remind.mid';
    const body = tx[tKey] || TEXT_DEFAULTS_[tKey];
    const subject = tx['remind.subject'] || TEXT_DEFAULTS_['remind.subject'];
    const people = pendingPeople_(s, '').filter(function (x) { return x.email; });
    let n = 0;
    for (let i = 0; i < people.length; i++) {
      if (MailApp.getRemainingDailyQuota() < 1) break;
      MailApp.sendEmail({ to: people[i].email, subject: fillText_(subject, s, people[i]), body: fillText_(body, s, people[i]), name: '상상인그룹 인재경영실' });
      n++;
    }
    sheet_('remindLog').appendRow([s.id, step, today, String(n)]);
    log_('system', 'autoRemind', s.id + ' / ' + step + ' / ' + n + '통' + (n < people.length ? ' (한도 초과로 ' + (people.length - n) + '명 못 보냄)' : ''));
  });
}
function ensureRemindTrigger_() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'autoRemind'; });
  if (!has) ScriptApp.newTrigger('autoRemind').timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
}

/* ---------- 개선 과제: 결과를 본 뒤 조직(팀)별로 1~2개, 다음 회차에서 점수 변화와 함께 봄 ---------- */
function actionAllowed_(u, unit) {
  if (u.role === 'GROUP_HR') return LEVEL_RANK_[u.access.group] >= 2 || LEVEL_RANK_[u.access.oneonone] >= 2;
  if (u.role === 'AFFILIATE_MANAGER') return String(unit).split('|')[0] === u.company;
  return false;
}
function listActions_(u, sessionIds) {
  ensureSheet_('actions');
  const ids = Array.isArray(sessionIds) ? sessionIds.map(String) : [];
  return readAll_('actions').filter(function (r) {
    if (ids.length && ids.indexOf(r.sessionId) < 0) return false;
    if (u.role === 'AFFILIATE_MANAGER') return String(r.unit).split('|')[0] === u.company;
    return true;
  });
}
function saveAction_(u, a) {
  const unit = str_(a && a.unit), text = str_(a && a.text), sid = str_(a && a.sessionId);
  if (!sid || !findSession_(sid)) throw userError_('회차를 찾을 수 없습니다.');
  if (!unit) throw userError_('조직을 골라 주세요.');
  if (!text) throw userError_('개선 과제를 적어 주세요.');
  if (!actionAllowed_(u, unit)) throw denied_();
  ensureSheet_('actions');
  const sh = sheet_('actions');
  const ids = readColumn_('actions', 'id');
  const id = str_(a.id) || 'A' + Utilities.getUuid().slice(0, 8);
  const idx = ids.indexOf(id);
  const status = ['계획', '진행 중', '완료'].indexOf(str_(a.status)) >= 0 ? str_(a.status) : '계획';
  const prev = idx >= 0 ? readAll_('actions')[idx] : null;
  if (prev && !actionAllowed_(u, prev.unit)) throw denied_();
  const row = [id, sid, unit, str_(a.area).slice(0, 60), text.slice(0, 300), str_(a.owner).slice(0, 60), status, prev ? prev.createdAt : now_(), now_(), u.adminId];
  if (idx >= 0) sh.getRange(idx + 2, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  else sh.appendRow(row);
  log_(u.adminId, 'saveAction', sid + ' / ' + unit);
  return listActions_(u, [sid]);
}
function deleteAction_(u, id) {
  ensureSheet_('actions');
  const rows = readAll_('actions');
  const idx = rows.findIndex(function (r) { return r.id === str_(id); });
  if (idx < 0) throw userError_('개선 과제를 찾을 수 없습니다.');
  if (!actionAllowed_(u, rows[idx].unit)) throw denied_();
  sheet_('actions').deleteRow(idx + 2);
  log_(u.adminId, 'deleteAction', rows[idx].sessionId + ' / ' + rows[idx].unit);
  return listActions_(u, [rows[idx].sessionId]);
}

function deleteResult_(admin, req) {
  const id = req.targetEmpId
    ? [req.sessionId, normId_(req.empId), normId_(req.targetEmpId), req.relation].join('_')
    : [req.sessionId, normId_(req.empId)].join('_');
  const idx = readColumn_('results', 'resultId').indexOf(id);
  if (idx < 0) throw userError_('삭제할 응답을 찾을 수 없습니다.');
  sheet_('results').deleteRow(idx + 2);
  log_(admin.adminId, 'deleteResult', id);
  return submissions_(req.sessionId);
}

function resetAll_(admin, confirmText) {
  if (confirmText !== '전체 초기화') throw userError_("확인 문구 '전체 초기화'를 정확히 입력해 주세요.");
  snapSheet_();
  ensureSheet_('oneonone'); ensureSheet_('participation');
  ['drafts', 'shares'].forEach(ensureSheet_);
  ['sessions', 'assignments', 'results', 'accounts', 'snapshots', 'oneonone', 'participation', 'drafts', 'shares'].forEach(function (n) {
    const sh = sheet_(n);
    if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  });
  sessionsCache_ = null; assignCache_ = null;
  log_(admin.adminId, 'resetAll', '');
  return true;
}

/* =========================================================
 * 6. 공통 유틸
 * ========================================================= */

/** 그룹사 목록(마스터). 시트가 비어 있으면 기본 9개사로 채움. 로그인·명단 업로드·가입 신청이 이 목록만 씀 */
function companyRows_() {
  ensureSheet_('companies');
  let rows = readAll_('companies').filter(function (r) { return str_(r.name); });
  if (!rows.length) {
    const seed = DEFAULT_COMPANIES_.slice();
    readColumn_('assignments', '그룹사명').forEach(function (c) { if (c && seed.indexOf(c) < 0) seed.push(c); });
    sheet_('companies').getRange(2, 1, seed.length, 3).setNumberFormat('@').setValues(seed.map(function (c, i) { return [c, String(i + 1), 'Y']; }));
    rows = readAll_('companies');
  }
  return rows.map(function (r) { return { name: str_(r.name), order: Number(r.order) || 999, active: r.active !== 'N' }; })
    .sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name); });
}
function companies_() {
  return companyRows_().filter(function (c) { return c.active; }).map(function (c) { return c.name; });
}
function saveCompanies_(admin, list) {
  if (!Array.isArray(list) || !list.length) throw userError_('그룹사를 한 곳 이상 남겨 주세요.');
  const seen = {};
  const rows = list.map(function (c, i) {
    const n = str_(c && c.name);
    if (!n) throw userError_('그룹사 이름이 비어 있습니다.');
    if (seen[n]) throw userError_('같은 그룹사 이름이 두 번 있습니다: ' + n);
    seen[n] = 1;
    return [n, String(i + 1), c.active === false ? 'N' : 'Y'];
  });
  ensureSheet_('companies');
  const sh = sheet_('companies');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  sh.getRange(2, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  log_(admin.adminId, 'saveCompanies', rows.map(function (r) { return r[0] + (r[2] === 'N' ? '(중지)' : ''); }).join(', '));
  return companyRows_();
}

let sessionsCache_ = null, assignCache_ = null;
/** 요청 하나 안에서는 시트를 한 번만 읽음 */
function listSessions_() {
  if (!sessionsCache_) sessionsCache_ = readAll_('sessions').map(function (r) {
    return {
      id: r.id, title: r.title, description: r.description, guidanceText: r.guidanceText, type: r.type,
      surveyType: r.surveyType === '다면' ? '다면' : '일반', startDate: r.startDate, endDate: r.endDate, createdAt: r.createdAt,
      questions: parse_(r.questions, []), sectionHeaders: parse_(r.sectionHeaders, []), archived: r.archived === 'Y',
      autoRemind: r.autoRemind === 'Y',
    };
  });
  return sessionsCache_;
}
function assignments_() {
  if (!assignCache_) assignCache_ = readAll_('assignments');
  return assignCache_;
}

function findSession_(id) {
  return listSessions_().filter(function (s) { return s.id === id; })[0];
}

function sessionMeta_(s) {
  return { id: s.id, title: s.title, description: s.description, guidanceText: s.guidanceText, type: s.type, surveyType: s.surveyType, startDate: s.startDate, endDate: s.endDate, createdAt: s.createdAt, archived: !!s.archived, autoRemind: !!s.autoRemind };
}

let positionCache_ = null;
function positionOf_(empId) {
  if (!positionCache_) {
    positionCache_ = {};
    readAll_('assignments').forEach(function (r) { if (r['직위']) positionCache_[normId_(r['사번'])] = r['직위']; });
  }
  return positionCache_[normId_(empId)] || '';
}

function issueToken_(payload) {
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('t_' + token, JSON.stringify(payload), TOKEN_TTL);
  return token;
}

function auth_(req, role) {
  const raw = req.token && CacheService.getScriptCache().get('t_' + req.token);
  if (!raw) { const e = userError_('로그인이 만료되었습니다. 다시 로그인해 주세요.'); e.code = 'AUTH'; throw e; }
  const p = JSON.parse(raw);
  if (p.role !== role) { const e2 = userError_('권한이 없습니다.'); e2.code = 'AUTH'; throw e2; }
  return p;
}

function hashSecret_(secret, salt) {
  let h = salt + '|' + secret;
  for (let i = 0; i < HASH_ROUNDS; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function checkLock_(row) {
  if (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()) {
    throw userError_('로그인 실패가 ' + MAX_FAIL + '회 이어져 ' + LOCK_MINUTES + '분 동안 로그인이 제한됩니다. 잠시 후 다시 시도해 주세요.');
  }
}

function bumpFail_(name, idx, row) {
  const cols = SHEETS[name];
  const n = (Number(row.failCount) || 0) + 1;
  const sh = sheet_(name);
  sh.getRange(idx + 2, cols.indexOf('failCount') + 1).setValue(String(n >= MAX_FAIL ? 0 : n));
  if (n >= MAX_FAIL) sh.getRange(idx + 2, cols.indexOf('lockedUntil') + 1).setValue(new Date(Date.now() + LOCK_MINUTES * 60000).toISOString());
}

function clearFail_(name, idx) {
  const cols = SHEETS[name];
  const sh = sheet_(name);
  sh.getRange(idx + 2, cols.indexOf('failCount') + 1).setValue('0');
  sh.getRange(idx + 2, cols.indexOf('lockedUntil') + 1).setValue('');
}

/** 열이 추가된 경우(예: results.startedAt) 기존 시트의 머리글을 보충 */
function ensureHeader_(name) {
  const sh = sheet_(name);
  const want = SHEETS[name];
  const have = sh.getRange(1, 1, 1, want.length).getValues()[0];
  for (let i = 0; i < want.length; i++) {
    if (String(have[i] || '') === '') sh.getRange(1, i + 1).setValue(want[i]);
  }
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('시트 [' + name + ']가 없습니다. setup()을 먼저 실행해 주세요.');
  return sh;
}

function readAll_(name) {
  const values = sheet_(name).getDataRange().getValues();
  const head = values[0];
  return values.slice(1).map(function (r) {
    const o = {};
    head.forEach(function (h, i) { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], TZ, 'yyyy-MM-dd') : String(r[i]); });
    return o;
  });
}

function readColumn_(name, col) {
  const sh = sheet_(name);
  const c = SHEETS[name].indexOf(col) + 1;
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, c, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); });
}

/** 필요한 열만 읽기(응답 JSON 같은 큰 열을 건너뜀) */
function readCols_(name, cols) {
  const sh = sheet_(name);
  if (sh.getLastRow() < 2) return [];
  const idx = cols.map(function (c) { return SHEETS[name].indexOf(c); });
  const lo = Math.min.apply(null, idx), hi = Math.max.apply(null, idx);
  const values = sh.getRange(2, lo + 1, sh.getLastRow() - 1, hi - lo + 1).getValues();
  return values.map(function (r) {
    const o = {};
    cols.forEach(function (c, k) { const v = r[idx[k] - lo]; o[c] = v instanceof Date ? v.toISOString() : String(v); });
    return o;
  });
}

function log_(actor, action, detail) {
  try { sheet_('log').appendRow([now_(), actor, action, String(detail || '')]); } catch (e) { /* 기록 실패는 무시 */ }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(msg) { const e = new Error(msg); e.userFacing = true; return e; }
function str_(v) { return v === undefined || v === null ? '' : String(v).trim(); }
function normId_(v) { return str_(v).toUpperCase(); }
function parse_(s, fb) { try { return s ? JSON.parse(s) : fb; } catch (e) { return fb; } }
function now_() { return new Date().toISOString(); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

/** 900115 · 19900115 · 1990-01-15 · 1990.01.15 → 900115 */
function normBirth_(v) {
  const d = str_(v).replace(/[^0-9]/g, '');
  if (d.length === 8) return d.slice(2);
  if (d.length === 6) return d;
  if (d.length === 5) return '0' + d; // 엑셀이 앞자리 0을 지운 2000년대생(010115 → 10115) 복원
  return d;
}
