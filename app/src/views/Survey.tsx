import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { SCORE_LABEL_MAP, type Question, type SurveySession } from '../types';
import { Icon, Paragraphs, useModal, useRoving, useUI } from '../ui';
import type { StartTarget } from './Dashboard';
import { personalize } from '../personalize';
import { clearDraft, draftKey, loadDraft, saveDraft } from '../drafts';
import { isOneOnOne } from '../oneonone';

type Ans = string | number | string[];
const isEmpty = (v: Ans | undefined) => v === undefined || (Array.isArray(v) ? v.length === 0 : String(v).trim() === '');
const NONE = '진행한 적 없음';

interface Props {
  sessionId: string;
  target: StartTarget | null;
  me: { empId: string; name: string };
  onBack: () => void;
  onDone: (sessionId: string) => void;
  onAuthLost: () => void;
}

const pledgeText = (oo: boolean) => `나는 이번 ${oo ? '1on1 진단' : '진단'}에 과장이나 편견 없이 솔직하고 성실하게 답할 것을 서약합니다.`;

// 응답 보호 안내 (익명 대신 실제 운영 방식 그대로)
const PROTECT_SHORT = '응답은 통계로만 보고하며, 응답 때문에 불이익을 받는 일은 없습니다.';
const protectLong = (multi: boolean) =>
  '응답은 통계로만 보고하며, 3명 미만 집단의 결과는 따로 공개하지 않습니다. ' +
  '개별 응답은 인재경영실 진단 담당자만 확인하고, 리더나 소속 조직에는 전달하지 않습니다. ' +
  (multi ? '평가 대상 리더에게도 누가 어떻게 응답했는지 알리지 않습니다. ' : '') +
  '응답 때문에 불이익을 받는 일은 없으니 평소 느끼신 그대로 답해 주세요.';

// SSI 1on1 — 「1on1 운영 현황 분석 및 문화 정착 방안」 p.4 운영 원칙
const OO_PROTECT_SHORT = '응답은 사번·이름과 분리해 저장하며, 5명 이상 모인 팀 단위로만 집계합니다. 평가에는 쓰지 않습니다.';
const OO_PROTECT_LONG =
  '응답 내용은 사번·이름 없이 소속과 직위만 남겨 저장하고, 누가 참여했는지는 따로 기록합니다. 두 기록은 서로 이어지지 않습니다. ' +
  '결과는 5명 이상 모인 팀 단위로만 보며, 5명이 안 되는 팀은 본부로 합쳐 봅니다. 리더에게 누가 어떻게 답했는지 알리지 않고, 평가에도 쓰지 않습니다. ' +
  '최근 3개월 동안 실제로 겪은 그대로 답해 주세요.';

interface Part { title: string; subtitle?: string; start: number; end: number }
/** 영역(섹션)별로 한 화면씩. 섹션 정보가 없으면 12문항씩 */
function partsOf(s: SurveySession): Part[] {
  const n = s.questions.length;
  const hs = [...(s.sectionHeaders || [])].filter((h) => h.startIndex >= 0 && h.startIndex < n).sort((a, b) => a.startIndex - b.startIndex);
  if (hs.length >= 2) {
    const parts = hs.map((h, i) => ({ title: h.title, subtitle: h.subtitle, start: h.startIndex, end: i + 1 < hs.length ? hs[i + 1].startIndex : n }));
    if (parts[0].start > 0) parts.unshift({ title: '시작', subtitle: '', start: 0, end: parts[0].start });
    return parts.filter((p) => p.end > p.start);
  }
  if (n <= 15) return [{ title: hs[0]?.title || '문항', subtitle: hs[0]?.subtitle, start: 0, end: n }];
  const out: Part[] = [];
  for (let i = 0; i < n; i += 12) out.push({ title: `${out.length + 1}부`, start: i, end: Math.min(n, i + 12) });
  return out;
}

