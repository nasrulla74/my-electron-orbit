import React, { useEffect, useState } from 'react';

import { Download, CheckCircle2 } from 'lucide-react';

export default function BackupDownloadButton({ instanceId, backup }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(null);

  const [progress, setProgress] = useState({
    bytes: 0,
    total: backup.sizeBytes || 0,
    phase: 'downloading',
  });

  useEffect(() => {
    if (!busy || !window.orbit.servers.onBackupDownloadProgress) {
      return;
    }

    return window.orbit.servers.onBackupDownloadProgress((event) => {
      if (event.instanceId === instanceId && event.backupId === backup.id) {
        setProgress({
          bytes: event.bytes,
          total: event.total,
          phase: event.phase || 'downloading',
        });
      }
    });
  }, [busy, instanceId, backup.id]);

  async function download() {
    setBusy(true);
    setError('');
    setSaved(null);

    setProgress({
      bytes: 0,
      total: backup.sizeBytes || 0,
      phase: 'downloading',
    });

    try {
      if (!window.orbit.servers.downloadInstanceBackup) {
        throw new Error('Update the preload bridge and restart Orbit first.');
      }

      const result = await window.orbit.servers.downloadInstanceBackup(instanceId, backup.id);

      if (result.error) {
        throw new Error(result.error);
      }

      if (!result.data.canceled) {
        setSaved(result.data);
      }
    } catch (error) {
      setError(error.message || 'Download failed.');
    } finally {
      setBusy(false);
    }
  }

  const packaging = busy && progress.phase === 'packaging';
  const percent = progress.total
    ? Math.min(100, Math.round((progress.bytes / progress.total) * 100))
    : 0;

  return (
    <div className="backup-download">
      <button
        title="Download backup"
        aria-label="Download backup"
        className="secondary"
        disabled={busy}
        onClick={download}
      >
        <Download size={16} />

        {busy ? (packaging ? 'Creating ZIP…' : `Downloading… ${percent}%`) : 'Download backup'}
      </button>

      {busy && (
        <div className="backup-download-progress" role="status">
          <progress max={progress.total || 1} value={progress.bytes} />

          <span>
            {packaging
              ? 'Creating ZIP locally. Keep Orbit open.'
              : 'Keep Orbit open until verification finishes.'}
          </span>
        </div>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {saved?.verified && (
        <div className="srv-notice" role="status">
          <div className="backup-download-success">
            <CheckCircle2 size={17} />
            {saved.format === 'zip'
              ? 'ZIP saved; source backup SHA-256 verified'
              : 'Downloaded and SHA-256 verified'}
          </div>

          <code>{saved.path}</code>
        </div>
      )}
    </div>
  );
}
