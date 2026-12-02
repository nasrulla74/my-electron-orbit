import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { DetailSection, DetailField } from '@/components/common/detail-section';

function size(bytes) {
  return `${(Number(bytes || 0) / 1024 ** 3).toFixed(1)} GB`;
}

function uptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);

  return `${days}d ${hours}h`;
}

function percent(used, total) {
  return total > 0 ? (used / total) * 100 : 0;
}

function ResourceBar({ label, value, detail }) {
  const percentage = Math.max(0, Math.min(100, Number(value) || 0));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>

        <span className="text-muted-foreground">{detail}</span>
      </div>

      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentage}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full rounded-full transition-all ${
            percentage > 85 ? 'bg-amber-500' : 'bg-muted-foreground'
          }`}
          style={{
            width: `${percentage}%`,
          }}
        />
      </div>
    </div>
  );
}

export default function ServerResourceSummary({ server }) {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 15000);
        return;
      }

      setRefreshing(true);

      try {
        const result = await window.orbit.servers.metrics(server.id);

        if (result.error) {
          throw new Error(result.error);
        }

        if (!cancelled) {
          setMetrics(result.data.metrics);
          setUpdated(new Date());
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setRefreshing(false);

          timer = setTimeout(refresh, 15000);
        }
      }
    }

    void refresh();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [server.id, refreshKey]);

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-card p-2">
        <div className="flex items-center justify-between">
          <StatusIndicator
            label={
              error ? 'Check failed' : refreshing ? 'Checking' : metrics ? 'Connected' : 'Waiting'
            }
            tone={error ? 'danger' : refreshing ? 'info' : metrics ? 'success' : 'neutral'}
          />

          <IconButton
            icon={RefreshCw}
            label="Refresh server metrics"
            disabled={refreshing}
            onClick={() => setRefreshKey((value) => value + 1)}
          />
        </div>

        {updated && (
          <div className="mt-1 text-[11px] text-muted-foreground">
            Last checked: {updated.toLocaleTimeString()}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}

          {metrics && <p className="mt-1">Displayed metrics may be outdated.</p>}
        </div>
      )}

      {metrics && (
        <>
          <DetailSection title="System information">
            <DetailField label="Operating system">{metrics.os}</DetailField>

            <DetailField label="Hostname">{metrics.hostname}</DetailField>

            <DetailField label="CPU cores">{metrics.cores}</DetailField>

            <DetailField label="Uptime">{uptime(metrics.uptimeSeconds)}</DetailField>

            <DetailField label="Python">{metrics.pythonVersion}</DetailField>
          </DetailSection>

          <DetailSection title="Resource utilization">
            <div className="space-y-4 rounded-md border border-border bg-background p-3">
              <ResourceBar
                label="CPU"
                value={metrics.cpuPercent}
                detail={`${metrics.cpuPercent}%`}
              />

              <ResourceBar
                label="Memory"
                value={percent(metrics.memoryUsed, metrics.memoryTotal)}
                detail={`${size(metrics.memoryUsed)} / ${size(metrics.memoryTotal)}`}
              />

              <ResourceBar
                label="Disk"
                value={percent(metrics.diskUsed, metrics.diskTotal)}
                detail={`${size(metrics.diskUsed)} / ${size(metrics.diskTotal)}`}
              />
            </div>
          </DetailSection>
        </>
      )}
    </div>
  );
}
