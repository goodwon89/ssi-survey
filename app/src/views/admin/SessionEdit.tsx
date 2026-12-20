import { useState, type ChangeEvent } from 'react';
import { ApiError } from '../../api';
import { downloadQuestionTemplate, parseQuestions } from '../../excel';
import { CULTURE_HEADERS, LEADERSHIP_HEADERS, PRESETS } from '../../seed';
import { isOneOnOne, OO_PRESET } from '../../oneonone';
import type { SectionHeader, SurveySession } from '../../types';
import { Icon, useUI } from '../../ui';
import { suggestKey } from './suggestKey';
import { api, type RemindStatus } from '../../api';
import { fmtDay } from '../../ui';
import { useEffect } from 'react';

interface Props {
  initial: SurveySession;
  sessions: SurveySession[];
  onBack: () => void;
  onSaved: (s: SurveySession[]) => void;
}

export default function SessionEdit({ initial, sessions, onBack, onSaved }: Props) {
  const ui = useUI();
  const [s, setS] = useState<SurveySession>(initial);
  const [busy, setBusy] = useState(false);
  const [hTitle, setHTitle] = useState('');
  const [hSub, setHSub] = useState('');
  const [hIdx, setHIdx] = useState<number[]>([]);
  const [presetMsg, setPresetMsg] = useState('');

  // 저장된 적 있는 세션이면 키 수정 불가
  const exists = !!initial.createdAt && sessions.some((x) => x.id === initial.id);
  const up = (p: Partial<SurveySession>) => setS((v) => ({ ...v, ...p }));
  const flash = (m: string) => { setPresetMsg(m); window.setTimeout(() => setPresetMsg(''), 5000); };
  const oo = isOneOnOne(s);
  const locked = (initial.responses ?? 0) > 0; // 응답이 들어온 회차: 문항·분류·구분 잠금(서버도 막음)

  const loadDefault = async (kind: '조직문화' | '리더십') => {
    if (s.questions.length) {
      const ok = await ui.confirm({ title: '27년 기본 문항 불러오기', message: `현재 구성된 문항 ${s.questions.length}개와 영역 제목를 '27년 ${kind} 기본 문항으로 바꿉니다.`, confirmText: '바꾸기', cancelText: '취소' });
      if (!ok) return;
    }
    const p = PRESETS[kind];
    up({
      questions: [...p.questions],
      sectionHeaders: [...p.sectionHeaders],
      type: s.type || p.type,
      surveyType: p.surveyType,
      description: s.description || p.description,
      guidanceText: s.guidanceText || p.guidanceText,
    });
    ui.toast(`${p.questions.length}개 문항과 영역 제목를 불러왔습니다. [저장]를 눌러 반영해 주세요.`);
  };

  const uploadQ = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const qs = await parseQuestions(f);
      if (!qs.length) return ui.alert('문항을 찾지 못했습니다', '[양식 다운로드]로 받은 양식에 문항을 채워 다시 올려 주세요.');
      up({ questions: qs });
      ui.alert('업로드 완료', `${qs.length}개의 문항이 임시 저장되었습니다. [저장]를 눌러 반영하세요.`);
    } catch { ui.alert('파일을 읽지 못했습니다', '엑셀 파일(.xlsx)인지 확인한 뒤 다시 올려 주세요.'); }
  };

  const preset = (headers: SectionHeader[], label: string) => {
    const total = s.questions.length;
    if (!total) return flash("먼저 상단의 '진단 문항 업로드'을 마친 후 프리셋을 로드하세요.");
    const hs = headers
      .map((h) => ({ ...h, questionIndices: (h.questionIndices || []).filter((i) => i < total) }))
      .filter((h) => h.startIndex < total && h.questionIndices.length > 0);
    up({ sectionHeaders: hs });
    flash(`${label} 기본 영역 제목 프리셋이 자동 적재되었습니다! 아래 [저장]를 눌러 최종 변경 사항을 반영해 주세요.`);
  };

  const addHeader = () => {
    if (!hTitle.trim()) return ui.alert('영역 제목이 필요합니다', '영역 제목을 입력해 주세요.');
    if (!s.questions.length) return ui.alert('문항이 없습니다', '영역을 나누기 전에 문항을 먼저 불러오거나 올려 주세요.');
    if (!hIdx.length) return ui.alert('문항을 골라 주세요', '이 영역에 넣을 문항을 하나 이상 골라 주세요.');
    const startIndex = Math.min(...hIdx);
    const next = (s.sectionHeaders || []).filter((h) => h.startIndex !== startIndex && h.title !== hTitle.trim());
    next.push({ startIndex, title: hTitle.trim(), subtitle: hSub.trim() || undefined, questionIndices: [...hIdx].sort((a, b) => a - b) });
    next.sort((a, b) => a.startIndex - b.startIndex);
    up({ sectionHeaders: next });
    setHTitle(''); setHSub(''); setHIdx([]);
    ui.alert('반영 완료', `Q${startIndex + 1} 문항 시작점의 영역 제목가 임시로 반영되었습니다.\n저장을 완료하려면 페이지 하단의 [저장] 버튼을 꼭 눌러주세요.`);
  };

  const save = async () => {
    const id = s.id.trim();
    if (!id) return ui.alert('회차 코드가 필요합니다', '회차 코드를 입력해 주세요. (예: C2027)');
    if (!exists && sessions.some((x) => x.id === id)) return ui.alert('이미 있는 코드입니다', `[${id}]는 이미 쓰고 있습니다. 다른 코드로 정해 주세요.`);
    if (!s.title.trim()) return ui.alert('제목이 필요합니다', '진단 제목을 입력해 주세요.');
    if (s.startDate > s.endDate) return ui.alert('기간을 확인해 주세요', '종료일이 시작일보다 빠릅니다.');
    if (!oo && !s.questions.length) return ui.alert('문항이 없습니다', "'27 기본 문항을 불러오거나 문항 엑셀을 올려 주세요.");
    setBusy(true);
    try {
      onSaved(await api.saveSession({ ...s, id, createdAt: s.createdAt || new Date().toISOString() }));
      ui.toast('저장했습니다.');
    } catch (e) { ui.alert('저장하지 못했습니다', e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const ownerOf = (i: number) => (s.sectionHeaders || []).find((h) => h.questionIndices?.includes(i) || (!h.questionIndices && h.startIndex === i));

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="back" className="icon sm" />목록으로 돌아가기</button>

      {locked && <div className="banner warn" role="status" style={{ marginBottom: 16 }}><span>응답이 <b>{initial.responses?.toLocaleString()}건</b> 들어온 회차입니다. 쌓인 응답과 분석이 어긋나지 않도록 <b>문항·진단 분류·구분은 바꿀 수 없고</b>, 제목·기간·안내문만 고칠 수 있습니다.</span></div>}
      <section className="card admin-section">
        <div className="row between"><h2>회차 설정</h2></div>
        <div className="grid g2">
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sid">회차 코드</label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input id="sid" type="text" className="mono" value={s.id} disabled={exists} placeholder="예: C2027"
                onChange={(e) => up({ id: e.target.value.replace(/[^a-zA-Z0-9\-_]/g, '').toUpperCase() })} />
              {!exists && <button type="button" className="btn sec2" onClick={() => up({ id: suggestKey(s, sessions.map((x) => x.id)) })}>코드 추천</button>}
            </div>
            <span className="help">{exists ? '저장한 회차는 코드를 바꿀 수 없습니다.' : '명단을 올리고 결과를 찾을 때 쓰는 이름표입니다. 조직문화 C2027, 리더십 L2027처럼 정하면 알아보기 쉽습니다.'}</span>
          </div>
          {!oo && <><div className="field">
            <label htmlFor="stype">진단 분류</label>
            <select id="stype" value={['조직문화', '리더십'].includes(s.type) ? s.type : '기타'} disabled={locked} onChange={(e) => up({ type: e.target.value === '기타' ? '' : e.target.value, surveyType: e.target.value === '리더십' ? '다면' : e.target.value === '조직문화' ? '일반' : s.surveyType, ...(exists ? {} : { id: suggestKey({ ...s, type: e.target.value, surveyType: e.target.value === '리더십' ? '다면' : '일반' }, sessions.map((x) => x.id)) }) })}>
              <option value="조직문화">조직문화</option><option value="리더십">리더십</option><option value="기타">기타(직접 입력)</option>
            </select>
            {!['조직문화', '리더십'].includes(s.type) && <input type="text" aria-label="진단 분류 직접 입력" value={s.type} disabled={locked} onChange={(e) => up({ type: e.target.value })} placeholder="예: 직무 몰입" style={{ marginTop: 6 }} />}
          </div>
          <div className="field">
            <label htmlFor="ssurv">진단 구분</label>
            <select id="ssurv" value={s.surveyType} disabled={locked} onChange={(e) => up({ surveyType: e.target.value as '일반' | '다면' })}>
              <option value="일반">일반진단 (본인 대상)</option>
              <option value="다면">다면진단 (피진단자 배정 방식)</option>
            </select>
          </div></>}
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="stitle">진단 제목</label>
            <input id="stitle" type="text" value={s.title} onChange={(e) => up({ title: e.target.value })} placeholder="진단 제목을 입력하세요" />
          </div>
          <div className="field">
            <label htmlFor="sstart">시작일</label>
            <input id="sstart" type="date" value={s.startDate} onChange={(e) => up({ startDate: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="send">종료일</label>
            <input id="send" type="date" value={s.endDate} onChange={(e) => up({ endDate: e.target.value })} />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sdesc">진단 설명 <span className="faint small">(응답 화면 [진단 안내 보기]에 나옵니다)</span></label>
            <textarea id="sdesc" value={s.description} onChange={(e) => up({ description: e.target.value })} placeholder="진단에 대한 안내 문구를 입력하세요" />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sguide">추가 안내문 <span className="faint small">(선택)</span></label>
            <textarea id="sguide" value={s.guidanceText || ''} onChange={(e) => up({ guidanceText: e.target.value })} placeholder="응답 방법 등 진단 설명 아래에 덧붙일 내용" />
          </div>
        </div>
      </section>

      <RemindSettings s={s} exists={exists} onToggle={(v) => up({ autoRemind: v })} />

      {oo && (
        <section className="card admin-section stack s16">
          <div className="row between">
            <div className="stack s8">
              <h2>SSI 1on1 문항 ({s.questions.length})</h2>
              <p className="small faint">「1on1 운영 현황 분석 및 문화 정착 방안」(인재경영실, 2026.05) 별첨 문항 그대로입니다. Q1~Q3·Q5(그룹사·소속·직위·근속)는 명단 값으로 채워 묻지 않습니다. 점수 산출과 팀 유형 분류가 문항 번호에 묶여 있어 여기서는 바꿀 수 없습니다.</p>
            </div>
            <button className="btn sm line" disabled={locked} onClick={() => { up({ questions: [...OO_PRESET.questions], sectionHeaders: [...(OO_PRESET.sectionHeaders || [])] }); ui.toast('기본 문항을 다시 불러왔습니다. [저장]를 눌러 반영해 주세요.'); }}>기본 문항 다시 불러오기</button>
          </div>
          <div className="scroll-box stack s8" tabIndex={0} role="region" aria-label="문항 목록">
            {s.questions.map((q) => (
              <div className="q-mini" key={q.id}>
                <span className="n">{q.id.replace('q', 'Q')}</span>
                <div style={{ minWidth: 0 }}>
                  <p>{q.text}</p>
                  <div className="row" style={{ marginTop: 4, gap: 4 }}><span className="chip">{q.area}</span>{q.type !== 'score' && q.options && <span className="chip line">{q.type === 'multi' ? '복수 선택' : '객관식'} · {q.options.join(' / ')}</span>}{q.optional && <span className="chip line">선택</span>}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!oo && <fieldset disabled={locked} className="plain-fieldset">
      <section className="card admin-section">
        <div className="row between">
          <h2>문항</h2>
          <button className="btn sm line" onClick={downloadQuestionTemplate}><Icon name="download" className="icon sm" />양식 다운로드</button>
        </div>
        <div className="grid g2" style={{ gap: 24 }}>
          <div className="stack s16">
            <div className="well stack s8">
              <b className="small">'27년 그룹 통일 문항 (엠아이텍·바스노바 포함 9개사 공통)</b>
              <p className="small muted">2026년 운영 문구 그대로, 문항 ID(q1~)도 같아서 연도별 비교가 됩니다.</p>
              <div className="btns">
                <button className="btn sm" onClick={() => loadDefault('조직문화')}>조직문화 44문항 불러오기</button>
                <button className="btn sm" onClick={() => loadDefault('리더십')}>리더십 31문항 불러오기</button>
              </div>
            </div>
            <p className="small muted">엑셀 파일을 업로드하여 진단 문항을 일괄 등록할 수 있습니다.<br /><b>형식: ID, Type, Text, Options(콤마 구분), 구분, 측정요소, 해석방향</b> — 뒤의 세 열은 결과 파일의 문항설명 시트에 쓰입니다(선택).</p>
            <label className="drop">
              <input type="file" accept=".xlsx,.xls" onChange={uploadQ} />
              <Icon name="upload" /><br />클릭하거나 파일을 드래그하세요
            </label>
          </div>
          <div className="stack s8">
            <b>현재 구성된 문항 ({s.questions.length})</b>
            <div className="scroll-box stack s8" tabIndex={0} role="region" aria-label="문항 목록">
              {s.questions.map((q, i) => (
                <div className="q-mini" key={q.id + i}>
                  <span className="n">{i + 1}</span>
                  <div style={{ minWidth: 0 }}>
                    <p>{q.text}</p>
                    <div className="row" style={{ marginTop: 4, gap: 4 }}><span className="chip">{q.type}</span>{q.options && q.type !== 'score' && <span className="chip line">{q.options.length} options</span>}<span className="chip line mono">{q.id}</span></div>
                  </div>
                </div>
              ))}
              {!s.questions.length && <div className="empty">등록된 문항이 없습니다.</div>}
            </div>
          </div>
        </div>
      </section>

      <section className="card admin-section">
        <div className="row between">
          <div className="stack s8">
            <h2>진단 영역 제목 (섹션 헤더) 관리</h2>
            {presetMsg ? <span className="banner info" role="status">{presetMsg}</span> : <p className="small faint">자주 쓰이는 기본 영역 제목 셋을 로드하거나 아래 폼으로 직접 구성해 주실 수 있습니다.</p>}
          </div>
          <div className="btns">
            <button className="btn sm sec2" onClick={() => preset(LEADERSHIP_HEADERS, '리더십')}>리더십 프리셋 자동 채우기</button>
            <button className="btn sm sec2" onClick={() => preset(CULTURE_HEADERS, '조직문화')}>조직문화 프리셋 자동 채우기</button>
          </div>
        </div>

        <div className="grid g2" style={{ gap: 24 }}>
          <div className="well stack s16">
            <b className="small">영역 제목 추가 및 수정</b>
            <div className="field">
              <label htmlFor="ht">영역 제목 대제목 (예: OHI 기반 평가)</label>
              <input id="ht" type="text" value={hTitle} onChange={(e) => setHTitle(e.target.value)} placeholder="예: Ⅰ. 리더십 역량 및 실천 진단" />
            </div>
            <div className="field">
              <label htmlFor="hs">영역 제목 설명 문구 / 소제목</label>
              <input id="hs" type="text" value={hSub} onChange={(e) => setHSub(e.target.value)} placeholder="예: 경영 및 조직 운영의 지향성과 리더십 정합성을 측정합니다." />
            </div>
            <div className="stack s8">
              <div className="row between">
                <span className="flabel">포함할 진단 문항 선택 ({hIdx.length}개 선택됨)</span>
                <div className="btns">
                  <button type="button" className="btn xs sec2" onClick={() => setHIdx(s.questions.map((_, i) => i))}>전체 선택</button>
                  <button type="button" className="btn xs line" onClick={() => setHIdx([])}>선택 해제</button>
                </div>
              </div>
              <div className="scroll-box check-list" style={{ maxHeight: 220, background: 'var(--surface)', borderRadius: 'var(--r-md)', border: '1px solid var(--border)', padding: 6 }}>
                {s.questions.map((q, i) => {
                  const owner = ownerOf(i);
                  return (
                    <label key={q.id + i}>
                      <input type="checkbox" checked={hIdx.includes(i)} onChange={(e) => setHIdx(e.target.checked ? [...hIdx, i] : hIdx.filter((x) => x !== i))} />
                      <span style={{ minWidth: 0 }}>
                        <b className="mono">Q{String(i + 1).padStart(2, '0')}</b>{owner && owner.title !== hTitle && <span className="chip line" style={{ marginLeft: 6 }}>소속: {owner.title}</span>}
                        <span className="faint" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.text}</span>
                      </span>
                    </label>
                  );
                })}
                {!s.questions.length && <div className="empty">등록된 문항이 없습니다.</div>}
              </div>
              <span className="help small faint">체크한 문항 목록 중 첫 번째 문항 위에 이 영역 제목(섹션 헤더)가 생성됩니다.</span>
            </div>
            <button type="button" className="btn sec2 block" onClick={addHeader}>영역 제목 임시 등록 및 적용</button>
          </div>

          <div className="stack s8">
            <b>등록 완료된 영역 제목 목록 ({s.sectionHeaders?.length || 0})</b>
            <div className="scroll-box stack s8" style={{ maxHeight: 460 }}>
              {(s.sectionHeaders || []).map((h) => (
                <div className="card tight flat stack s8" key={h.startIndex}>
                  <div className="row between">
                    <span className="chip line">Q{h.startIndex + 1} 문항에서 시작 · 총 {h.questionIndices?.length || 1}개 문항 커버</span>
                    <div className="btns">
                      <button className="btn xs ghost" onClick={() => { setHTitle(h.title); setHSub(h.subtitle || ''); setHIdx(h.questionIndices || [h.startIndex]); }}>불러오기</button>
                      <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => up({ sectionHeaders: (s.sectionHeaders || []).filter((x) => x.startIndex !== h.startIndex) })}>삭제</button>
                    </div>
                  </div>
                  <p className="tiny faint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>기초 시작문항: {s.questions[h.startIndex]?.text || `${h.startIndex + 1}번째 문항`}</p>
                  <div className="section-head" style={{ margin: 0 }}>
                    <h2 style={{ fontSize: 15 }}>{h.title}</h2>
                    {h.subtitle && <p>{h.subtitle}</p>}
                  </div>
                </div>
              ))}
              {!s.sectionHeaders?.length && (
                <div className="empty">
                  지정된 영역 제목가 없습니다.<br /><span className="small">[리더십 프리셋 자동 채우기] 또는 [조직문화 프리셋 자동 채우기] 버튼을 활용하거나 직접 좌측 폼으로 만들어 주실 수 있습니다.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      </fieldset>}

      <div className="btns" style={{ justifyContent: 'center', padding: '16px 0 32px' }}>
        <button className="btn line" onClick={onBack}>취소</button>
        <button className="btn" style={{ minWidth: 200 }} onClick={save} disabled={busy}>{busy ? '저장하는 중…' : '저장'}</button>
      </div>
    </>
  );
}

const STEP_LABEL: Record<string, string> = { open: '오픈 안내', d7: '마감 7일 전', d3: '마감 3일 전', d1: '마감 전날' };
function RemindSettings({ s, exists, onToggle }: { s: SurveySession; exists: boolean; onToggle: (v: boolean) => void }) {
  const [st, setSt] = useState<RemindStatus | null>(null);
  useEffect(() => { if (exists) api.remindPreview(s.id).then(setSt).catch(() => setSt(null)); }, [exists, s.id]);
  const day = (n: number | null) => (n === null ? s.startDate : new Date(Date.parse(s.endDate) - n * 86400000).toISOString().slice(0, 10));
  const oo = isOneOnOne(s);
  const plan = (oo ? [['open', null], ['d3', 3]] : [['open', null], ['d7', 7], ['d3', 3], ['d1', 1]]) as readonly (readonly [string, number | null])[];
  return (
    <section className="card admin-section stack s12">
      <div className="row between">
        <div className="stack s4">
          <h2>자동 독려 메일</h2>
          <p className="small muted">켜 두면 아래 날짜 오전 9시에 아직 참여하지 않은 사람에게만 메일을 보냅니다. 명단의 [이메일] 열이 있는 사람만 받습니다.{oo ? ' SSI 1on1은 운영 방안(독려 1~2회)에 맞춰 오픈 안내와 마감 3일 전 두 번만 보냅니다.' : ''}</p>
        </div>
        <label className="switch"><input type="checkbox" checked={!!s.autoRemind} onChange={(e) => onToggle(e.target.checked)} /><span>{s.autoRemind ? '켜짐' : '꺼짐'}</span></label>
      </div>
      <ul className={`remind-plan ${oo ? 'two' : ''}`}>
        {plan.map(([k, n]) => {
          const sent = st?.steps.find((x) => x.step === k)?.sent;
          return <li key={k}><span className="small strong">{STEP_LABEL[k]}</span><span className="small mono">{fmtDay(day(n))}</span><span className="tiny faint">{sent != null ? `${sent}통 보냄` : s.autoRemind ? '예정' : '-'}</span></li>;
        })}
      </ul>
      {st && <p className="tiny faint">지금 미참여 {st.pending}명 중 이메일 있음 {st.withEmail}명{st.quota != null ? ` · 오늘 남은 발송 ${st.quota}통` : ' · 메일 권한 승인 전'}. 문구는 [계정·권한 관리 → 안내 문구]에서 바꿉니다.</p>}
      {!exists && <p className="tiny faint">저장한 뒤부터 적용됩니다.</p>}
    </section>
  );
}
