import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';
import { SplitView } from '@/components/common/split-view';
import { LoadingState } from '@/components/common/loading-state';

import AgentDirectory from './AgentDirectory.jsx';
import AgentDetailPanel from './AgentDetailPanel.jsx';

export default function AgentsPage() {
  const [agents, setAgents] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const selected = agents.find((agent) => agent.id === selectedId);

  async function reload() {
    setBusy(true);
    setError('');

    try {
      const result = await window.orbit.agents.list();

      if (result.error) {
        throw new Error(result.error);
      }

      setAgents(result.data || []);
      setRevision((value) => value + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <PageHeader
        title="Agents"
        description="Manage specialized AI agents and their capabilities."
        actions={
          <IconButton
            icon={RefreshCw}
            label="Refresh agents"
            disabled={busy}
            onClick={() => void reload()}
          />
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {busy && agents.length === 0 ? (
        <LoadingState message="Loading agents..." />
      ) : (
        <SplitView
          details={
            selected ? (
              <AgentDetailPanel
                key={`${selected.id}:${revision}`}
                agent={selected}
                onClose={() => setSelectedId(null)}
                onUpdated={() => void reload()}
              />
            ) : undefined
          }
        >
          <AgentDirectory
            agents={agents}
            selectedId={selectedId}
            onSelect={(agent) => setSelectedId(agent.id)}
            busy={busy}
          />
        </SplitView>
      )}
    </div>
  );
}