export default function Survey({ sessionId, target, me, onBack, onDone, onAuthLost }: Props) {
  const ui = useUI();
  const [session, setSession] = useState<SurveySession | null>(null);
  const [answers, setAnswers] = useState<Record<string, Ans>>({});
  const [pledged, setPledged] = useState(false);
  const [oathOpen, setOathOpen] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [restored, setRestored] = useState(0);
  const [serverSaved, setServerSaved] = useState('');
  const qRefs = useRef<Record<string, HTMLElement | null>>({});
  const topRef = useRef<HTMLDivElement>(null);
  const oathRef = useRef<HTMLDivElement>(null);
  const key = draftKey(me.empId, sessionId, target?.empId, target?.relation);
  const targetKey = target ? `${target.empId}|${target.relation}` : '';
  const startedAt = useRef<string>('');
  const dirty = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const s = await api.getSession(sessionId);
        if (s.questions.some((q) => q.text.includes('예시 문항입니다.'))) {
          await ui.alert('진단 불가', '이 진단에는 아직 실제 문항이 등록되지 않았습니다. 인재경영실에 문의해 주세요.');
          return onBack();
        }
        const valid = new Set(s.questions.map((q) => q.id));
        let d: { answers: Record<string, Ans>; startedAt?: string; pledged?: boolean } | null = loadDraft(key);
        // 이 기기에 없으면 서버 임시저장(Group Survey만 — 1on1은 익명 원칙상 기기 안에만 둠)
        if ((!d || !Object.keys(d.answers).length) && !isOneOnOne(s)) {
          const sd = await api.loadDraft(s.id, targetKey).catch(() => null);
          if (sd) d = { answers: sd.answers, startedAt: sd.startedAt, pledged: sd.pledged };
        }
        if (!alive) return;
        let wasPledged = false;
        if (d) {
          const kept = Object.fromEntries(Object.entries(d.answers || {}).filter(([k]) => valid.has(k)));
          setAnswers(kept);
          startedAt.current = d.startedAt || '';
          setRestored(Object.keys(kept).length);
          wasPledged = !!d.pledged || Object.keys(kept).length > 0;
          // 이어쓰기면 처음 비어 있는 문항이 있는 영역부터
          const firstEmpty = s.questions.findIndex((q) => !q.optional && isEmpty(kept[q.id]));
          if (firstEmpty > 0) setPage(Math.max(0, partsOf(s).findIndex((p) => firstEmpty >= p.start && firstEmpty < p.end)));
        }
        setPledged(wasPledged);
        setOathOpen(!wasPledged);
        setSession(s);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'AUTH') return onAuthLost();
        await ui.alert('진단 불가', (e as Error).message);
        onBack();
      }
    })();
    return () => { alive = false; };
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const parts = useMemo(() => (session ? partsOf(session) : []), [session]);
  const required = useMemo(() => (session ? session.questions.filter((q) => !q.optional) : []), [session]);
  const total = required.length;
  const answered = useMemo(() => required.filter((q) => !isEmpty(answers[q.id])).length, [answers, required]);
  const pct = total ? Math.round((answered / total) * 100) : 0;
  const missing = required.filter((q) => isEmpty(answers[q.id]));
  const partOfIdx = (i: number) => parts.findIndex((p) => i >= p.start && i < p.end);
  const partDone = (p: Part) => session!.questions.slice(p.start, p.end).every((q) => q.optional || !isEmpty(answers[q.id]));

  const set = (id: string, v: Ans) => { dirty.current = true; setAnswers((a) => ({ ...a, [id]: v })); };
  // 복수 선택: '진행한 적 없음'은 다른 보기와 함께 고를 수 없음
  const toggle = (id: string, o: string) => { dirty.current = true; setAnswers((a) => {
    const cur = Array.isArray(a[id]) ? (a[id] as string[]) : [];
    let next = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o];
    if (o === NONE && next.includes(NONE)) next = [NONE];
    else next = next.filter((x) => x !== NONE);
    return { ...a, [id]: next };
  }); };

  // 고를 때마다 이 기기에 임시저장
  useEffect(() => {
    if (!session || (!Object.keys(answers).length && !pledged)) return;
    saveDraft(key, { answers, startedAt: startedAt.current, pledged });
  }, [answers, pledged, session, key]);

  // Group Survey: 5초 동안 변화가 없으면 서버에도 저장(다른 기기·브라우저에서 이어쓰기)
  useEffect(() => {
    if (!session || isOneOnOne(session) || !dirty.current) return;
    const t = window.setTimeout(() => {
      api.saveDraft({ sessionId: session.id, targetKey, answers, pledged, startedAt: startedAt.current })
        .then((r) => { if (r) { dirty.current = false; setServerSaved(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })); } })
        .catch(() => { /* 다음 변경 때 다시 */ });
    }, 5000);
    return () => window.clearTimeout(t);
  }, [answers, session]); // eslint-disable-line react-hooks/exhaustive-deps

  const startAnswering = () => {
    if (!startedAt.current) startedAt.current = new Date().toISOString();
    dirty.current = true;
    setOathOpen(false);
  };
  useModal(oathRef, oathOpen, () => { setOathOpen(false); onBack(); });

  const goPage = (n: number, focusId?: string) => {
    setPage(n);
    window.setTimeout(() => {
      const el = focusId ? qRefs.current[focusId] : topRef.current;
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (focusId) el?.querySelector<HTMLElement>('button[tabindex="0"], button, textarea')?.focus({ preventScroll: true });
    }, 30);
  };

  const leave = () => {
    if (answered > 0) ui.toast(`응답 ${answered}개를 임시저장했습니다. 다시 열면 이어서 작성합니다.`);
    onBack();
  };

  const submit = async () => {
    if (!session || busy) return;
    if (!pledged) { setOathOpen(true); return; }
    if (missing.length) {
      setShowMissing(true);
      const first = missing[0];
      const idx = session.questions.indexOf(first);
      const label = isOneOnOne(session) ? first.id.replace('q', 'Q') : `${idx + 1}번`;
      await ui.alert('답하지 않은 문항이 있습니다', `${missing.length}개 문항이 비어 있습니다. 첫 번째 빈 문항(${label})으로 이동합니다.`);
      goPage(partOfIdx(idx), first.id);
      return;
    }
    const ok = await ui.confirm({
      title: '제출할까요?',
      message: '제출하면 답을 고치거나 되돌릴 수 없습니다.',
      confirmText: '제출하기',
      cancelText: '다시 보기',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.submit({ sessionId: session.id, targetEmpId: target?.empId, relation: target?.relation, answers, startedAt: startedAt.current || undefined });
      clearDraft(key);
      onDone(session.id);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AUTH') {
        await ui.alert('다시 로그인해 주세요', '로그인이 만료되었습니다.\n작성하던 응답은 임시저장되어 있습니다. 다시 로그인한 뒤 같은 진단을 열면 이어서 제출할 수 있습니다.');
        onAuthLost();
      }
      else await ui.alert('제출하지 못했습니다', e instanceof ApiError ? e.message : '잠시 후 다시 [제출하기]를 눌러 주세요. 응답은 그대로 남아 있습니다.');
    } finally { setBusy(false); }
  };

  if (!session) return <div className="empty">불러오는 중…</div>;

  const multi = session.surveyType === '다면';
  const oo = isOneOnOne(session);
  const shortProtect = oo ? OO_PROTECT_SHORT : PROTECT_SHORT;
  const part = parts[page] || parts[0];
  const last = page >= parts.length - 1;
  const hasScore = session.questions.some((q) => q.type === 'score');

  return (
    <>
      <div className="side-progress" aria-hidden="true">
        <div className="row between small"><b>{part.title}</b><span className="mono" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>{answered}/{total} · {pct}%</span></div>
        <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="survey">
        <aside className="survey-side" aria-label="진단 안내">
          <div className="card tight stack s8">
            <span className="label">참여자</span>
            <b style={{ fontSize: 17 }}>{me.name} 님</b>
            {target && (
              <>
                <div className="divider" style={{ margin: '8px 0' }} />
                <span className="label">평가 대상</span>
                <div className="row"><span className="chip">{target.relation}</span><b>{target.name}</b>{target.position && <span className="small faint">{target.position}</span>}</div>
              </>
            )}
          </div>

          <nav className="card tight stack s8 hide-m" aria-label="영역">
            <div className="row between"><b className="small">진행 상황</b><span className="small mono" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>{pct}%</span></div>
            <div className="bar"><i style={{ width: `${pct}%` }} /></div>
            {parts.length > 1 && (
              <ol className="part-list">
                {parts.map((p, i) => (
                  <li key={i}>
                    <button type="button" aria-current={i === page ? 'step' : undefined} onClick={() => goPage(i)}>
                      <span className={`dot ${partDone(p) ? 'done' : ''}`} aria-hidden="true">{partDone(p) ? <Icon name="check" className="icon xs" /> : i + 1}</span>
                      <span>{p.title.replace(/^Part \d+ : /, '')}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <span className="tiny faint">필수 {total}문항 중 {answered}개 응답{oo ? ' · 서술형은 선택' : ''}</span>
          </nav>

          <div className="banner ok hide-m" style={{ flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            <span className="row" style={{ gap: 6 }}><Icon name="shield" className="icon sm" />응답 보호</span>
            <span style={{ fontWeight: 500, color: 'var(--text-2)' }}>{shortProtect}</span>
          </div>

          <button className="back" onClick={leave}><Icon name="back" className="icon sm" />진단 목록으로</button>
        </aside>

        <div className="survey-main" ref={topRef}>
          {page === 0 && (
            <header className="stack s12 survey-head">
              <span className="label">{oo ? 'SSI 1on1 · 익명 진단' : multi ? '리더십 다면진단' : session.type}</span>
              <h1>{session.title}</h1>
              {restored > 0 && <p className="banner info small" role="status">작성하던 응답 {restored}개를 불러왔습니다.</p>}
              <details className="intro">
                <summary>진단 안내{hasScore ? '·척도' : ''} 보기</summary>
                <div className="stack s12">
                  <Paragraphs text={session.description} className="muted small" />
                  {session.guidanceText && <Paragraphs text={session.guidanceText} className="muted small" />}
                  {hasScore && (
                    <div className="scale-guide" aria-label="6점 척도">
                      {[1, 2, 3, 4, 5, 6].map((n) => <div key={n}><b>{n}점</b>{SCORE_LABEL_MAP[n]}</div>)}
                    </div>
                  )}
                </div>
              </details>
            </header>
          )}

          {target && page === 0 && (
            <p className="target-line"><Icon name="target" className="icon sm" /><span><b>{target.name}</b> 님에 대해 <b>{target.relation}</b>(으)로 답합니다.</span></p>
          )}

          <div className="section-head" id="part-h">
            <span className="tiny faint mono">{parts.length > 1 ? `영역 ${page + 1}/${parts.length}` : ''}</span>
            <h2>{part.title}</h2>
            {part.subtitle && <p>{part.subtitle}</p>}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); if (last) submit(); else goPage(page + 1); }} noValidate aria-labelledby="part-h">
            {session.questions.slice(part.start, part.end).map((q, k) => (
              <QuestionBlock key={q.id} q={q} idx={part.start + k} oo={oo} multi={multi} target={target}
                val={answers[q.id]} missing={showMissing && !q.optional && isEmpty(answers[q.id])}
                set={set} toggle={toggle} refCb={(el) => { qRefs.current[q.id] = el; }} />
            ))}

            <div className="pager">
              {page > 0 ? <button type="button" className="btn line" onClick={() => goPage(page - 1)}><Icon name="back" className="icon sm" />이전 영역</button> : <span />}
              <span className="small faint mono" aria-live="polite">{answered}/{total}{serverSaved ? ` · ${serverSaved} 저장` : ''}</span>
              {last
                ? <button type="submit" className="btn" disabled={busy}>{busy ? '제출하는 중…' : '제출하기'}</button>
                : <button type="submit" className="btn">다음 영역<Icon name="chevron" className="icon sm" /></button>}
            </div>
            {last && <p className="tiny faint center">응답은 고를 때마다 임시저장됩니다. 제출이 몰리면 자동으로 다시 보냅니다.</p>}
          </form>
        </div>
      </div>

      {oathOpen && (
        <div className="modal-bg">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="oath-h" ref={oathRef}>
            <div className="modal-h"><h2 id="oath-h">시작하기 전에</h2></div>
            <div className="modal-b stack s16">
              <p className="muted">{oo ? 'SSI 1on1 진단은 1on1이 정해진 주기로 열리는지, 대화가 실제로 도움이 되는지를 팀 단위로 살펴 개선 방향을 정하기 위한 진단입니다.' : '이 진단은 임직원의 솔직한 의견을 바탕으로 조직문화와 리더십을 개선하기 위해 실시합니다.'}</p>
              <div className="banner info" style={{ fontWeight: 500 }}><span>{oo ? OO_PROTECT_LONG : protectLong(multi)}</span></div>
              <label className={`pledge ${pledged ? 'on' : ''}`}>
                <input type="checkbox" checked={pledged} onChange={(e) => setPledged(e.target.checked)} data-autofocus />
                <span>{pledgeText(oo)}</span>
              </label>
              <p className="tiny faint">한 번 서약하면 이 진단을 다시 열 때는 묻지 않습니다.</p>
            </div>
            <div className="modal-f">
              <button className="btn line" onClick={() => { setOathOpen(false); onBack(); }}>돌아가기</button>
              <button className="btn" disabled={!pledged} onClick={startAnswering}><Icon name="shield" className="icon sm" />시작하기</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function QuestionBlock({ q, idx, oo, multi, target, val, missing, set, toggle, refCb }: {
  q: Question; idx: number; oo: boolean; multi: boolean; target: StartTarget | null; val: Ans | undefined; missing: boolean;
  set: (id: string, v: Ans) => void; toggle: (id: string, o: string) => void; refCb: (el: HTMLElement | null) => void;
}) {
  const maxLen = q.maxLength || 500;
  const scores = [1, 2, 3, 4, 5, 6];
  const opts = q.options || [];
  const scoreRov = useRoving(6, typeof val === 'number' ? val - 1 : -1, (i) => set(q.id, i + 1));
  const choiceRov = useRoving(opts.length, opts.indexOf(String(val ?? '')), (i) => set(q.id, opts[i]));
  return (
    <section className={`q ${missing ? 'missing' : ''}`} ref={refCb} aria-labelledby={`qt-${q.id}`}>
      <div className="q-head">
        <span className="q-num">{oo ? q.id.replace('q', 'Q') : String(idx + 1).padStart(2, '0')}</span>
        <p className="q-text" id={`qt-${q.id}`}>{personalize(q.text, multi ? target : null)}{q.optional && <span className="chip line" style={{ marginLeft: 8 }}>선택</span>}{q.type === 'multi' && <span className="chip line" style={{ marginLeft: 8 }}>복수 선택</span>}</p>
      </div>

      {q.type === 'score' && (
        <>
          <div className="scale" role="radiogroup" aria-labelledby={`qt-${q.id}`} aria-required="true">
            {scores.map((n, i) => (
              <button key={n} type="button" role="radio" aria-checked={val === n} onClick={() => set(q.id, n)} aria-label={`${n}점 ${SCORE_LABEL_MAP[n]}`} {...scoreRov(i)}>
                <b>{n}</b><span>{SCORE_LABEL_MAP[n]}</span>
              </button>
            ))}
          </div>
          <div className="scale-ends" aria-hidden="true"><span>전혀 그렇지 않다</span><span>매우 그렇다</span></div>
        </>
      )}

      {q.type === 'choice' && (
        <div className="choices" role="radiogroup" aria-labelledby={`qt-${q.id}`}>
          {opts.map((o, i) => (
            <button key={o} type="button" role="radio" aria-checked={val === o} onClick={() => set(q.id, o)} {...choiceRov(i)}>{o}</button>
          ))}
        </div>
      )}

      {q.type === 'multi' && (
        <div className="choices" role="group" aria-labelledby={`qt-${q.id}`}>
          {opts.map((o) => {
            const on = Array.isArray(val) && val.includes(o);
            return <button key={o} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(q.id, o)}>{on && <Icon name="check" className="icon sm" />}{o}</button>;
          })}
        </div>
      )}

      {q.type === 'text' && (
        <div className="textarea-wrap">
          <textarea aria-labelledby={`qt-${q.id}`} placeholder={oo ? '떠오르는 대로 짧게 적어 주세요. 비워 두어도 됩니다.' : '자유롭게 적어 주세요.'} maxLength={maxLen} value={String(val ?? '')} onChange={(e) => set(q.id, e.target.value.slice(0, maxLen))} aria-invalid={missing || undefined} />
          <span className={`counter ${String(val ?? '').length >= maxLen ? 'warn' : ''}`}>{String(val ?? '').length} / {maxLen}자</span>
        </div>
      )}
      {missing && <p className="q-missing">아직 응답하지 않은 문항입니다.</p>}
    </section>
  );
}
