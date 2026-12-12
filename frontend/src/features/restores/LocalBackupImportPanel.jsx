import React, { useEffect, useRef, useState } from 'react';
import { Upload, RefreshCw, X, Search, Archive, Database } from 'lucide-react';
import LocalBackupRestorePanel from './LocalBackupRestorePanel.jsx';
import StandardBackupSourcePanel from './StandardBackupSourcePanel.jsx';
import '../../styles/recovery-workspace.css';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

function size(value) {
  return `${(Number(value || 0) / 1024 ** 2).toFixed(1)} MiB`;
}

const pending = (row) => ['uploading', 'verifying', 'queued', 'inspecting'].includes(row?.state);

export default function LocalBackupImportPanel({ serverId }) {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = window.orbit.servers.onLocalBackupUploadProgress((value) => {
      if (value.serverId !== serverId) return;
      setProgress(value);
      setSelectedId(value.id);
    });

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [serverId]);

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 5000);
        return;
      }

      try {
        let next = await request(window.orbit.servers.localBackupImports(serverId));

        const candidate =
          next.find((row) => row.id === selectedId && pending(row)) || next.find(pending);

        if (candidate) {
          const updated = await request(window.orbit.servers.localBackupImportStatus(candidate.id));

          next = next.map((row) => (row.id === updated.id ? updated : row));
        }

        if (!stopped) {
          setRows(next);
          setLoaded(true);
          setLoadError('');
        }
      } catch (err) {
        if (!stopped) setLoadError(err.message);
      } finally {
        if (!stopped) timer = setTimeout(poll, 5000);
      }
    }

    poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [serverId, selectedId, refresh]);

  async function upload() {
    setBusy(true);
    setError('');
    setProgress(null);

    try {
      const result = await request(window.orbit.servers.uploadLocalOdooBackup(serverId));

      if (!mounted.current || result.canceled) return;

      setSelectedId(result.id);
      setRows((current) => [result, ...current.filter((row) => row.id !== result.id)]);
    } catch (err) {
      if (mounted.current) {
        setError(err.message + ' Check import history before retrying.');
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
        setRefresh((value) => value + 1);
      }
    }
  }

  async function reinspect() {
    if (!selected) return;

    setBusy(true);
    setError('');
    setProgress({
      id: selected.id,
      serverId,
      bytes: selected.sizeBytes,
      total: selected.sizeBytes,
      phase: 'reinspecting',
    });

    try {
      const result = await request(window.orbit.servers.reinspectLocalBackupImport(selected.id));

      if (!mounted.current) return;

      setSelectedId(result.id);
      setRows((current) => [result, ...current.filter((row) => row.id !== result.id)]);
    } catch (err) {
      if (mounted.current) {
        setError(err.message + ' Refresh import status before retrying.');
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
        setRefresh((value) => value + 1);
      }
    }
  }

  async function cancel() {
    if (!progress?.id) return;

    setCanceling(true);
    setError('');

    try {
      const result = await request(window.orbit.servers.cancelLocalBackupUpload(progress.id));

      if (mounted.current && !result.canceled) {
        setError('Transfer has finished; server inspection may continue.');
      }
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setCanceling(false);
    }
  }

  const selected = rows.find((row) => row.id === selectedId);

  const filteredRows = rows.filter((row) => {
    const query = search.trim().toLowerCase();

    return [
      row.fileName,
      row.state,
      row.inspection?.version,
      row.inspection?.format,
      row.inspection?.databaseFormat,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query);
  });

  const inspection = selected?.inspection;

  const canCancel =
    busy && progress?.id && ['reserving', 'uploading', 'uploaded'].includes(progress.phase);

  return (
    <section className={`orb-workspace orbit-backups ${selected ? 'has-selection' : ''}`}>
      <div className="orb-main">
        <div className="orb-toolbar">
          <div className="orbit-backups-search">
            <Search size={14} />

            <input
              type="search"
              placeholder="Search backups..."
              aria-label="Search backups"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <span className="orbit-backups-count">{filteredRows.length} records</span>

          <span className="orb-spacer" />

          <button
            className="orb-icon"
            title="Refresh local imports"
            aria-label="Refresh local imports"
            onClick={() => {
              setError('');
              setRefresh((value) => value + 1);
            }}
          >
            <RefreshCw size={14} />
          </button>

          <button
            className="orb-icon"
            title="Upload local Odoo backup"
            aria-label="Upload local Odoo backup"
            disabled={busy || !loaded || Boolean(loadError)}
            onClick={upload}
          >
            <Upload size={14} />
          </button>

          {canCancel && (
            <button
              className="orb-icon"
              title="Cancel backup upload"
              aria-label="Cancel backup upload"
              disabled={canceling}
              onClick={cancel}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <p className="odoo-muted" style={{ padding: '0 12px', fontSize: 11 }}>
          Orbit ZIP / tar.gz and standard Odoo ZIP. Odoo 16–20; maximum upload 20 GiB. Uploading
          does not create an instance.
        </p>

        {(error || loadError) && (
          <div className="error" role="alert">
            {error || loadError}
          </div>
        )}

        {busy && (
          <div style={{ padding: 12, fontSize: 11 }}>
            {progress ? (
              <>
                <p>
                  {progress.phase}
                  {' · '}
                  {size(progress.bytes)}
                  {' / '}
                  {size(progress.total)}
                </p>
                <progress
                  aria-label="Backup upload progress"
                  value={progress.bytes}
                  max={progress.total}
                  style={{ width: '100%' }}
                />
              </>
            ) : (
              <p>Select a backup in the file picker.</p>
            )}

            <p>Keep Orbit open during transfer. Once inspection is queued, it runs on the VPS.</p>
          </div>
        )}

        <div className="orb-table-wrap">
          <table className="orbit-runtime-table">
            <thead>
              <tr>
                <th>Backup file</th>
                <th>Version</th>
                <th>Format</th>
                <th>Size</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredRows.map((row) => (
                <tr
                  key={row.id}
                  className={selectedId === row.id ? 'orbit-backup-selected' : ''}
                  onClick={() => setSelectedId(row.id)}
                >
                  <td>
                    <div className="orbit-backup-file">
                      <div className="orbit-backup-file-icon">
                        <Archive size={16} />
                      </div>

                      <div className="orbit-backup-file-name">
                        <button className="orbit-backup-link" onClick={() => setSelectedId(row.id)}>
                          {row.fileName}
                        </button>

                        <small>{new Date(row.createdAt).toLocaleString()}</small>
                      </div>
                    </div>
                  </td>

                  <td>{row.inspection?.version || '—'}</td>

                  <td>
                    {row.inspection?.format === 'orbit'
                      ? 'Orbit'
                      : row.inspection?.format === 'odoo'
                        ? 'Odoo ZIP'
                        : row.inspection?.format === 'odoo-candidate'
                          ? 'Pending inspection'
                          : '—'}
                  </td>

                  <td>{size(row.sizeBytes)}</td>

                  <td>
                    <span className="orbit-runtime-status">
                      <span
                        className={`orbit-runtime-dot ${
                          row.state === 'ready'
                            ? 'ready'
                            : row.state === 'failed'
                              ? 'failed'
                              : pending(row)
                                ? 'pending'
                                : ''
                        }`}
                      />

                      {row.state.replaceAll('-', ' ')}
                    </span>
                  </td>
                </tr>
              ))}

              {loaded && !filteredRows.length && (
                <tr>
                  <td colSpan={5} className="orbit-runtime-empty">
                    {search ? 'No matching backups.' : 'No local backup imports yet.'}
                  </td>
                </tr>
              )}

              {!loaded && (
                <tr>
                  <td colSpan={5} className="orbit-runtime-empty">
                    Loading backups...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="orb-drawer">
        <header>
          <h3>Import details</h3>
        </header>

        <div className="orb-drawer-body" style={{ fontSize: 11 }}>
          {!selected ? (
            <p>Select or upload a backup.</p>
          ) : (
            <>
              <strong style={{ overflowWrap: 'anywhere' }}>{selected.fileName}</strong>

              <p>
                {selected.state} · {selected.message}
              </p>

              {selected.state === 'ready' && (
                <p className="srv-notice">
                  {inspection?.format === 'orbit'
                    ? 'Upload verified. Use Restore as new instance below to create a separate Odoo instance.'
                    : 'Upload verified. Standard Odoo ZIPs require separate restore preparation.'}
                </p>
              )}

              {['failed', 'metadata-needed'].includes(selected.state) && selected.sha256 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={reinspect}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 12px',
                    margin: '8px 0',
                    cursor: busy ? 'wait' : 'pointer',
                  }}
                >
                  <RefreshCw size={14} />
                  Reinspect uploaded backup
                </button>
              )}

              {selected.state === 'metadata-needed' && (
                <p className="odoo-warning">
                  Upload checksum passed. This ZIP has no manifest; Odoo version and installed
                  modules require database inspection before restoration.
                </p>
              )}

              {['failed', 'interrupted', 'upload-unknown'].includes(selected.state) && (
                <p className="odoo-warning">
                  Review this import before selecting the file again. Partial uploads are not
                  resumed.
                </p>
              )}

              {inspection && (
                <>
                  <p>
                    Format:{' '}
                    {inspection.format === 'orbit'
                      ? 'Orbit backup'
                      : inspection.format === 'odoo-candidate'
                        ? 'SQL and filestore ZIP (metadata pending)'
                        : 'Standard Odoo ZIP'}
                  </p>
                  <p>
                    Odoo: {inspection.version || 'pending database inspection'}
                    {' · '}Database: {inspection.databaseFormat}
                  </p>
                  <p>
                    Installed modules recorded:{' '}
                    {inspection.requiresDatabaseInspection
                      ? 'pending database inspection'
                      : (inspection.modules?.length ?? 0)}
                  </p>
                  <p>Filestore files listed: {inspection.filestoreFiles}</p>
                  <p>Bundled addon files: {inspection.bundledAddonFiles}</p>

                  {inspection.format === 'odoo' && (
                    <p className="odoo-warning">
                      Standard Odoo ZIPs normally omit addon code. Required custom addon sources
                      must be supplied before restoring.
                    </p>
                  )}
                </>
              )}

              {selected.sha256 && (
                <>
                  <p>SHA-256</p>
                  <code style={{ overflowWrap: 'anywhere' }}>{selected.sha256}</code>
                </>
              )}

              <p>
                Import: <code style={{ overflowWrap: 'anywhere' }}>{selected.id}</code>
              </p>
              <StandardBackupSourcePanel key={'sources-' + selected.id} record={selected} />
              <LocalBackupRestorePanel key={selected.id} record={selected} />
            </>
          )}
        </div>
      </aside>
    </section>
  );
}
