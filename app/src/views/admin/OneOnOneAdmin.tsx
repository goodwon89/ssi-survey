// SSI 1on1 분석 — 「1on1 운영 현황 분석 및 문화 정착 방안」(인재경영실, 2026.05.19) p.4~p.9 반영
import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { api, ApiError } from '../../api';
import type { Assignment, StaffUser, SurveySession } from '../../types';
import ActionPlans from './ActionPlans';
import type { ActionItem } from '../../api';
import { Icon, fmtDay, useUI } from '../../ui';
import { stamp } from '../../excel';
import { ShareBar } from './SharedResults';
import {
  analyzeOneOnOne, compareOo, isOneOnOne, OO_QUESTIONS, OO_RULES, OO_TYPE_ORDER, OO_TYPES, SUBSCALES,
  type OoResult, type OoRow, type OoType, type Unit,
} from '../../oneonone';

interface Props {
  sessions: SurveySession[]; assignments: Assignment[];
  /** 경영진·그룹사 HR: 인재경영실이 공유한 결과(읽기 전용) */
  shared?: { rows: OoRow[]; sessionId: string; label: string };
  /** 개선 과제 편집 권한 판단 */
  me?: StaffUser;
}

const TABS = ['요약', '4분면 맵', '팀별 유형·솔루션', '영역·문항', '정기성 분포', '교차 분석', '서술형', '응답률', '리더 리포트', '연도 비교', '개선 과제'] as const;
type Tab = (typeof TABS)[number];

const f1 = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(1));
const f2 = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(2));
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const TONE_VAR: Record<string, string> = { ok: 'var(--ok)', acc: 'var(--accent)', warn: 'var(--warn)', bad: 'var(--bad)' };
const typeColor = (t: OoType | null) => (t ? TONE_VAR[OO_TYPES[t].tone] : 'var(--text-3)');
const qText = (id: string) => OO_QUESTIONS.find((q) => q.id === id)?.text || id;

function TypeChip({ t }: { t: OoType | null }) {
  if (!t) return <span className="chip line">분류 보류</span>;
  return <span className={`chip ${OO_TYPES[t].tone}`}>{OO_TYPES[t].priority ? '★ ' : ''}{t}</span>;
}

