import { useState } from 'react';
import { Card, Field, PageHeader, Seg } from '../../components/ui';
import { useApp } from '../../lib/AppContext';
import { inr } from '../../lib/format';

export default function Preferences() {
  const { prefs, setPref, toast } = useApp();
  const [name, setName] = useState(prefs.household_name);
  return (
    <>
      <PageHeader title="Application Preferences" sub="Display settings. Stored on the server so every device on your network sees the same setup." />
      <div className="grid g2">
        <Card title="Display">
          <div className="stack">
            <Field label="Theme">
              <Seg value={prefs.theme} onChange={(v) => setPref('theme', v)} items={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
            </Field>
            <Field label="Amounts" hint={`Example: ${inr(27000000, prefs.number_format)} · ${inr(185000, prefs.number_format)}`}>
              <Seg value={prefs.number_format} onChange={(v) => setPref('number_format', v)} items={[{ value: 'compact', label: 'Lakh / crore (₹2.70 Cr)' }, { value: 'full', label: 'Full (₹2,70,00,000)' }]} />
            </Field>
            <Field label="Paise" hint="Show two decimals in full-format amounts">
              <Seg value={prefs.show_paise} onChange={(v) => setPref('show_paise', v)} items={[{ value: 'false', label: 'Hide' }, { value: 'true', label: 'Show' }]} />
            </Field>
          </div>
        </Card>
        <Card title="Household">
          <div className="stack">
            <Field label="Household name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => setPref('household_name', name).then(() => toast('Saved'))}>Save</button>
            <p className="small muted">Currency: Indian Rupee (INR), Indian numbering system. Financial data stays on this server and is never sent to external services.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
