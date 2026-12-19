// 안내 문구 — 기본값은 여기, 인재경영실이 [계정·권한 관리 → 안내 문구]에서 바꾼 값은 서버 texts 시트에 저장
// 메일 문구(remind.*)와 소요 시간(*.duration)은 서버(Code.gs TEXT_DEFAULTS_)에도 같은 기본값이 있음
import { useEffect, useState } from 'react';
import { api } from './api';

export interface TextDef { key: string; group: string; label: string; help?: string; multiline?: boolean; vars?: string }

export const TEXT_DEFAULTS: Record<string, string> = {
  'group.duration': '10분',
  'oo.duration': '5분',
  'group.pledge': '나는 이번 진단에 과장이나 편견 없이 솔직하고 성실하게 답할 것을 서약합니다.',
  'oo.pledge': '나는 이번 1on1 진단에 최근 3개월 동안 겪은 그대로 솔직하게 답할 것을 서약합니다.',
  'group.protect':
    '응답은 통계로만 보고하며, 응답자가 3명 미만인 집단의 결과는 따로 보여 주지 않습니다. ' +
    '개별 응답은 인재경영실 진단 담당자만 확인하고, 리더나 소속 조직에는 전달하지 않습니다. ' +
    '리더십 다면진단에서도 평가 대상 리더에게 누가 어떻게 답했는지 알리지 않습니다. ' +
    '익명으로 운영하는 SSI 1on1은 5명 기준을 쓰는데, Group Survey는 리더별 결과를 내야 해서 기준이 3명입니다. ' +
    '응답 때문에 불이익을 받는 일은 없으니 평소 느끼신 그대로 답해 주세요.',
  'oo.protect':
    '응답 내용은 사번·이름 없이 소속과 직위만 남겨 저장하고, 누가 참여했는지는 따로 기록합니다. 두 기록은 서로 이어지지 않습니다. ' +
    '결과는 5명 이상 모인 팀 단위로만 보며, 5명이 안 되는 팀은 본부로 합쳐 봅니다. 리더에게 누가 어떻게 답했는지 알리지 않고, 평가에도 쓰지 않습니다. ' +
    '최근 3개월 동안 실제로 겪은 그대로 답해 주세요.',
  'group.done': '결과는 집계가 끝나면 그룹 전체에 공유드리며, 개인 응답은 공개하지 않습니다.',
  'oo.done': '결과는 팀 단위(5명 이상)로 집계해 각 그룹사에 공유드리며, 누가 어떻게 답했는지는 알 수 없습니다.',
  'login.help': '처음 로그인하시면 생년월일 6자리로 들어와 비밀번호를 정합니다.',
  'remind.subject': '[{제목}] 참여 안내',
  'remind.open':
    '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」을 오늘부터 {마감}까지 진행합니다. {소요} 정도 걸리며, 중간에 나가도 응답은 저장됩니다.\n\n참여: {링크}\n(그룹사 선택 → 사번 → 비밀번호 또는 생년월일 6자리)\n\n응답은 통계로만 보고하며, 응답 때문에 불이익을 받는 일은 없습니다.',
  'remind.mid':
    '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」 마감이 {마감}({남은일}일 남음)입니다. 아직 참여 기록이 없어 다시 안내드립니다. {소요} 정도 걸립니다.\n\n참여: {링크}\n\n이미 참여하셨다면 이 메일은 넘기셔도 됩니다.',
  'remind.last':
    '{이름}님, 안녕하세요. 그룹 인재경영실입니다.\n\n「{제목}」이 내일({마감}) 마감됩니다. 아직 참여 기록이 없어 마지막으로 안내드립니다.\n\n참여: {링크}\n\n바쁘신 중에 시간 내주셔서 감사합니다.',
};

export const TEXT_DEFS: TextDef[] = [
  { key: 'login.help', group: '로그인', label: '임직원 로그인 안내' },
  { key: 'group.duration', group: 'Group Survey', label: '예상 소요 시간', help: '진단 목록과 응답 화면에 "○분 정도 걸립니다"로 나옵니다.' },
  { key: 'group.pledge', group: 'Group Survey', label: '서약 문장' },
  { key: 'group.protect', group: 'Group Survey', label: '응답 보호 안내', multiline: true },
  { key: 'group.done', group: 'Group Survey', label: '제출 완료 화면', help: '결과를 언제 어떻게 공유하는지 적어 주세요. 예: 결과는 3월 그룹 공유회에서 안내드립니다.', multiline: true },
  { key: 'oo.duration', group: 'SSI 1on1', label: '예상 소요 시간' },
  { key: 'oo.pledge', group: 'SSI 1on1', label: '서약 문장' },
  { key: 'oo.protect', group: 'SSI 1on1', label: '응답 보호 안내', multiline: true },
  { key: 'oo.done', group: 'SSI 1on1', label: '제출 완료 화면', multiline: true },
  { key: 'remind.subject', group: '독려 메일', label: '메일 제목', vars: '{제목}' },
  { key: 'remind.open', group: '독려 메일', label: '오픈 안내(시작일)', multiline: true, vars: '{이름} {제목} {마감} {소요} {링크}' },
  { key: 'remind.mid', group: '독려 메일', label: '중간 독려(마감 7일·3일 전, 수동 발송)', multiline: true, vars: '{이름} {제목} {마감} {남은일} {소요} {링크}' },
  { key: 'remind.last', group: '독려 메일', label: '마감 전날', multiline: true, vars: '{이름} {제목} {마감} {링크}' },
];

let cache: Record<string, string> | null = null;
let inflight: Promise<Record<string, string>> | null = null;
const subs = new Set<(v: Record<string, string>) => void>();

export function loadTexts(force = false): Promise<Record<string, string>> {
  if (cache && !force) return Promise.resolve(cache);
  if (!inflight || force) {
    inflight = api.texts().catch(() => ({})).then((v) => { cache = v || {}; subs.forEach((f) => f(cache!)); inflight = null; return cache!; });
  }
  return inflight;
}
export function setTextsCache(v: Record<string, string>) { cache = v; subs.forEach((f) => f(v)); }

/** 문구 읽기: 바꾼 값이 있으면 그 값, 없으면 기본값 */
export function useTexts() {
  const [over, setOver] = useState<Record<string, string>>(cache || {});
  useEffect(() => { subs.add(setOver); loadTexts(); return () => { subs.delete(setOver); }; }, []);
  return (key: string) => (over[key] ?? TEXT_DEFAULTS[key] ?? '');
}

export const isOverridden = (over: Record<string, string>, key: string) => over[key] !== undefined && over[key] !== '';

/** 메일 문구 미리보기용 치환 */
export function fillPreview(t: string, v: { 이름?: string; 제목?: string; 마감?: string; 남은일?: number | string; 소요?: string; 링크?: string }) {
  return t.replace(/\{이름\}/g, v.이름 ?? '홍길동').replace(/\{제목\}/g, v.제목 ?? '2027 조직문화 진단').replace(/\{마감\}/g, v.마감 ?? '2027-01-18')
    .replace(/\{남은일\}/g, String(v.남은일 ?? 3)).replace(/\{소요\}/g, v.소요 ?? '10분').replace(/\{링크\}/g, v.링크 ?? 'https://goodwon89.github.io/ssi-survey/');
}
