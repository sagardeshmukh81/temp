import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { api } from './api';
import { inr, type NumberMode, type Numeric } from './format';
import type { AssetCategory, Assumption, ExpenseCategory, Institution, Person } from './types';

export interface Preferences {
  theme: 'light' | 'dark';
  number_format: NumberMode;
  show_paise: 'true' | 'false';
  household_name: string;
}

interface RefData {
  people: Person[];
  institutions: Institution[];
  assetCategories: AssetCategory[];
  expenseCategories: ExpenseCategory[];
  assumptions: Assumption[];
}

type ToastKind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

interface AppCtx extends RefData {
  prefs: Preferences;
  setPref: (key: keyof Preferences, value: string) => Promise<void>;
  reloadRef: () => Promise<void>;
  refLoaded: boolean;
  assumption: (key: string) => number | null;
  money: (v: Numeric, opts?: { mode?: NumberMode; paise?: boolean }) => string;
  toast: (message: string, kind?: ToastKind) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

const DEFAULT_PREFS: Preferences = { theme: 'light', number_format: 'compact', show_paise: 'false', household_name: 'My Household' };
const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp must be used inside <AppProvider>');
  return c;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(() => {
    try {
      return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem('finapp.prefs') || '{}') };
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [ref, setRef] = useState<RefData>({ people: [], institutions: [], assetCategories: [], expenseCategories: [], assumptions: [] });
  const [refLoaded, setRefLoaded] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const toastId = useRef(0);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    localStorage.setItem('finapp.prefs', JSON.stringify(prefs));
  }, [prefs]);

  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);

  const reloadRef = useCallback(async () => {
    try {
      const [people, institutions, assetCategories, expenseCategories, assumptions] = await Promise.all([
        api.get<Person[]>('/people'),
        api.get<Institution[]>('/institutions'),
        api.get<AssetCategory[]>('/asset-categories'),
        api.get<ExpenseCategory[]>('/expense-categories'),
        api.get<Assumption[]>('/assumptions'),
      ]);
      setRef({ people, institutions, assetCategories, expenseCategories, assumptions });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setRefLoaded(true);
    }
  }, [toast]);

  useEffect(() => {
    reloadRef();
    api
      .get<Partial<Preferences>>('/preferences')
      .then((p) => setPrefs((cur) => ({ ...cur, ...p })))
      .catch(() => undefined);
  }, [reloadRef]);

  const setPref = useCallback(
    async (key: keyof Preferences, value: string) => {
      setPrefs((p) => ({ ...p, [key]: value }));
      try {
        await api.put('/preferences', { values: { [key]: value } });
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    },
    [toast],
  );

  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...opts, resolve })), []);

  const value = useMemo<AppCtx>(() => {
    const amap = new Map(ref.assumptions.map((a) => [a.key, a.value]));
    return {
      ...ref,
      prefs,
      setPref,
      reloadRef,
      refLoaded,
      assumption: (key) => {
        const v = amap.get(key);
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      },
      money: (v, opts) => inr(v, opts?.mode ?? prefs.number_format, opts?.paise ?? prefs.show_paise === 'true'),
      toast,
      confirm,
    };
  }, [ref, prefs, setPref, reloadRef, refLoaded, toast, confirm]);

  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.kind === 'success' ? <CheckCircle2 size={18} strokeWidth={1.5} /> : t.kind === 'error' ? <AlertTriangle size={18} strokeWidth={1.5} /> : <Info size={18} strokeWidth={1.5} />}
            <span>{t.message}</span>
            <button className="icon-btn ghost" aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        ))}
      </div>
      {dialog && (
        <div className="overlay" onClick={() => close(false)}>
          <div className="dialog" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3>{dialog.title}</h3>
            <div className="dialog-body">{dialog.message}</div>
            <div className="dialog-actions">
              <button className="btn" onClick={() => close(false)} autoFocus>
                Cancel
              </button>
              <button className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>
                {dialog.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
