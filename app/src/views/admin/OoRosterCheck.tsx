// SSI 1on1 명단 점검 — 모두가 응답했다고 가정하고 응답이 어느 단위로 모이는지 미리 보여 줌
// 규칙(방안 p.4, buildUnits): 구성원 → 자기 팀, 팀장 → 본부, 본부장·임원 → 회사, 대표 → 그룹 합계
//                             5명 미만 팀 → 본부로, 5명 미만 본부 → 회사로, 5명 미만 회사 → 분류 보류
import { useMemo } from 'react';
import { buildUnits, type OoRow } from '../../oneonone';
import { isManager, ledLevelOf } from '../../analysis';
import type { Assignment } from '../../types';

export function roleOf(a: Pick<Assignment, '직책'>): '구성원' | '팀장급' | '본부장급' | '대표' {
  if (!isManager(a.직책 || '')) return '구성원';
  const lv = ledLevelOf(a.직책 || '');
  return lv === '팀' ? '팀장급' : lv === '본부' ? '본부장급' : '대표';
}

export default function OoRosterCheck({ rows }: { rows: Assignment[] }) {
  const people = useMemo(() => [...new Map(rows.map((r) => [r.사번, r])).values()], [rows]);
  const res = useMemo(() => buildUnits(people.map((p) => ({ date: '', 그룹사명: p.그룹사명 || '', '본부(실)': p['본부(실)'] || '', 팀: p.팀 || '', 직위: p.직위 || '', 직책: p.직책 || '', 직책자: '', 근속: '', answers: {} } as OoRow))), [people]);
  const roles = people.reduce<Record<string, number>>((m, p) => { const r = roleOf(p); m[r] = (m[r] || 0) + 1; return m; }, {});
  const multi = rows.filter((r) => r['진단 구분'] === '다면' || r['피진단자 사번']).length;
  const noTeam = people.filter((p) => !(p['본부(실)'] || '').trim()).length;
  const inUnits = res.units.reduce((a, u) => a + u.n, 0);
  return (
    <div className="stack s12 oo-check">
      <div className="stack s4">
        <b className="small">1on1 집계 미리보기 · 전원이 응답했다고 가정</b>
        <span className="tiny faint">1on1은 평가 대상을 따로 적지 않습니다. 각자 자기와 1on1을 하는 리더(직속 상사)에 대해 답하고, 응답은 아래 단위로 모입니다.</span>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <span className="chip">응답 대상 {people.length}명</span>
        <span className="chip line">구성원 {roles['구성원'] || 0} → 자기 팀</span>
        <span className="chip line">팀장급 {roles['팀장급'] || 0} → 본부</span>
        <span className="chip line">본부장급 {roles['본부장급'] || 0} → 회사</span>
        {!!roles['대표'] && <span className="chip line">대표 {roles['대표']} → 그룹 합계만</span>}
      </div>
      {multi > 0 && <p className="small" style={{ color: 'var(--bad)' }}>다면 배정 행이 {multi}건 있습니다. 1on1 명단은 한 사람당 한 줄, [진단 구분]은 '일반'으로 적고 피진단자 열은 비워 주세요.</p>}
      {noTeam > 0 && <p className="small" style={{ color: 'var(--warn)' }}>[본부(실)]이 빈 사람이 {noTeam}명입니다. 본부가 없으면 회사 단위로만 묶입니다.</p>}
      <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }} tabIndex={0} role="region" aria-label="집계 단위 미리보기"><table>
        <thead><tr><th>집계 단위</th><th>수준</th><th className="r">인원</th><th>함께 묶인 작은 조직</th></tr></thead>
        <tbody>
          {res.units.map((u) => (
            <tr key={u.key}><td className="small">{u.name}</td><td className="small">{u.level}</td><td className="r mono">{u.n}</td><td className="tiny faint">{u.merged.join(', ') || '-'}</td></tr>
          ))}
          {res.unclassified.map((u) => (
            <tr key={u.name}><td className="small">{u.name}</td><td className="small" style={{ color: 'var(--warn)' }}>분류 보류</td><td className="r mono">{u.n}</td><td className="tiny faint">회사까지 합쳐도 5명 미만 — 그룹 합계에만 들어갑니다</td></tr>
          ))}
        </tbody>
      </table></div>
      <span className="tiny faint">유형을 나눌 수 있는 단위 {res.units.length}개(팀 {res.units.filter((u) => u.level === '팀').length} · 본부 {res.units.filter((u) => u.level === '본부').length} · 회사 {res.units.filter((u) => u.level === '회사').length}), 단위에 들어간 인원 {inUnits}명. 실제로는 응답한 사람만 세므로 응답률이 낮으면 더 많이 합쳐집니다.</span>
    </div>
  );
}
