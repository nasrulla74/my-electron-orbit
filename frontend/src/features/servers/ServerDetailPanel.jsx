import React from 'react';
import { Server, LayoutDashboard, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/common/icon-button';
import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';
import ServerResourceSummary from './ServerResourceSummary.jsx';
import { serverSections } from './server-sections.js';

export default function ServerDetailPanel({ server, busy, onClose, onOpen, onRemove }) {
  return (
    <DetailPanel
      title={server.name}
      description="Server details"
      onClose={onClose}
      actions={
        <IconButton
          icon={Trash2}
          label="Remove server from Orbit"
          disabled={busy}
          onClick={() => onRemove(server)}
        />
      }
      footer={
        <div className="flex items-center justify-between gap-1">
          {serverSections.map(({ id, label, icon }) => (
            <IconButton
              key={id}
              icon={icon}
              label={label}
              variant="outline"
              className="size-8"
              disabled={busy}
              onClick={() => onOpen(server, id)}
            />
          ))}
        </div>
      }
    >
      <div className="mb-4 flex items-center gap-3 border-b border-border pb-3">
        <div className="flex size-12 items-center justify-center rounded-md border border-border bg-muted">
          <Server size={22} />
        </div>

        <div className="min-w-0">
          <div className="font-medium">{server.name}</div>

          <div className="wrap-break-word text-xs text-muted-foreground">{server.host}</div>
        </div>
      </div>

      <DetailSection title="Connection information">
        <ServerResourceSummary key={server.id} server={server} />
        <DetailField label="Hostname">{server.host}</DetailField>

        <DetailField label="Port">{server.port}</DetailField>

        <DetailField label="Username">{server.username}</DetailField>

        <DetailField label="Authentication">
          {server.authType === 'key' ? 'SSH key' : 'Password'}
        </DetailField>
      </DetailSection>
    </DetailPanel>
  );
}
