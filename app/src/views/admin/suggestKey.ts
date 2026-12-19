import type { SurveySession } from '../../types';

/** 알아보기 쉬운 회차 코드: 조직문화 C2027, 리더십 L2027, 그 밖 S2027 (겹치면 B, C…) */
export function suggestKey(s: Pick<SurveySession, 'type' | 'surveyType' | 'startDate'>, taken: string[]) {
  const y = (s.startDate || new Date().toISOString()).slice(0, 4);
  const p = s.surveyType === '다면' || s.type === '리더십' ? 'L' : s.type === '조직문화' ? 'C' : 'S';
  const base = p + y;
  if (!taken.includes(base)) return base;
  for (const c of 'BCDEFGHJK') if (!taken.includes(base + c)) return base + c;
  return base + Math.random().toString(36).slice(2, 4).toUpperCase();
}
