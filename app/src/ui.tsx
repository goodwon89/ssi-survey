import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type ReactNode, type RefObject } from 'react';

/* ---------- 아이콘 (선형 24, stroke 1.8, currentColor) ---------- */
const P: Record<string, ReactNode> = {
  check: <path d="M20 6 9 17l-5-5" />,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>,
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  back: <path d="m15 18-6-6 6-6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  download: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M5 21h14" /></>,
  upload: <><path d="M12 21V9M7 14l5-5 5 5" /><path d="M5 3h14" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>,
  building: <><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3" /></>,
  shield: <><path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6Z" /><path d="m9 12 2 2 4-4" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4.5L3 9" /><path d="M3 4v5h5M4 13a8 8 0 0 0 14.6 4.5L21 15" /><path d="M21 20v-5h-5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>,
  file: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></>,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  chart: <><path d="M4 4v16h16" /><path d="M8 16v-4M12 16V8M16 16v-6" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4Z" /><path d="M8 9h8M8 12h5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
};
export function Icon({ name, className = 'icon' }: { name: keyof typeof P | string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

/* ---------- 텍스트: '다.' 뒤 문단 나눔 (기존 renderFormattedText와 동일 규칙) ---------- */
export function Paragraphs({ text, className }: { text?: string; className?: string }) {
  if (!text) return null;
  const parts = text.replace(/다\.(?=\s|$)/g, '다.\n\n').split('\n').map((p) => p.trim()).filter(Boolean);
  return (
    <div className={`stack s8 ${className || ''}`}>
      {parts.map((p, i) => <p key={i}>{p}</p>)}
    </div>
  );
}

/* ---------- 대화상자 공통: 포커스 가두기 · Esc 닫기 · 닫으면 원래 자리로 ---------- */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, onEsc?: () => void) {
  const escRef = useRef(onEsc);
  escRef.current = onEsc;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const first = box?.querySelector<HTMLElement>('[data-autofocus]') || box?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escRef.current) { e.preventDefault(); escRef.current(); return; }
      if (e.key !== 'Tab' || !box) return;
      const els = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!els.length) return;
      const a = els[0], z = els[els.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const body = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = body; prev?.focus?.(); };
  }, [open, ref]);
}

/**
 * 라디오 묶음 키보드 이동: 묶음 전체가 Tab 한 번, 화살표로 이동·선택(WAI-ARIA radio group).
 * 각 버튼에 rovingProps(i)를 펼쳐 넣는다.
 */
export function useRoving(count: number, selected: number, onPick: (i: number) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusIdx = selected >= 0 ? selected : 0;
  const onKeyDown = (e: RKeyboardEvent, i: number) => {
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % count
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + count) % count
      : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    refs.current[next]?.focus();
    onPick(next);
  };
  return (i: number) => ({
    ref: (el: HTMLButtonElement | null) => { refs.current[i] = el; },
    tabIndex: i === focusIdx ? 0 : -1,
    onKeyDown: (e: RKeyboardEvent) => onKeyDown(e, i),
  });
}

/* ---------- 대화상자 · 토스트 ---------- */
interface DialogOpts {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  /** 이 문구를 직접 입력해야 확인 버튼이 켜짐 */
  typeToConfirm?: string;
}
interface DialogState extends DialogOpts { resolve: (v: boolean) => void }

const Ctx = createContext<{
  alert: (title: string, message: string, confirmText?: string) => Promise<void>;
  confirm: (o: DialogOpts) => Promise<boolean>;
  toast: (msg: string, bad?: boolean) => void;
} | null>(null);

export function useUI() {
  const c = useContext(Ctx);
  if (!c) throw new Error('UIProvider 필요');
  return c;
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [typed, setTyped] = useState('');
  const [toastMsg, setToastMsg] = useState<{ msg: string; bad?: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const boxRef = useRef<HTMLDivElement>(null);

  const confirm = useCallback((o: DialogOpts) => new Promise<boolean>((resolve) => { setTyped(''); setDialog({ ...o, resolve }); }), []);
  const alert = useCallback(async (title: string, message: string, confirmText = '확인') => { await confirm({ title, message, confirmText }); }, [confirm]);
  const toast = useCallback((msg: string, bad?: boolean) => {
    setToastMsg({ msg, bad });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const close = (v: boolean) => { dialog?.resolve(v); setDialog(null); };
  useModal(boxRef, !!dialog, () => close(false));

  const blocked = !!dialog?.typeToConfirm && typed !== dialog.typeToConfirm;

  return (
    <Ctx.Provider value={{ alert, confirm, toast }}>
      {children}
      {dialog && (
        <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(false); }}>
          <div className="modal" role={dialog.cancelText ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-msg" ref={boxRef}>
            <div className="modal-h"><h2 id="dlg-title">{dialog.title}</h2></div>
            <div className="modal-b stack s16">
              <p className="pre muted" id="dlg-msg">{dialog.message}</p>
              {dialog.typeToConfirm && (
                <div className="field">
                  <label htmlFor="dlg-type">확인을 위해 '{dialog.typeToConfirm}'를 입력해 주세요.</label>
                  <input id="dlg-type" data-autofocus type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                </div>
              )}
            </div>
            <div className="modal-f">
              {dialog.cancelText && <button className="btn line" onClick={() => close(false)}>{dialog.cancelText}</button>}
              <button data-autofocus={dialog.typeToConfirm ? undefined : true} className={`btn ${dialog.danger ? 'danger' : ''}`} disabled={blocked} onClick={() => close(true)}>
                {dialog.confirmText || '확인'}
              </button>
            </div>
          </div>
        </div>
      )}
      {toastMsg && <div className={`toast ${toastMsg.bad ? 'bad' : ''}`} role="status">{toastMsg.msg}</div>}
    </Ctx.Provider>
  );
}

export function LoadBar({ on }: { on: boolean }) {
  return on ? <div className="loadbar" aria-hidden="true"><i /></div> : null;
}

/* ---------- 날짜 표기 (KST) ---------- */
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDay(iso: string) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}(${wd})`;
}
export function todayKST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function dday(end: string) {
  const t = new Date(todayKST() + 'T00:00:00Z').getTime();
  const e = new Date(end + 'T00:00:00Z').getTime();
  const n = Math.round((e - t) / 86400000);
  return n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`;
}
export function fmtDateTime(iso: string) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/* ---------- 공통 대화상자: Esc로 닫기, 포커스 가두기, 닫으면 원래 버튼으로 ---------- */
export function Modal({ title, onClose, children, footer, width, id = 'mdl' }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, true, onClose);
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={`${id}-h`} ref={ref} style={width ? { maxWidth: width } : undefined}>
        <div className="modal-h"><h2 id={`${id}-h`}>{title}</h2>
          <button type="button" className="icon-btn modal-x" onClick={onClose} aria-label="닫기"><Icon name="x" /></button></div>
        <div className="modal-b stack s16">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}
