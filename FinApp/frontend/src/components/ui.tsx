import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, Inbox, Loader2, Search, X } from 'lucide-react';
import { plainNumber, toNum } from '../lib/format';

export const ICON = { size: 18, strokeWidth: 1.5 } as const;

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      <div className="spacer" />
      {children && <div className="row wrap no-print">{children}</div>}
    </div>
  );
}

export function Card({ title, sub, actions, children, flush, className = '' }: {
  title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string;
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          <div className="spacer" />
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

const MOTIF = [10, 16, 12, 22, 18, 28];

export function Kpi({ label, value, foot, hero, title }: { label: string; value: ReactNode; foot?: ReactNode; hero?: boolean; title?: string }) {
  return (
    <div className={`card kpi ${hero ? 'hero' : ''}`} title={title}>
      <div className="label">{label}</div>
      <div className="kpi-value">{value}</div>
      {foot && <div className="kpi-foot">{foot}</div>}
      <div className="motif" aria-hidden>
        {MOTIF.map((h, i) => (
          <span key={i} style={{ height: h }} />
        ))}
      </div>
    </div>
  );
}

export function Pill({ tone = 'brand', children }: { tone?: 'pos' | 'neg' | 'warn' | 'info' | 'brand'; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function PositionBadge({ type }: { type: 'actual' | 'historical' | 'projected' }) {
  const text = { actual: 'Actual', historical: 'Historical', projected: 'Projected · hypothetical' }[type];
  return <span className={`badge-type ${type}`}>{text}</span>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state">
      <Loader2 {...ICON} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
      <div>{label}</div>
      <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="state error">
      <AlertCircle {...ICON} />
      <div>{error}</div>
      {onRetry && (
        <button className="btn btn-sm" style={{ marginTop: 12 }} onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ children = 'Nothing here yet.' }: { children?: ReactNode }) {
  return (
    <div className="state">
      <Inbox {...ICON} />
      <div>{children}</div>
    </div>
  );
}

/** Renders loading / error states around async content. */
export function Async<T>({ state, children }: { state: { data: T | undefined; loading: boolean; error: string | null; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (state.data === undefined) return <Loading />;
  return <>{children(state.data)}</>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} className={value === i.value ? 'on' : ''} onClick={() => onChange(i.value)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, items, ariaLabel }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; ariaLabel?: string }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {items.map((i) => (
        <button key={i.value} type="button" className={value === i.value ? 'on' : ''} aria-pressed={value === i.value} onClick={() => onChange(i.value)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Drawer({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" style={wide ? { width: 'min(860px, 100vw)' } : undefined} onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <div className="spacer" />
          <button className="icon-btn ghost" aria-label="Close" onClick={onClose}>
            <X {...ICON} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </div>
  );
}

export function Field({ label, hint, error, children, full }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; full?: boolean }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}</label>
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

/** Rupee input that keeps the exact typed string (sent to the API as a decimal string). */
export function MoneyInput({ value, onChange, placeholder, id, allowEmpty = true }: { value: string; onChange: (v: string) => void; placeholder?: string; id?: string; allowEmpty?: boolean }) {
  const [focus, setFocus] = useState(false);
  const shown = focus ? value : value === '' ? '' : plainNumber(value);
  return (
    <div className="input-affix">
      <span>₹</span>
      <input
        id={id}
        inputMode="decimal"
        value={shown}
        placeholder={placeholder ?? (allowEmpty ? 'Not set' : '0')}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => {
          const raw = e.target.value.replace(/[,\s₹]/g, '');
          if (raw === '' || /^-?\d*\.?\d{0,2}$/.test(raw)) onChange(raw);
        }}
      />
    </div>
  );
}

export function PercentInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="input-affix suffix">
      <input
        inputMode="decimal"
        value={value}
        placeholder={placeholder ?? 'Not set'}
        onChange={(e) => {
          const raw = e.target.value.replace(/[%\s]/g, '');
          if (raw === '' || /^-?\d*\.?\d{0,4}$/.test(raw)) onChange(raw);
        }}
      />
      <span>%</span>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <Search size={15} strokeWidth={1.5} />
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-label={placeholder} />
    </div>
  );
}

export function Progress({ value }: { value: number | string | null }) {
  const n = Math.max(0, Math.min(100, toNum(value) ?? 0));
  return (
    <div className="progress" role="progressbar" aria-valuenow={n} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${n}%` }} />
    </div>
  );
}

/** Slider + numeric input pair (spec 4.7: every slider has a numeric input). */
export function SliderInput({ label, value, onChange, min, max, step, format, suffix, prefix }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number;
  format?: (v: number) => string; suffix?: string; prefix?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw: string) => {
    const n = Number(raw.replace(/[,₹%\s]/g, ''));
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setText(String(value));
  };
  return (
    <div className="field">
      <div className="row">
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>{label}</label>
        <div className="spacer" />
        {format && <span className="small muted num">{format(value)}</span>}
      </div>
      <div className="slider-row">
        <div>
          <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
          {format && (
            <div className="scale">
              <span>{format(min)}</span>
              <span>{format(max)}</span>
            </div>
          )}
        </div>
        <div className={`input-affix ${suffix ? 'suffix' : ''}`}>
          {prefix && <span>{prefix}</span>}
          <input
            inputMode="decimal"
            aria-label={`${label} value`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value.replace(/[,₹%\s]/g, ''));
              if (Number.isFinite(n) && n >= min && n <= max && e.target.value.trim() !== '') onChange(n);
            }}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
          />
          {suffix && <span>{suffix}</span>}
        </div>
      </div>
    </div>
  );
}

export function TrendPill({ value, suffix = '%' }: { value: number | null; suffix?: string }) {
  if (value === null || !Number.isFinite(value)) return null;
  const tone = value > 0 ? 'pos' : value < 0 ? 'neg' : 'info';
  return <Pill tone={tone}>{`${value > 0 ? '▲' : value < 0 ? '▼' : ''} ${Math.abs(value).toFixed(1)}${suffix}`}</Pill>;
}
