import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Archive, BarChart3, Building2, Calculator, CircleDollarSign, FileBarChart, FolderTree, GitCompareArrows, Goal, HandCoins,
  History, Landmark, LayoutDashboard, LineChart, Menu, Moon, PiggyBank, PieChart, Receipt, Settings2, SlidersHorizontal,
  Sun, Tags, TrendingDown, TrendingUp, Users, Wallet,
} from 'lucide-react';
import { useApp } from '../lib/AppContext';
import { Seg } from './ui';

const I = { size: 17, strokeWidth: 1.5 };

export const NAV = [
  {
    section: 'Dashboard',
    items: [
      { to: '/dashboard', label: 'Financial Overview', icon: <LayoutDashboard {...I} /> },
      { to: '/dashboard/net-worth', label: 'Net Worth', icon: <CircleDollarSign {...I} /> },
      { to: '/dashboard/allocation', label: 'Asset Allocation', icon: <PieChart {...I} /> },
    ],
  },
  {
    section: 'Financial Management',
    items: [
      { to: '/assets/current', label: 'Current Assets & Banks', icon: <Wallet {...I} /> },
      { to: '/assets/retirement', label: 'Retirement Portfolio', icon: <PiggyBank {...I} /> },
      { to: '/assets/fixed-deposits', label: 'Fixed Deposits', icon: <Landmark {...I} /> },
      { to: '/expenses', label: 'Expenses', icon: <Receipt {...I} /> },
      { to: '/liabilities', label: 'Liabilities', icon: <TrendingDown {...I} /> },
    ],
  },
  {
    section: 'Planning & Simulation',
    items: [
      { to: '/planning/accumulation', label: 'Accumulation Planner', icon: <TrendingUp {...I} /> },
      { to: '/planning/withdrawal', label: 'Withdrawal Simulator', icon: <Calculator {...I} /> },
      { to: '/planning/goals', label: 'Financial Goals', icon: <Goal {...I} /> },
      { to: '/planning/compare', label: 'Scenario Comparison', icon: <GitCompareArrows {...I} /> },
    ],
  },
  {
    section: 'Analytics',
    items: [
      { to: '/analytics/portfolio', label: 'Portfolio Analytics', icon: <BarChart3 {...I} /> },
      { to: '/analytics/expenses', label: 'Expense Analytics', icon: <HandCoins {...I} /> },
      { to: '/analytics/net-worth', label: 'Historical Net Worth', icon: <LineChart {...I} /> },
      { to: '/analytics/reports', label: 'Financial Reports', icon: <FileBarChart {...I} /> },
    ],
  },
  {
    section: 'Settings',
    items: [
      { to: '/settings/people', label: 'Account Holders', icon: <Users {...I} /> },
      { to: '/settings/asset-categories', label: 'Asset Categories', icon: <FolderTree {...I} /> },
      { to: '/settings/expense-categories', label: 'Expense Categories', icon: <Tags {...I} /> },
      { to: '/settings/assumptions', label: 'Financial Assumptions', icon: <SlidersHorizontal {...I} /> },
      { to: '/settings/preferences', label: 'Preferences', icon: <Settings2 {...I} /> },
      { to: '/settings/backup', label: 'Backup & Restore', icon: <Archive {...I} /> },
    ],
  },
];

export function Layout() {
  const { prefs, setPref } = useApp();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const current = NAV.flatMap((s) => s.items).find((i) => i.to === loc.pathname);
  useEffect(() => {
    document.title = `${current?.label ?? 'FinApp'} · FinApp`;
  }, [current]);

  return (
    <div className="app">
      <nav className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="brand">
          <span className="brand-mark">
            <Building2 size={16} strokeWidth={1.8} />
          </span>
          <span>FinApp</span>
        </div>
        {NAV.map((s) => (
          <div className="nav-section" key={s.section}>
            <span className="label">{s.section}</span>
            {s.items.map((i) => (
              <NavLink key={i.to} to={i.to} end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {i.icon}
                {i.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {open && <div style={{ position: 'fixed', inset: 0, zIndex: 25 }} onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn mobile-only" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <Menu {...I} />
          </button>
          <div>
            <div className="label">{prefs.household_name}</div>
            <div style={{ fontWeight: 600 }}>{current?.label ?? ''}</div>
          </div>
          <div className="spacer" />
          <span className="small muted no-print" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <History size={14} strokeWidth={1.5} /> Data stays on this server
          </span>
          <Seg
            ariaLabel="Number format"
            value={prefs.number_format}
            onChange={(v) => setPref('number_format', v)}
            items={[
              { value: 'compact', label: '₹ L/Cr' },
              { value: 'full', label: '₹ Full' },
            ]}
          />
          <button
            className="icon-btn"
            aria-label="Toggle dark theme"
            title="Toggle theme"
            onClick={() => setPref('theme', prefs.theme === 'dark' ? 'light' : 'dark')}
          >
            {prefs.theme === 'dark' ? <Sun {...I} /> : <Moon {...I} />}
          </button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
