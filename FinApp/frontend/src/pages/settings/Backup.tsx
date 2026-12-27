import { useRef, useState } from 'react';
import { DatabaseBackup, Download, HardDriveDownload, RotateCcw, Trash2, Upload } from 'lucide-react';
import { DataTable } from '../../components/DataTable';
import { Async, Card, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { useAsync } from '../../lib/hooks';
import type { BackupInfo } from '../../lib/types';

const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function Backup() {
  const { toast, confirm, reloadRef } = useApp();
  const list = useAsync(() => api.get<BackupInfo[]>('/backups'), []);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const b = await api.post<BackupInfo>('/backups');
      toast(`Backup ${b.name} saved on the server`);
      list.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const afterRestore = (r: { safety_backup: string }) => {
    toast(`Database restored. Previous data saved as ${r.safety_backup}.`);
    list.reload();
    reloadRef();
  };
  const restoreNamed = async (b: BackupInfo) => {
    if (!(await confirm({ title: 'Restore this backup?', message: <>All current data will be replaced by <b>{b.name}</b>. A safety backup of the current database is taken first.</>, confirmLabel: 'Restore', danger: true }))) return;
    try {
      afterRestore(await api.post(`/backups/${encodeURIComponent(b.name)}/restore`));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const upload = async (f: File) => {
    if (!(await confirm({ title: 'Restore from uploaded file?', message: <>All current data will be replaced by <b>{f.name}</b>. The file is validated first and a safety backup of the current database is taken.</>, confirmLabel: 'Restore', danger: true }))) return;
    setBusy(true);
    try {
      afterRestore(await api.upload(`/restore`, f));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  const remove = async (b: BackupInfo) => {
    if (!(await confirm({ title: 'Delete backup file?', message: b.name, danger: true, confirmLabel: 'Delete' }))) return;
    await api.del(`/backups/${encodeURIComponent(b.name)}`);
    list.reload();
  };

  return (
    <>
      <PageHeader title="Backup & Restore" sub="Backups are consistent SQLite copies taken while the app runs. Keep a copy off the server (USB drive or another PC) too." />
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Back up to server disk" sub="Saved in the data/backups folder">
          <button className="btn btn-primary" disabled={busy} onClick={create}><DatabaseBackup size={15} strokeWidth={1.5} /> Create backup</button>
        </Card>
        <Card title="Download a backup" sub="Saves a fresh copy to this computer">
          <a className="btn" href={api.url('/backups/download')}><HardDriveDownload size={15} strokeWidth={1.5} /> Download .db file</a>
        </Card>
        <Card title="Restore from file" sub="Upload a FinApp .db backup">
          <input ref={file} type="file" accept=".db,.sqlite,application/octet-stream" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button className="btn" disabled={busy} onClick={() => file.current?.click()}><Upload size={15} strokeWidth={1.5} /> Choose file…</button>
        </Card>
      </div>
      <Card flush title="Backups on the server">
        <Async state={list}>
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(b) => b.name}
              empty="No backups yet."
              columns={[
                { key: 'n', header: 'File', render: (b) => <span className="tabular">{b.name}</span> },
                { key: 'c', header: 'Created', render: (b) => new Date(b.created_at).toLocaleString('en-IN') },
                { key: 's', header: 'Size', align: 'right', render: (b) => size(b.size_bytes) },
                {
                  key: 'x', header: '',
                  render: (b) => (
                    <div className="row-actions">
                      <a className="icon-btn ghost" title="Download" aria-label="Download" href={api.url(`/backups/${encodeURIComponent(b.name)}`)}><Download size={15} strokeWidth={1.5} /></a>
                      <button className="icon-btn ghost" title="Restore" aria-label="Restore" onClick={() => restoreNamed(b)}><RotateCcw size={15} strokeWidth={1.5} /></button>
                      <button className="icon-btn ghost danger" title="Delete" aria-label="Delete" onClick={() => remove(b)}><Trash2 size={15} strokeWidth={1.5} /></button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}
