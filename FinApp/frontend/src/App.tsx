import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';

// Route-level code splitting keeps the first load light on a Raspberry Pi served LAN.
const Overview = lazy(() => import('./pages/dashboard/Overview'));
const NetWorth = lazy(() => import('./pages/dashboard/NetWorth'));
const Allocation = lazy(() => import('./pages/dashboard/Allocation'));
const CurrentAssets = lazy(() => import('./pages/assets/CurrentAssets'));
const Retirement = lazy(() => import('./pages/assets/Retirement'));
const FixedDeposits = lazy(() => import('./pages/assets/FixedDeposits'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Liabilities = lazy(() => import('./pages/Liabilities'));
const Accumulation = lazy(() => import('./pages/planning/Accumulation'));
const Withdrawal = lazy(() => import('./pages/planning/Withdrawal'));
const Goals = lazy(() => import('./pages/planning/Goals'));
const Compare = lazy(() => import('./pages/planning/Compare'));
const PortfolioAnalytics = lazy(() => import('./pages/analytics/PortfolioAnalytics'));
const ExpenseAnalytics = lazy(() => import('./pages/analytics/ExpenseAnalytics'));
const HistoricalNetWorth = lazy(() => import('./pages/analytics/HistoricalNetWorth'));
const Reports = lazy(() => import('./pages/analytics/Reports'));
const People = lazy(() => import('./pages/settings/People'));
const AssetCategories = lazy(() => import('./pages/settings/AssetCategories'));
const ExpenseCategories = lazy(() => import('./pages/settings/ExpenseCategories'));
const Assumptions = lazy(() => import('./pages/settings/Assumptions'));
const Preferences = lazy(() => import('./pages/settings/Preferences'));
const Backup = lazy(() => import('./pages/settings/Backup'));

export function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Overview />} />
          <Route path="dashboard/net-worth" element={<NetWorth />} />
          <Route path="dashboard/allocation" element={<Allocation />} />
          <Route path="assets/current" element={<CurrentAssets />} />
          <Route path="assets/retirement" element={<Retirement />} />
          <Route path="assets/fixed-deposits" element={<FixedDeposits />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="liabilities" element={<Liabilities />} />
          <Route path="planning/accumulation" element={<Accumulation />} />
          <Route path="planning/withdrawal" element={<Withdrawal />} />
          <Route path="planning/goals" element={<Goals />} />
          <Route path="planning/compare" element={<Compare />} />
          <Route path="analytics/portfolio" element={<PortfolioAnalytics />} />
          <Route path="analytics/expenses" element={<ExpenseAnalytics />} />
          <Route path="analytics/net-worth" element={<HistoricalNetWorth />} />
          <Route path="analytics/reports" element={<Reports />} />
          <Route path="settings/people" element={<People />} />
          <Route path="settings/asset-categories" element={<AssetCategories />} />
          <Route path="settings/expense-categories" element={<ExpenseCategories />} />
          <Route path="settings/assumptions" element={<Assumptions />} />
          <Route path="settings/preferences" element={<Preferences />} />
          <Route path="settings/backup" element={<Backup />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