export default function OneOnOneAdmin({ sessions, assignments, shared, me }: Props) {
  const ui = useUI();
  const list = useMemo(() => sessions.filter((s) => isOneOnOne(s) && (!shared || s.id === shared.sessionId)).sort((a, b) => b.startDate.localeCompare(a.startDate)), [sessions, shared]);
  const [sid, setSid] = useState('');
  const [company, setCompany] = useState('');
  const [rows, setRows] = useState<OoRow[] | null>(null);
  const [participants, setParticipants] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>('요약');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(false);

  useEffect(() => { if (!sid && list.length) setSid(list[0].id); }, [list, sid]);
  const session = list.find((s) => s.id === sid) || null;

  const load = async () => {
    if (!sid) return;
    if (shared) { setRows(shared.rows); setParticipants([]); return; }
    setBusy(true); setRows(null);
    try {
      const [r, p] = await Promise.all([api.oneOnOneResults(sid), api.submissions(sid)]);
      setRows(r); setParticipants(p.map((x) => x.empId));
    } catch (e) { setRows([]); ui.alert('응답을 불러오지 못했습니다', e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps

  const res = useMemo<OoResult | null>(() => (session && rows ? analyzeOneOnOne({ session, rows, assignments, participants: shared ? undefined : participants, company: company || undefined }) : null), [session, rows, assignments, participants, company, shared]);
  const companies = useMemo(() => [...new Set((rows || []).map((r) => r.그룹사명).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')), [rows]);

  if (!list.length) return <div className="card pad-lg empty">아직 1on1 진단 회차가 없습니다. [SSI 1on1] 화면에서 회차를 만들고 명단을 올려 주세요.</div>;

  if (report && res && session) return <OoReport r={res} session={session} company={company} onClose={() => setReport(false)} />;

  return (
    <div className="stack s24">
      <section className="card admin-section stack s16 no-print">
        <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 260px' }}>
            <label htmlFor="oo-s">회차</label>
            <select id="oo-s" value={sid} onChange={(e) => { setSid(e.target.value); setCompany(''); }}>
              {list.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({fmtDay(s.startDate)}~{fmtDay(s.endDate)})</option>)}
            </select>
          </div>
          <div className="field" style={{ flex: '1 1 200px' }}>
            <label htmlFor="oo-c">범위</label>
            <select id="oo-c" value={company} onChange={(e) => setCompany(e.target.value)}>
              <option value="">그룹 전체</option>
              {companies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="btns">
            {!shared && <button className="btn line" onClick={load} disabled={busy}><Icon name="refresh" className="icon sm" />새로고침</button>}
            <button className="btn line" onClick={() => res && exportOo(res)} disabled={!res || !res.n}><Icon name="download" className="icon sm" />분석 엑셀</button>
            <button className="btn" onClick={() => setReport(true)} disabled={!res || !res.n}><Icon name="file" className="icon sm" />현황 보고서</button>
          </div>
        </div>
        {!shared && <ShareBar kind="oneonone" sessionId={sid} defaultLabel={session ? `${session.title} 결과` : ''} />}
        <div className="tabs" role="tablist" aria-label="1on1 분석 화면">
          {TABS.filter((t) => !shared || (t !== '응답률' && t !== '연도 비교')).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{t}</button>)}
        </div>
      </section>

      {!res ? <div className="empty">응답을 불러오는 중…</div> : !res.n && tab !== '응답률' ? (
        <div className="card pad-lg empty">아직 제출된 응답이 없습니다. [응답률] 탭에서 진행 상황을 볼 수 있습니다.</div>
      ) : (
        <section className={`card admin-section ${tab === '리더 리포트' ? 'print-report' : ''}`}>
          {tab === '요약' && <Summary r={res} />}
          {tab === '4분면 맵' && <QuadMap r={res} />}
          {tab === '팀별 유형·솔루션' && <UnitTable r={res} />}
          {tab === '영역·문항' && <Areas r={res} />}
          {tab === '정기성 분포' && <Dist r={res} />}
          {tab === '교차 분석' && <Cross r={res} />}
          {tab === '서술형' && <Texts r={res} />}
          {tab === '응답률' && <Participation r={res} />}
          {tab === '리더 리포트' && <LeaderReport r={res} />}
          {tab === '개선 과제' && session && <ActionPlans sessionId={session.id} prevSessionIds={sessions.filter((x) => isOneOnOne(x) && x.id !== session.id).map((x) => x.id)}
            units={actionUnits(res)}
            scoreLabel="효과성 Y" fmt={f2} areas={SUBSCALES.map((x) => x.name)} typeOrder={[...OO_TYPE_ORDER]}
            canEdit={(unit) => !!me && (me.role === 'GROUP_HR' || (me.role === 'AFFILIATE_MANAGER' && unit.split('|')[0] === me.company))} />}
          {tab === '연도 비교' && <YearCompare cur={res} list={list.filter((s) => s.id !== sid)} assignments={assignments} company={company} />}
        </section>
      )}
    </div>
  );
}

/* ---------- 요약 ---------- */
function Summary({ r }: { r: OoResult }) {
  const g = r.group;
  const classified = r.units.filter((u) => u.type).length;
  const rate = r.participation ? pct(r.participation.done, r.participation.assigned) : null;
  const top = OO_TYPE_ORDER.filter((t) => r.typeCounts[t] > 0);
  return (
    <div className="stack s24">
      <div className="kpis">
        <div className="kpi"><span className="kpi-l">응답</span><span className="kpi-v">{r.n}<small>명</small></span>{rate != null && <span className="tiny faint">응답률 {rate}% ({r.participation!.done}/{r.participation!.assigned})</span>}</div>
        <div className="kpi"><span className="kpi-l">일관성 (X, 0~100)</span><span className="kpi-v">{f1(g.x)}</span><span className="tiny faint">기준 {OO_RULES.xCut} 이상 = 정기 운영</span></div>
        <div className="kpi"><span className="kpi-l">대화 효과성 (Y, 1~6)</span><span className="kpi-v">{f2(g.y)}</span><span className="tiny faint">기준 {OO_RULES.yCut.toFixed(1)} 이상 = 효과적</span></div>
        <div className="kpi"><span className="kpi-l">유형 분류 단위</span><span className="kpi-v">{classified}<small>개</small></span><span className="tiny faint">5명 이상 팀·본부</span></div>
      </div>
      <div className="grid g2" style={{ gap: 16 }}>
        {OO_TYPE_ORDER.map((t) => (
          <div key={t} className="card tight stack s8" style={{ borderLeft: `4px solid ${typeColor(t)}` }}>
            <div className="row between"><b>{OO_TYPES[t].priority ? '★ ' : ''}{t}</b><span className="mono"><b>{r.typeCounts[t]}</b>개 단위</span></div>
            <span className="small muted">{OO_TYPES[t].short} · {OO_TYPES[t].desc}</span>
            <span className="small">핵심 처방: <b>{OO_TYPES[t].key}</b></span>
          </div>
        ))}
      </div>
      <div className="well stack s8">
        <b>읽는 법</b>
        <p className="small">{top.length ? `가장 먼저 볼 유형은 ${top[0]}(${r.typeCounts[top[0]]}개 단위)입니다. ` : ''}형식적 카운팅은 횟수는 채우지만 지시·평가 위주라 구성원 피로도를 높이므로 최우선 개선 대상입니다(방안 p.6). 5명이 안 되는 팀은 본부로, 5명이 안 되는 본부는 회사로 합쳐 분류했습니다.{r.unclassified.length ? ` 회사까지 합쳐도 5명이 안 된 응답 ${r.unclassified.reduce((a, u) => a + u.n, 0)}명(${r.unclassified.map((u) => `${u.name} ${u.n}명`).join(', ')})은 유형 분류에서 빼고 그룹·회사 합계에만 넣었습니다.` : ''}</p>
      </div>
      <div className="tbl-wrap"><table>
        <thead><tr><th>그룹사</th><th className="r">응답</th><th className="r">일관성 X</th><th className="r">효과성 Y</th>{SUBSCALES.map((s) => <th key={s.key} className="r">{s.name}</th>)}<th>회사 위치</th></tr></thead>
        <tbody>{r.companies.map((c) => (
          <tr key={c.co}><td>{c.co}</td><td className="r mono">{c.n}</td><td className="r mono">{c.n >= OO_RULES.minUnit ? f1(c.x) : '–'}</td><td className="r mono">{c.n >= OO_RULES.minUnit ? f2(c.y) : '–'}</td>
            {SUBSCALES.map((s) => <td key={s.key} className="r mono">{c.n >= OO_RULES.minUnit ? f2(c.sub[s.key]) : '–'}</td>)}<td><TypeChip t={c.type} /></td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

/* ---------- 4분면 맵 (p.6) ---------- */
function QuadMap({ r }: { r: OoResult }) {
  const [level, setLevel] = useState<'all' | Unit['level']>('all');
  const [hover, setHover] = useState<string | null>(null);
  const pts = r.units.filter((u) => u.x != null && u.y != null && (level === 'all' || u.level === level));
  const W = 760, H = 500, P = { l: 56, r: 24, t: 24, b: 48 };
  const X = (v: number) => P.l + (v / 100) * (W - P.l - P.r);
  const Y = (v: number) => H - P.b - ((v - 1) / 5) * (H - P.t - P.b);
  const hp = pts.find((p) => p.key + p.level === hover);
  const corner = (t: OoType, x: number, y: number, anchor: 'start' | 'end') => (
    <text x={x} y={y} textAnchor={anchor} className="axis" style={{ fill: typeColor(t), opacity: 0.85 }}>{OO_TYPES[t].priority ? '★ ' : ''}{t}</text>
  );
  return (
    <div className="stack s16">
      <div className="row between">
        <div className="stack s8"><b>1on1 운영 4분면 — 일관성 × 대화 효과성</b><span className="small faint">점 하나가 5명 이상 응답한 팀(또는 합산 본부)입니다. 점에 올리면 수치가 보입니다.</span></div>
        <div className="btns">{(['all', '팀', '본부', '회사'] as const).map((l) => <button key={l} className={`btn xs ${level === l ? '' : 'line'}`} onClick={() => setLevel(l)}>{l === 'all' ? '전체' : l}</button>)}</div>
      </div>
      <div className="an-chart" style={{ maxWidth: W }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="팀별 1on1 일관성과 대화 효과성 4분면 산점도">
          {[1, 2, 3, 4, 5, 6].map((t) => <g key={'y' + t}><line x1={P.l} x2={W - P.r} y1={Y(t)} y2={Y(t)} className="grid" /><text x={P.l - 8} y={Y(t) + 4} textAnchor="end" className="tick">{t}</text></g>)}
          {[0, 20, 40, 60, 80, 100].map((t) => <text key={'x' + t} x={X(t)} y={H - P.b + 18} textAnchor="middle" className="tick">{t}</text>)}
          <line x1={X(OO_RULES.xCut)} x2={X(OO_RULES.xCut)} y1={P.t} y2={H - P.b} className="ref" />
          <line x1={P.l} x2={W - P.r} y1={Y(OO_RULES.yCut)} y2={Y(OO_RULES.yCut)} className="ref" />
          {corner('착한 면담형', P.l + 8, P.t + 14, 'start')}
          {corner('Best Practice', W - P.r - 8, P.t + 14, 'end')}
          {corner('방치형', P.l + 8, H - P.b - 8, 'start')}
          {corner('형식적 카운팅', W - P.r - 8, H - P.b - 8, 'end')}
          <text x={(W + P.l) / 2} y={H - 6} textAnchor="middle" className="axis">일관성 (Q6 빈도 40% · Q7 캘린더 40% · Q8 최근 시점 20%) →</text>
          <text transform={`translate(14 ${(H - P.b + P.t) / 2}) rotate(-90)`} textAnchor="middle" className="axis">대화 효과성 (1~6) →</text>
          {pts.map((p) => {
            const k = p.key + p.level, on = hover === k;
            return (
              <g key={k} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(k)} onBlur={() => setHover(null)} tabIndex={0}>
                <circle cx={X(p.x!)} cy={Y(p.y!)} r={14} fill="transparent" />
                <circle cx={X(p.x!)} cy={Y(p.y!)} r={on ? 8 : 6} fill={typeColor(p.type)} stroke="var(--surface)" strokeWidth={2} />
              </g>
            );
          })}
        </svg>
        {hp && <div className="an-tip" style={{ left: `${(X(hp.x!) / W) * 100}%`, top: `${(Y(hp.y!) / H) * 100}%` }}><b>{hp.name}</b><br />{hp.type} · 응답 {hp.n}명<br />일관성 {f1(hp.x)} · 효과성 {f2(hp.y)}</div>}
      </div>
      <div className="row" style={{ gap: 16 }}>
        {OO_TYPE_ORDER.map((t) => <span key={t} className="small row" style={{ gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: '50%', background: typeColor(t), display: 'inline-block' }} />{t} {r.typeCounts[t]}</span>)}
      </div>
      <p className="tiny faint">점선 기준: 일관성 {OO_RULES.xCut}점(월 1회 수준), 효과성 {OO_RULES.yCut.toFixed(1)}점. 일관성 환산: Q6 0회 0 · 1회 33 · 2회 67 · 3회 이상 100 / Q7 정기 등록 100 · 일부 50 · 미등록 0 / Q8 1개월 이내 100 · 1~2개월 67 · 2~3개월 33 · 그 이전 0.</p>
    </div>
  );
}

/* ---------- 팀별 유형·솔루션 (p.6~7) ---------- */
function UnitTable({ r }: { r: OoResult }) {
  const [only, setOnly] = useState<OoType | ''>('');
  const units = [...r.units].filter((u) => !only || u.type === only)
    .sort((a, b) => (a.type ? OO_TYPE_ORDER.indexOf(a.type) : 9) - (b.type ? OO_TYPE_ORDER.indexOf(b.type) : 9) || (a.y ?? 0) - (b.y ?? 0));
  return (
    <div className="stack s16">
      <div className="row between">
        <div className="stack s8"><b>단위별 유형과 맞춤 솔루션</b><span className="small faint">우선순위 순(형식적 카운팅 → 방치형 → 착한 면담형 → Best Practice). 같은 유형 안에서는 효과성이 낮은 순입니다.</span></div>
        <select value={only} onChange={(e) => setOnly(e.target.value as OoType | '')} aria-label="유형 거르기" style={{ width: 200 }}>
          <option value="">모든 유형</option>
          {OO_TYPE_ORDER.map((t) => <option key={t} value={t}>{t} ({r.typeCounts[t]})</option>)}
        </select>
      </div>
      <div className="tbl-wrap"><table>
        <thead><tr><th>단위</th><th>수준</th><th className="r">응답</th><th className="r">X</th><th className="r">Y</th>{SUBSCALES.map((s) => <th key={s.key} className="r">{s.name}</th>)}<th>유형</th><th>핵심 처방</th></tr></thead>
        <tbody>{units.map((u) => (
          <tr key={u.key + u.level}>
            <td>{u.name}{u.merged.length > 0 && <div className="tiny faint">합산: {u.merged.join(', ')}</div>}</td>
            <td className="small">{u.level}</td><td className="r mono">{u.n}</td><td className="r mono">{f1(u.x)}</td><td className="r mono">{f2(u.y)}</td>
            {SUBSCALES.map((s) => <td key={s.key} className="r mono">{f2(u.sub[s.key])}</td>)}
            <td><TypeChip t={u.type} /></td><td className="small">{u.type ? OO_TYPES[u.type].key : '–'}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="grid g2" style={{ gap: 16 }}>
        {OO_TYPE_ORDER.map((t) => (
          <div key={t} className="well stack s8">
            <b style={{ color: typeColor(t) }}>{OO_TYPES[t].priority ? '★ ' : ''}{t} — {OO_TYPES[t].key}</b>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{OO_TYPES[t].solutions.map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        ))}
      </div>
      {r.unclassified.length > 0 && <p className="tiny faint">유형 분류에서 뺀 응답(회사까지 합쳐도 5명 미만): {r.unclassified.map((u) => `${u.name} ${u.n}명`).join(', ')}</p>}
    </div>
  );
}

/* ---------- 영역·문항 ---------- */
function Areas({ r }: { r: OoResult }) {
  const g = r.group;
  const items = OO_QUESTIONS.filter((q) => q.type === 'score').map((q) => ({ q, v: g.items[q.id] })).sort((a, b) => (a.v ?? 9) - (b.v ?? 9));
  return (
    <div className="stack s24">
      <div className="grid g3" style={{ gap: 16 }}>
        {SUBSCALES.map((s) => (
          <div key={s.key} className="kpi"><span className="kpi-l">{s.name} ({s.ids.map((i) => i.toUpperCase()).join('·')})</span><span className="kpi-v">{f2(g.sub[s.key])}</span>
            <div className="bar"><i style={{ width: `${(((g.sub[s.key] ?? 1) - 1) / 5) * 100}%` }} /></div></div>
        ))}
      </div>
      <div className="stack s8">
        <b>문항별 평균 (낮은 순)</b>
        <div className="tbl-wrap"><table>
          <thead><tr><th>문항</th><th>영역</th><th className="r">평균</th><th style={{ width: '30%' }} /></tr></thead>
          <tbody>{items.map(({ q, v }) => (
            <tr key={q.id}><td><b className="mono">{q.id.toUpperCase()}</b> <span className="small">{q.text}</span></td><td className="small">{q.factor}</td><td className="r mono">{f2(v)}</td>
              <td><div className="bar"><i style={{ width: `${(((v ?? 1) - 1) / 5) * 100}%`, background: v != null && v < OO_RULES.yCut ? 'var(--warn)' : undefined }} /></div></td></tr>
          ))}</tbody>
        </table></div>
        <p className="tiny faint">대화 효과성 Y = 세 영역 평균의 단순 평균(동일 가중). 4.0 미만 문항은 주황색으로 표시했습니다.</p>
      </div>
    </div>
  );
}

/* ---------- 정기성 분포 (Q4, Q6~Q10) ---------- */
function Dist({ r }: { r: OoResult }) {
  const scopes = [...new Set(r.distributions.map((d) => d.scope))];
  const [scope, setScope] = useState('그룹');
  const qs = [...new Set(r.distributions.map((d) => d.qid))];
  return (
    <div className="stack s16">
      <div className="row between"><b>운영 실태 분포</b>
        <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 200 }} aria-label="범위">{scopes.map((s) => <option key={s} value={s}>{s === '그룹' ? '그룹 전체' : s}</option>)}</select>
      </div>
      <div className="grid g2" style={{ gap: 16 }}>
        {qs.map((id) => {
          const ds = r.distributions.filter((d) => d.scope === scope && d.qid === id);
          return (
            <div key={id} className="card tight stack s8">
              <b className="small"><span className="mono">{id.toUpperCase()}</span> {qText(id)}</b>
              {OO_QUESTIONS.find((q) => q.id === id)?.type === 'multi' && <span className="tiny faint">복수 선택 — 합이 100%를 넘을 수 있습니다.</span>}
              {ds.map((d) => (
                <div key={d.option} className="stack" style={{ gap: 2 }}>
                  <div className="row between tiny"><span>{d.option}</span><span className="mono">{d.count}명 · {d.pct.toFixed(0)}%</span></div>
                  <div className="bar"><i style={{ width: `${d.pct}%` }} /></div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 교차 분석 (A영역) ---------- */
function Cross({ r }: { r: OoResult }) {
  const dims = [...new Set(r.cross.map((c) => c.dim))];
  return (
    <div className="grid g2" style={{ gap: 16 }}>
      {dims.map((d) => (
        <div key={d} className="stack s8">
          <b>{d}별</b>
          <div className="tbl-wrap"><table>
            <thead><tr><th>{d}</th><th className="r">응답</th><th className="r">일관성 X</th><th className="r">효과성 Y</th></tr></thead>
            <tbody>{r.cross.filter((c) => c.dim === d).map((c) => (
              <tr key={c.value}><td>{c.value}</td><td className="r mono">{c.hidden ? '5명 미만' : c.n}</td><td className="r mono">{c.hidden ? '–' : f1(c.x)}</td><td className="r mono">{c.hidden ? '–' : f2(c.y)}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      ))}
      <p className="tiny faint" style={{ gridColumn: '1 / -1' }}>응답이 5명 미만인 칸은 수치를 숨겼습니다. 직책자 행은 직책자가 자기 상위 리더와의 1on1을 답한 결과입니다. 근속은 명단의 입사일로 계산했습니다.</p>
    </div>
  );
}

/* ---------- 서술형 ---------- */
function Texts({ r }: { r: OoResult }) {
  const scopes = [...new Set(r.texts.map((t) => t.scope))].sort((a, b) => a.localeCompare(b, 'ko'));
  const [scope, setScope] = useState('');
  const [qid, setQid] = useState<'q21' | 'q22'>('q21');
  const kw = r.keywords.filter((k) => k.scope === (scope || '그룹') && k.qid === qid);
  const max = Math.max(1, ...kw.map((k) => k.count));
  const ts = r.texts.filter((t) => t.qid === qid && (!scope || t.scope === scope));
  const coN = (co: string) => r.companies.find((c) => c.co === co)?.n ?? 0;
  return (
    <div className="stack s16">
      <div className="row between">
        <div className="btns">{(['q21', 'q22'] as const).map((id) => <button key={id} className={`btn xs ${qid === id ? '' : 'line'}`} onClick={() => setQid(id)}>{id.toUpperCase()} {id === 'q21' ? '바뀌어야 할 점' : '잘 되고 있는 점'}</button>)}</div>
        <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 200 }} aria-label="범위"><option value="">그룹 전체</option>{scopes.map((s) => <option key={s} value={s}>{s}</option>)}</select>
      </div>
      <p className="small muted">{qText(qid)}</p>
      {kw.length > 0 && (
        <div className="stack s8">
          <b className="small">자주 나온 낱말 (2회 이상)</b>
          <div className="row" style={{ gap: 8 }}>{kw.map((k) => <span key={k.word} className="chip line" style={{ fontSize: 12 + (k.count / max) * 6 }}>{k.word} <b className="mono">{k.count}</b></span>)}</div>
        </div>
      )}
      {scope && coN(scope) < OO_RULES.minUnit ? <div className="empty">이 회사는 응답이 5명 미만이라 서술형 원문을 보여 주지 않습니다.</div> : (
        <div className="scroll-box stack s8" style={{ maxHeight: 520 }}>
          {[...ts].sort((a, b) => a.scope.localeCompare(b.scope, 'ko') || a.text.localeCompare(b.text, 'ko')).filter((t) => coN(t.scope) >= OO_RULES.minUnit).map((t, i) => (
            <div key={i} className="list-item" style={{ padding: '10px 12px', display: 'block' }}>{!scope && <span className="chip" style={{ marginRight: 8 }}>{t.scope}</span>}<span className="small">{t.text}</span></div>
          ))}
          {!ts.length && <div className="empty">적힌 의견이 없습니다.</div>}
        </div>
      )}
      <p className="tiny faint">원문은 회사 단위로 가나다순 정렬해 응답 순서를 감췄습니다. '없음' 같은 짧은 응답 {r.trivialTexts}건은 뺐습니다. 팀 단위 원문은 [리더 리포트]에서 5명 이상 팀만 봅니다.</p>
    </div>
  );
}

/* ---------- 응답률 ---------- */
function Participation({ r }: { r: OoResult }) {
  const p = r.participation;
  const [lowOnly, setLowOnly] = useState(false);
  if (!p) return <div className="empty">명단이 없습니다.</div>;
  const orgs = p.byOrg.filter((o) => !lowOnly || pct(o.done, o.assigned) < 70);
  return (
    <div className="stack s16">
      <div className="kpis">
        <div className="kpi"><span className="kpi-l">응답률</span><span className="kpi-v" style={{ color: 'var(--accent-strong)' }}>{pct(p.done, p.assigned)}<small>%</small></span><div className="bar"><i style={{ width: `${pct(p.done, p.assigned)}%` }} /></div></div>
        <div className="kpi"><span className="kpi-l">참여</span><span className="kpi-v">{p.done}<small>명</small></span></div>
        <div className="kpi"><span className="kpi-l">대상</span><span className="kpi-v">{p.assigned}<small>명</small></span></div>
      </div>
      <div className="company-cards">
        {p.byCompany.map((c) => { const v = pct(c.done, c.assigned); return (
          <div key={c.co} className="company-card"><div className="row between"><b className="small">{c.co}</b><span className={`chip ${v >= 80 ? 'ok' : v >= 50 ? 'acc' : 'warn'}`}>{v}%</span></div>
            <div className="row between tiny faint"><span>참여/대상</span><span className="mono">{c.done} / {c.assigned}</span></div><div className="bar"><i style={{ width: `${v}%` }} /></div></div>
        ); })}
      </div>
      <div className="row between"><b>조직별</b><label className="check small"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />70% 미만만</label></div>
      <div className="tbl-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}><table>
        <thead><tr><th>그룹사</th><th>본부(실)</th><th>팀</th><th className="r">참여/대상</th><th className="r">응답률</th></tr></thead>
        <tbody>{orgs.map((o) => <tr key={`${o.co}|${o.hq}|${o.team}`}><td>{o.co}</td><td>{o.hq || '–'}</td><td>{o.team || '–'}</td><td className="r mono">{o.done}/{o.assigned}</td><td className="r mono">{pct(o.done, o.assigned)}%</td></tr>)}</tbody>
      </table></div>
      <p className="tiny faint">응답률은 참여 기록(사번)으로만 셉니다. 응답 내용과는 이어지지 않습니다. 각 그룹사 담당자는 자기 회사의 참여 현황만 봅니다(방안 p.8).</p>
    </div>
  );
}

/* ---------- 리더 리포트 (p.8 산출물) ---------- */
function LeaderReport({ r }: { r: OoResult }) {
  const units = r.units.filter((u) => u.type);
  const [key, setKey] = useState(units[0] ? units[0].key + units[0].level : '');
  const u = units.find((x) => x.key + x.level === key);
  if (!units.length) return <div className="empty">5명 이상 응답한 팀이 아직 없습니다.</div>;
  const g = r.group;
  const diff = (a: number | null, b: number | null) => (a == null || b == null ? '' : `${a - b >= 0 ? '+' : ''}${(a - b).toFixed(2)}`);
  const items = u ? OO_QUESTIONS.filter((q) => q.type === 'score').map((q) => ({ q, v: u.items[q.id], gv: g.items[q.id] })) : [];
  const weak = [...items].sort((a, b) => (a.v ?? 9) - (b.v ?? 9)).slice(0, 3);
  const strong = [...items].sort((a, b) => (b.v ?? 0) - (a.v ?? 0)).slice(0, 3);
  return (
    <div className="stack s24">
      <div className="row between no-print">
        <select value={key} onChange={(e) => setKey(e.target.value)} style={{ maxWidth: 420 }} aria-label="리포트 대상">
          {units.map((x) => <option key={x.key + x.level} value={x.key + x.level}>{x.name} ({x.type}, {x.n}명)</option>)}
        </select>
        <button className="btn sm" onClick={() => window.print()}><Icon name="download" className="icon sm" />인쇄 · PDF 저장</button>
      </div>
      {u && (
        <div className="stack s24">
          <div className="stack s8">
            <span className="label">SSI 1on1 리더 리포트 · {r.session.title}</span>
            <h2>{u.name}</h2>
            <p className="small muted">응답 {u.n}명{u.merged.length ? ` (합산: ${u.merged.join(', ')})` : ''} · 개인을 특정할 수 없도록 5명 이상 응답만 집계했습니다.</p>
          </div>
          <div className="kpis">
            <div className="kpi"><span className="kpi-l">유형</span><span className="kpi-v" style={{ fontSize: 22, color: typeColor(u.type) }}>{u.type}</span><span className="tiny faint">{u.type && OO_TYPES[u.type].short}</span></div>
            <div className="kpi"><span className="kpi-l">일관성 X</span><span className="kpi-v">{f1(u.x)}</span><span className="tiny faint">그룹 {f1(g.x)} · 기준 {OO_RULES.xCut}</span></div>
            <div className="kpi"><span className="kpi-l">대화 효과성 Y</span><span className="kpi-v">{f2(u.y)}</span><span className="tiny faint">그룹 {f2(g.y)} ({diff(u.y, g.y)}) · 기준 {OO_RULES.yCut.toFixed(1)}</span></div>
          </div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>영역</th><th className="r">우리 팀</th><th className="r">그룹</th><th className="r">차이</th></tr></thead>
            <tbody>{SUBSCALES.map((s) => <tr key={s.key}><td>{s.name}</td><td className="r mono">{f2(u.sub[s.key])}</td><td className="r mono">{f2(g.sub[s.key])}</td><td className="r mono">{diff(u.sub[s.key], g.sub[s.key])}</td></tr>)}</tbody>
          </table></div>
          <div className="grid g2" style={{ gap: 16 }}>
            <div className="stack s8"><b className="small">잘 되고 있는 점</b>{strong.map(({ q, v }) => <p key={q.id} className="small"><b className="mono">{f2(v)}</b> {q.text}</p>)}</div>
            <div className="stack s8"><b className="small">더 신경 쓸 점</b>{weak.map(({ q, v }) => <p key={q.id} className="small"><b className="mono">{f2(v)}</b> {q.text}</p>)}</div>
          </div>
          {u.type && (
            <div className="well stack s8">
              <b>권장 실천 — {OO_TYPES[u.type].key}</b>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{OO_TYPES[u.type].solutions.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          )}
          {u.texts.length > 0 && (
            <div className="stack s8">
              <b className="small">구성원 의견 (가나다순)</b>
              {(['q21', 'q22'] as const).map((id) => { const ts = u.texts.filter((t) => t.qid === id); return ts.length ? (
                <div key={id} className="stack s8"><span className="tiny faint">{qText(id)}</span>{ts.map((t, i) => <p key={i} className="small">· {t.text}</p>)}</div>
              ) : null; })}
            </div>
          )}
          <p className="tiny faint">유형 기준: 일관성 {OO_RULES.xCut}점 · 효과성 {OO_RULES.yCut.toFixed(1)}점. 자료: 「1on1 운영 현황 분석 및 문화 정착 방안」(인재경영실, 2026.05.19). 이 리포트는 리더 개인 평가에 쓰지 않습니다.</p>
        </div>
      )}
    </div>
  );
}

/* ---------- 연도 비교 ---------- */
function YearCompare({ cur, list, assignments, company }: { cur: OoResult; list: SurveySession[]; assignments: Assignment[]; company: string }) {
  const ui = useUI();
  const [pid, setPid] = useState(list[0]?.id || '');
  const [prev, setPrev] = useState<OoResult | null>(null);
  useEffect(() => {
    const s = list.find((x) => x.id === pid);
    if (!s) return;
    setPrev(null);
    api.oneOnOneResults(s.id).then((rows) => setPrev(analyzeOneOnOne({ session: s, rows, assignments, company: company || undefined })))
      .catch((e) => ui.toast((e as Error).message, true));
  }, [pid, company]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return <div className="empty">비교할 지난 회차가 없습니다. 내년 3월 회차부터 같은 팀의 변화를 비교합니다.</div>;
  const rows = prev ? compareOo(prev, cur) : [];
  const moved = rows.filter((x) => x.prevType && x.type && x.prevType !== x.type).length;
  return (
    <div className="stack s16">
      <div className="row between">
        <b>지난 회차와 비교</b>
        <select value={pid} onChange={(e) => setPid(e.target.value)} style={{ width: 300 }} aria-label="비교 회차">{list.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title}</option>)}</select>
      </div>
      {!prev ? <div className="empty">불러오는 중…</div> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-l">일관성 X</span><span className="kpi-v">{f1(cur.group.x)}</span><span className="tiny faint">지난 {f1(prev.group.x)}</span></div>
            <div className="kpi"><span className="kpi-l">효과성 Y</span><span className="kpi-v">{f2(cur.group.y)}</span><span className="tiny faint">지난 {f2(prev.group.y)}</span></div>
            <div className="kpi"><span className="kpi-l">유형이 바뀐 단위</span><span className="kpi-v">{moved}<small>개</small></span></div>
          </div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>단위</th><th className="r">X 지난→이번</th><th className="r">Y 지난→이번</th><th>유형 변화</th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.name + x.level}><td>{x.name}</td><td className="r mono">{f1(x.prevX)} → {f1(x.x)}</td><td className="r mono">{f2(x.prevY)} → {f2(x.y)}</td>
                <td>{x.prevType ? <><TypeChip t={x.prevType} /> → </> : <span className="tiny faint">신규 </span>}<TypeChip t={x.type} /></td></tr>
            ))}</tbody>
          </table></div>
          <p className="tiny faint">같은 그룹사·본부·팀 이름끼리 맞춰 비교합니다. 조직 개편으로 이름이 바뀐 팀은 신규로 보입니다.</p>
        </>
      )}
    </div>
  );
}

/* ---------- 엑셀 ---------- */
function exportOo(r: OoResult) {
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: Record<string, unknown>[]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 안내: '자료 없음' }]), name);
  const sub = (o: Record<string, number | null>) => Object.fromEntries(SUBSCALES.map((s) => [s.name, o[s.key] == null ? '' : +o[s.key]!.toFixed(2)]));
  const n2 = (v: number | null) => (v == null ? '' : +v.toFixed(2));
  add('요약', [{ 회차: r.session.title, 범위: r.company || '그룹 전체', 응답: r.n, 일관성X: n2(r.group.x), 효과성Y: n2(r.group.y), ...sub(r.group.sub), ...Object.fromEntries(OO_TYPE_ORDER.map((t) => [t, r.typeCounts[t]])), 응답률: r.participation ? `${pct(r.participation.done, r.participation.assigned)}%` : '' }]);
  add('그룹사', r.companies.map((c) => ({ 그룹사: c.co, 응답: c.n, 일관성X: c.n >= OO_RULES.minUnit ? n2(c.x) : '', 효과성Y: c.n >= OO_RULES.minUnit ? n2(c.y) : '', ...(c.n >= OO_RULES.minUnit ? sub(c.sub) : {}), 유형: c.type || '' })));
  add('단위별 유형', r.units.map((u) => ({ 그룹사: u.co, '본부(실)': u.hq, 팀: u.team, 수준: u.level, 응답: u.n, 일관성X: n2(u.x), 효과성Y: n2(u.y), ...sub(u.sub), 유형: u.type || '', 핵심처방: u.type ? OO_TYPES[u.type].key : '', 합산: u.merged.join(', ') })));
  add('문항 평균', OO_QUESTIONS.filter((q) => q.type === 'score').map((q) => ({ 문항: q.id.toUpperCase(), 영역: q.factor, 내용: q.text, 그룹평균: n2(r.group.items[q.id]), ...Object.fromEntries(r.companies.filter((c) => c.n >= OO_RULES.minUnit).map((c) => [c.co, n2(c.items[q.id])])) })));
  add('분포', r.distributions.map((d) => ({ 범위: d.scope, 문항: d.qid.toUpperCase(), 보기: d.option, 응답수: d.count, 비율: +d.pct.toFixed(1) })));
  add('교차 분석', r.cross.map((c) => ({ 구분: c.dim, 값: c.value, 응답: c.hidden ? '5명 미만' : c.n, 일관성X: n2(c.x), 효과성Y: n2(c.y) })));
  const coN = (co: string) => r.companies.find((c) => c.co === co)?.n ?? 0;
  add('서술형', r.texts.filter((t) => coN(t.scope) >= OO_RULES.minUnit).sort((a, b) => a.scope.localeCompare(b.scope, 'ko') || a.qid.localeCompare(b.qid) || a.text.localeCompare(b.text, 'ko')).map((t) => ({ 그룹사: t.scope, 문항: t.qid.toUpperCase(), 의견: t.text })));
  add('키워드', r.keywords.map((k) => ({ 범위: k.scope, 문항: k.qid.toUpperCase(), 낱말: k.word, 횟수: k.count })));
  if (r.participation) add('응답률', r.participation.byOrg.map((o) => ({ 그룹사: o.co, '본부(실)': o.hq, 팀: o.team, 대상: o.assigned, 참여: o.done, 응답률: `${pct(o.done, o.assigned)}%` })));
  XLSX.writeFile(wb, `SSI1on1_${r.session.id}${r.company ? '_' + r.company : ''}_분석_${stamp()}.xlsx`);
}

/** 개선 과제용 조직 목록: 팀 유형과 그 유형의 처방(방안 p.7)을 함께 넘김 */
function actionUnits(r: OoResult) {
  return r.units.filter((u) => u.level !== '회사').map((u) => ({
    unit: `${u.co}|${u.hq}|${u.level === '팀' ? u.team : ''}`, label: u.name, score: u.y,
    note: u.type ? `${u.type} · ${u.n}명` : `${u.n}명`, type: u.type || undefined, solutions: u.type ? OO_TYPES[u.type].solutions : undefined,
  }));
}

/** 그룹사 전체 현황 보고서(방안 p.8 STEP 2 산출물) — 인쇄·PDF용 */
function OoReport({ r, session, company, onClose }: { r: OoResult; session: SurveySession; company: string; onClose: () => void }) {
  const [actions, setActions] = useState<ActionItem[] | null>(null);
  useEffect(() => { api.listActions([session.id]).then(setActions).catch(() => setActions([])); }, [session.id]);
  const rate = r.participation ? pct(r.participation.done, r.participation.assigned) : null;
  const byType = OO_TYPE_ORDER.map((t) => ({ t, units: r.units.filter((u) => u.type === t) }));
  const kw = (qid: string) => r.keywords.filter((k) => k.scope === '그룹' && k.qid === qid).slice(0, 10);
  const end = new Date(Date.parse(session.endDate) + 86400000 * 30).toISOString().slice(0, 10);
  const fu = new Date(Date.parse(session.endDate) + 86400000 * 60).toISOString().slice(0, 10);
  return (
    <div className="stack s16 oo-report">
      <div className="row between no-print">
        <button className="back" onClick={onClose}><Icon name="back" className="icon sm" />분석 화면으로</button>
        <button className="btn sm" onClick={() => window.print()}><Icon name="download" className="icon sm" />인쇄 · PDF로 저장</button>
      </div>
      <article className="card pad-lg stack s24 print-report">
        <header className="stack s8">
          <span className="label">상상인그룹 인재경영실 · SSI 1on1</span>
          <h2 className="h2">{session.title} 현황 보고</h2>
          <p className="small muted">진단 기간 {fmtDay(session.startDate)}~{fmtDay(session.endDate)} · 범위 {company || '그룹 전체'} · 응답 {r.n}명{rate != null ? `(응답률 ${rate}%, ${r.participation!.done}/${r.participation!.assigned})` : ''} · 집계 기준 5명 이상 팀 단위, 개인 식별 불가</p>
        </header>

        <section className="stack s12">
          <h3 className="rep-h">1. 핵심 결과</h3>
          <p className="small">그룹 일관성은 <b>{f1(r.group.x)}점</b>(기준 {OO_RULES.xCut}점), 대화 효과성은 <b>{f2(r.group.y)}점</b>(기준 {OO_RULES.yCut.toFixed(1)}점)입니다. 유형을 나눈 {r.units.filter((u) => u.type).length}개 단위 중 최우선 개선 대상인 형식적 카운팅은 <b>{r.typeCounts['형식적 카운팅']}개</b>, 방치형 {r.typeCounts['방치형']}개, 착한 면담형 {r.typeCounts['착한 면담형']}개, Best Practice {r.typeCounts['Best Practice']}개입니다.</p>
          <Summary r={r} />
        </section>

        <section className="stack s12 rep-break">
          <h3 className="rep-h">2. 4분면 현황 맵</h3>
          <QuadMap r={r} />
        </section>

        <section className="stack s12 rep-break">
          <h3 className="rep-h">3. 유형별 단위와 처방</h3>
          {byType.map(({ t, units }) => (
            <div key={t} className="stack s8">
              <div className="row between"><b>{OO_TYPES[t].priority ? '★ ' : ''}{t} · {units.length}개 단위</b><span className="small muted">핵심 처방: {OO_TYPES[t].key}</span></div>
              {units.length ? <p className="small">{units.map((u) => `${u.name}(${u.n}명, X ${f1(u.x)} · Y ${f2(u.y)})`).join(' / ')}</p> : <p className="small faint">해당 단위 없음</p>}
              <ul className="small rep-ul">{OO_TYPES[t].solutions.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
          {r.unclassified.length > 0 && <p className="tiny faint">5명 미만이라 분류에서 뺀 응답: {r.unclassified.map((u) => `${u.name} ${u.n}명`).join(', ')}</p>}
        </section>

        <section className="stack s12">
          <h3 className="rep-h">4. 영역별 점수</h3>
          <Areas r={r} />
        </section>

        <section className="stack s12 rep-break">
          <h3 className="rep-h">5. 서술형 의견 키워드</h3>
          {(['q21', 'q22'] as const).map((id) => (
            <div key={id} className="stack s8">
              <b className="small">{id.toUpperCase()} {qText(id)}</b>
              {kw(id).length ? <div className="row" style={{ gap: 6 }}>{kw(id).map((k) => <span key={k.word} className="chip line">{k.word} {k.count}</span>)}</div> : <span className="small faint">2회 이상 나온 낱말이 없습니다.</span>}
            </div>
          ))}
        </section>

        <section className="stack s12">
          <h3 className="rep-h">6. 유형별 실행 현황</h3>
          {actions === null ? <p className="small faint">불러오는 중…</p> : <TypeRollup units={actionUnits(r)} actions={actions} />}
        </section>

        <section className="stack s8">
          <h3 className="rep-h">7. 다음 단계</h3>
          <ul className="small rep-ul">
            <li>결과 공유: {fmtDay(end)}까지 그룹사·본부 리더에게 리더 리포트 전달</li>
            <li>맞춤형 F/U: {fmtDay(fu)}까지 유형별 처방 실행(형식적 카운팅 최우선), 각 사 주도로 실행 완료 보고</li>
            <li>다음 진단: 다음 해 3월 같은 문항으로 다시 진단해 연도별 변화 비교</li>
          </ul>
        </section>
        <p className="tiny faint">출처: SSI Survey 1on1 응답({session.id}), 「1on1 운영 현황 분석 및 문화 정착 방안」(인재경영실, 2026.05.19) 산식·유형 기준</p>
      </article>
    </div>
  );
}

/** 유형별 실행 현황: 단위 수 · 과제를 정한 단위 · 모든 과제를 완료한 단위 */
export function TypeRollup({ units, actions }: { units: { unit: string; type?: string }[]; actions: ActionItem[] }) {
  const rows = OO_TYPE_ORDER.map((t) => {
    const us = units.filter((u) => u.type === t);
    const withA = us.filter((u) => actions.some((a) => a.unit === u.unit));
    const done = withA.filter((u) => actions.filter((a) => a.unit === u.unit).every((a) => a.status === '완료'));
    return { t, n: us.length, a: withA.length, d: done.length, items: actions.filter((a) => us.some((u) => u.unit === a.unit)).length };
  });
  return (
    <div className="tbl-wrap"><table>
      <thead><tr><th>유형</th><th className="r">단위</th><th className="r">과제를 정한 단위</th><th className="r">과제 수</th><th className="r">실행 완료 단위</th><th className="r">완료율</th></tr></thead>
      <tbody>{rows.map((x) => (
        <tr key={x.t}><td><TypeChip t={x.t} /></td><td className="r mono">{x.n}</td><td className="r mono">{x.a}</td><td className="r mono">{x.items}</td><td className="r mono">{x.d}</td><td className="r mono">{x.n ? `${pct(x.d, x.n)}%` : '–'}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
