import React, { useEffect, useState } from 'react';

import {
  Settings2,
  FileText,
  ShieldCheck,
  BookOpen,
  History,
  Pencil,
  Building2,
} from 'lucide-react';

import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';

import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';
import { IconButton } from '@/components/common/icon-button';
import AgentEditorDialog from './AgentEditorDialog.jsx';
import AgentCompanies from './AgentCompanies.jsx';

const tabs = [
  { id: 'general', label: 'General', icon: Settings2 },
  {
    id: 'companies',
    label: 'Companies',
    icon: Building2,
  },
  { id: 'prompt', label: 'Prompt', icon: FileText },
  { id: 'tools', label: 'Tools', icon: ShieldCheck },
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'activity', label: 'Activity', icon: History },
];

export default function AgentDetailPanel({ agent, onClose, onUpdated }) {
  const [tab, setTab] = useState('general');
  const [details, setDetails] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadDetails() {
      try {
        const result = await window.orbit.agents.get({
          agent_id: agent.id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        const history = await window.orbit.agents.activity({
          agent_id: agent.id,
        });

        if (history.error) {
          throw new Error(history.error);
        }

        if (!cancelled) {
          setDetails(result.data);
          setActivity(history.data || []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadDetails();

    return () => {
      cancelled = true;
    };
  }, [agent.id]);

  return (
    <DetailPanel
      title={agent.name}
      description="Specialized AI agent"
      onClose={onClose}
      actions={
        <IconButton
          icon={Pencil}
          label="Configure agent"
          disabled={loading || !details}
          onClick={() => setEditorOpen(true)}
        />
      }
    >
      <div className="mb-3 flex flex-wrap gap-1 border-b border-border pb-2">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1 rounded px-2 py-1.5 text-xs transition-colors ${
              tab === id
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </div>

      {loading && <LoadingState message="Loading agent details..." />}

      {error && (
        <div role="alert" className="text-xs text-destructive">
          {error}
        </div>
      )}

      {!loading && details && (
        <>
          {tab === 'general' && (
            <>
              <DetailSection title="General information">
                <DetailField label="Name">{details.agent.name}</DetailField>

                <DetailField label="Agent ID">{details.agent.id}</DetailField>

                <DetailField label="Jurisdiction">{details.agent.jurisdiction}</DetailField>

                <DetailField label="Version">{details.agent.version}</DetailField>

                <DetailField label="Type">Built-in agent</DetailField>

                <DetailField label="Status">
                  <StatusIndicator
                    label={details.config.enabled ? 'Enabled' : 'Disabled'}
                    tone={details.config.enabled ? 'success' : 'neutral'}
                  />
                </DetailField>
              </DetailSection>

              <DetailSection title="Description">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {details.agent.description}
                </p>
              </DetailSection>

              <DetailSection title="AI configuration">
                <DetailField label="Provider">
                  {details.config.provider || 'Not configured'}
                </DetailField>

                <DetailField label="Model">{details.config.model || 'Not configured'}</DetailField>
              </DetailSection>
            </>
          )}

          {tab === 'companies' && <AgentCompanies agentId={agent.id} />}

          {tab === 'prompt' && (
            <DetailSection title="System prompt">
              <div className="whitespace-pre-wrap wrap-break-word rounded-md border border-border bg-muted p-3 text-xs leading-relaxed">
                {details.agent.system_prompt}
              </div>
            </DetailSection>
          )}

          {tab === 'tools' && (
            <DetailSection title="Agent capabilities">
              <div className="divide-y divide-border">
                {details.tools.map((tool) => (
                  <div key={tool.name} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">{tool.name}</span>

                      <StatusIndicator
                        label={tool.available ? 'Available' : 'Unavailable'}
                        tone={tool.available ? 'success' : 'neutral'}
                      />
                    </div>

                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {tool.approval_required
                        ? 'Human approval required'
                        : 'No execution approval required'}
                    </div>
                  </div>
                ))}
              </div>
            </DetailSection>
          )}

          {tab === 'knowledge' && (
            <DetailSection title="Knowledge sources">
              {details.knowledgeSources.map((source) => (
                <div key={source.id} className="mb-2 rounded-md border border-border p-2">
                  <div className="text-xs font-medium">{source.name}</div>

                  <div className="mt-1 break-all text-xs text-muted-foreground">
                    {source.source_url}
                  </div>

                  <div className="mt-2">
                    <StatusIndicator
                      label={source.status}
                      tone={source.status === 'verified' ? 'success' : 'neutral'}
                    />
                  </div>
                </div>
              ))}
            </DetailSection>
          )}

          {tab === 'activity' && (
            <DetailSection title="Recent activity">
              {activity.length === 0 ? (
                <p className="py-3 text-xs text-muted-foreground">No activity recorded.</p>
              ) : (
                activity.map((item) => (
                  <div key={item.id} className="border-b border-border py-2">
                    <div className="text-xs font-medium">{item.event_type}</div>

                    <div className="text-xs text-muted-foreground">{item.description}</div>

                    <div className="mt-1 text-[11px] text-muted-foreground">{item.created_at}</div>
                  </div>
                ))
              )}
            </DetailSection>
          )}
        </>
      )}
      {editorOpen && details && (
        <AgentEditorDialog
          agent={details.agent}
          config={details.config}
          onClose={() => setEditorOpen(false)}
          onSaved={() => {
            setEditorOpen(false);
            onUpdated?.();
          }}
        />
      )}
    </DetailPanel>
  );
}
