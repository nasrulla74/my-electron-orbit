import React, { useEffect, useMemo, useRef, useState } from 'react';
import { layoutFamily, memberName, relationshipKinds } from './family-graph.mjs';

import {
  ZoomIn,
  ZoomOut,
  Maximize,
  Expand,
  Download,
  GitFork,
  UserRoundPlus,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import FamilyMemberDialog from './FamilyMemberDialog.jsx';
import { IconButton } from '@/components/common/icon-button';

import './family-tree.css';

async function graphApi(method, input) {
  const result = await window.orbit.family[method](input);
  if (result.error) throw new Error(result.error);
  return result.data;
}
const fresh = () => ({
  from_id: '',
  to_id: '',
  kind: 'biological_parent',
  parent_title: 'Parent',
  start_date: '',
  end_date: '',
  notes: '',
});

export function RelationshipEditor({ tree, members, edit, busy, run, initial, onAddMember }) {
  const [links, setLinks] = useState([]);
  const [draft, setDraft] = useState(fresh);
  const [query, setQuery] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState('');

  const snapshot = useRef(null);

  useEffect(() => {
    let live = true;

    graphApi('graph', {
      tree,
      archived: true,
    })
      .then((value) => {
        if (live) {
          setLinks(value.relationships);
        }
      })
      .catch((error) => {
        if (live) {
          void run(() => Promise.reject(error));
        }
      });

    return () => {
      live = false;
    };
  }, [tree]);

  useEffect(() => {
    if (initial && edit) {
      const value = {
        ...fresh(),
        ...initial,
      };

      snapshot.current = structuredClone(value);
      setDraft(value);
      setDialogError('');
      setDialogOpen(true);
    }
  }, [initial, edit]);

  const byId = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);

  const name = (id) => (byId.has(id) ? memberName(byId.get(id)) : 'Unavailable member');

  function choose(key, value) {
    setDraft((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  function openDialog(value = fresh()) {
    if (busy) return;

    const next = {
      ...fresh(),
      ...value,
    };

    snapshot.current = structuredClone(next);

    setDraft(next);
    setDialogError('');
    setDialogOpen(true);
  }

  function finishDialog() {
    snapshot.current = null;
    setDialogOpen(false);
    setDialogError('');
    setDraft(fresh());
  }

  function closeDialog() {
    if (busy) return;

    const changed = JSON.stringify(draft) !== JSON.stringify(snapshot.current);

    if (edit && changed && !window.confirm('Discard unsaved changes?')) {
      return;
    }

    finishDialog();
  }

  async function reloadLinks() {
    const result = await graphApi('graph', {
      tree,
      archived: true,
    });

    setLinks(result.relationships);
  }

  function saveRelationship(event) {
    event.preventDefault();

    if (!edit || busy) return;

    void run(async () => {
      setDialogError('');

      try {
        await graphApi('saveRelationship', {
          tree,
          ...draft,
        });
      } catch (error) {
        setDialogError(error.message);
        return;
      }

      finishDialog();
      await reloadLinks();
    });
  }

  function removeRelationship() {
    if (!edit || busy || !draft.id) return;

    if (!window.confirm('Remove this relationship link? Both member profiles will remain.')) {
      return;
    }

    void run(async () => {
      setDialogError('');

      try {
        await graphApi('removeRelationship', {
          tree,
          id: draft.id,
          revision: draft.revision,
          confirmed: true,
        });
      } catch (error) {
        setDialogError(error.message);
        return;
      }

      finishDialog();
      await reloadLinks();
    });
  }

  const columns = useMemo(
    () => [
      {
        id: 'from',
        header: 'First member',
        accessorFn: (row) => name(row.from_id),
      },
      {
        id: 'kind',
        header: 'Relationship',
        accessorFn: (row) => relationshipKinds[row.kind] || row.kind,
      },
      {
        id: 'to',
        header: 'Second member',
        accessorFn: (row) => name(row.to_id),
      },
      {
        accessorKey: 'start_date',
        header: 'Start date',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        accessorKey: 'end_date',
        header: 'End date',
        cell: ({ getValue }) => getValue() || '—',
      },
    ],
    [byId],
  );

  function picker(label, key) {
    return (
      <label>
        {label}

        <input
          aria-label={`${label} search`}
          placeholder="Search members..."
          value={draft[`${key}_query`] || ''}
          onChange={(event) => choose(`${key}_query`, event.target.value)}
        />

        <select
          aria-label={label}
          required
          value={draft[key]}
          onChange={(event) => choose(key, event.target.value)}
        >
          <option value="">Choose existing member</option>

          {members
            .filter(
              (row) =>
                row.id === draft[key] ||
                (!row.archived &&
                  memberName(row)
                    .toLowerCase()
                    .includes((draft[`${key}_query`] || '').toLowerCase())),
            )
            .map((row) => (
              <option key={row.id} value={row.id}>
                {memberName(row)}
                {row.archived ? ' (Archived)' : ''}
              </option>
            ))}
        </select>
      </label>
    );
  }

  return (
    <div className="family-relationship-table">
      <TableToolbar
        search={query}
        onSearchChange={setQuery}
        placeholder="Search relationships..."
        actions={
          edit && (
            <IconButton
              icon={Plus}
              label="Add relationship"
              disabled={busy}
              onClick={() => openDialog()}
            />
          )
        }
      />

      <DataTable
        columns={columns}
        data={links}
        search={query}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : (row) => openDialog(row)}
        pageSize={20}
        emptyMessage="No relationships found."
      />

      {dialogOpen && (
        <FamilyMemberDialog
          title={!edit ? 'View relationship' : draft.id ? 'Edit relationship' : 'Add relationship'}
          busy={busy}
          onClose={closeDialog}
        >
          {dialogError && (
            <p role="alert" className="family-error mb-3">
              {dialogError}
            </p>
          )}

          <form onSubmit={saveRelationship}>
            <fieldset disabled={busy || !edit}>
              {picker('First member', 'from_id')}

              <label>
                Relationship type
                <select value={draft.kind} onChange={(event) => choose('kind', event.target.value)}>
                  {Object.entries(relationshipKinds).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <p className="text-xs text-muted-foreground">
                The first member is the selected relative of the second member.
              </p>

              {picker('Second member', 'to_id')}

              {draft.kind.endsWith('_parent') && (
                <label>
                  Parent title
                  <select
                    value={draft.parent_title}
                    onChange={(event) => choose('parent_title', event.target.value)}
                  >
                    {['Parent', 'Father', 'Mother'].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              )}

              <div className="family-grid">
                <label>
                  Start date
                  <input
                    type="date"
                    value={draft.start_date}
                    onChange={(event) => choose('start_date', event.target.value)}
                  />
                </label>

                <label>
                  End date
                  <input
                    type="date"
                    value={draft.end_date}
                    onChange={(event) => choose('end_date', event.target.value)}
                  />
                </label>
              </div>

              <label>
                Notes
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={draft.notes}
                  onChange={(event) => choose('notes', event.target.value)}
                />
              </label>
            </fieldset>

            <div className="family-actions">
              {edit && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setDraft((previous) => ({
                        ...previous,
                        from_id: previous.to_id,
                        to_id: previous.from_id,
                        from_id_query: '',
                        to_id_query: '',
                      }))
                    }
                  >
                    Swap members
                  </button>

                  {!draft.id && (
                    <button
                      type="button"
                      disabled={busy || !draft.from_id}
                      onClick={() => {
                        if (
                          !window.confirm(
                            'Create a new relative? The current relationship draft will be replaced.',
                          )
                        )
                          return;

                        const fromId = draft.from_id;

                        finishDialog();
                        onAddMember(fromId);
                      }}
                    >
                      Create new relative
                    </button>
                  )}

                  {draft.id && (
                    <IconButton
                      icon={Trash2}
                      label="Remove relationship"
                      disabled={busy}
                      onClick={removeRelationship}
                    />
                  )}

                  <button type="submit" disabled={busy}>
                    Save relationship
                  </button>
                </>
              )}

              <button type="button" disabled={busy} onClick={closeDialog}>
                {edit ? 'Cancel' : 'Close'}
              </button>
            </div>
          </form>
        </FamilyMemberDialog>
      )}
    </div>
  );
}

export default function FamilyTree({ tree, edit, run, onOpen, onLink, onAddMember }) {
  const [graph, setGraph] = useState({ members: [], relationships: [], kinships: {} }),
    [focus, setFocus] = useState('');
  const [depth, setDepth] = useState(2),
    [branch, setBranch] = useState('all'),
    [category, setCategory] = useState('all'),
    [archived, setArchived] = useState(false),
    [collapsed, setCollapsed] = useState([]),
    [find, setFind] = useState('');
  const [view, setView] = useState({ x: 20, y: 20, z: 1 });
  const viewport = useRef(null),
    drag = useRef(null);
  useEffect(() => {
    let live = true;
    graphApi('graph', { tree, focus, archived })
      .then((value) => {
        if (live) {
          setGraph(value);
          if (value.focus !== focus) setFocus(value.focus);
        }
      })
      .catch((error) => {
        if (live) void run(() => Promise.reject(error));
      });
    return () => {
      live = false;
    };
  }, [tree, focus, archived]);
  const layout = useMemo(
    () =>
      layoutFamily(graph.members, graph.relationships, focus, {
        depth,
        branch,
        category,
        collapsed,
      }),
    [graph, focus, depth, branch, category, collapsed],
  );
  const positions = new Map(layout.nodes.map((row) => [row.id, row]));
  function fit() {
    const box = viewport.current;
    if (!box) return;
    const z = Math.max(
      0.08,
      Math.min(1, (box.clientWidth - 30) / layout.width, (box.clientHeight - 30) / layout.height),
    );
    setView({ x: (box.clientWidth - layout.width * z) / 2, y: 15, z });
  }
  useEffect(() => {
    fit();
  }, [layout.width, layout.height, focus]);
  function zoom(factor) {
    const box = viewport.current;
    setView((previous) => {
      const z = Math.max(0.08, Math.min(2.5, previous.z * factor)),
        cx = (box?.clientWidth || 600) / 2,
        cy = (box?.clientHeight || 400) / 2;
      return {
        z,
        x: cx - ((cx - previous.x) * z) / previous.z,
        y: cy - ((cy - previous.y) * z) / previous.z,
      };
    });
  }
  async function exportSvg() {
    await graphApi('recordTreeExport', { tree, ids: layout.nodes.map((row) => row.id) });
    const escape = (value) =>
      String(value || '').replace(
        /[&<>"']/g,
        (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char],
      );
    const edges = layout.edges
      .map((edge) => {
        const a = positions.get(edge.from_id),
          b = positions.get(edge.to_id);
        return (
          '<line x1="' +
          (a.x + 105) +
          '" y1="' +
          (a.y + 55) +
          '" x2="' +
          (b.x + 105) +
          '" y2="' +
          (b.y + 55) +
          '" stroke="#806390"/>'
        );
      })
      .join('');
    const nodes = layout.nodes
      .map(
        (row) =>
          '<g transform="translate(' +
          row.x +
          ',' +
          row.y +
          ')"><rect width="210" height="110" rx="8" fill="#f7f2fb" stroke="#806390"/>' +
          (row.profile.photo
            ? '<image href="' + escape(row.profile.photo) + '" x="8" y="8" width="30" height="30"/>'
            : '') +
          '<text x="10" y="55" font-size="12">' +
          escape(memberName(row)) +
          '</text><text x="10" y="74" font-size="10">' +
          escape(row.profile.birth_date?.slice(0, 4)) +
          '</text><text x="10" y="94" font-size="9">' +
          escape((graph.kinships[row.id] || []).join(', ')) +
          '</text></g>',
      )
      .join('');
    const blob = new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          layout.width +
          '" height="' +
          layout.height +
          '" viewBox="0 0 ' +
          layout.width +
          ' ' +
          layout.height +
          '"><rect width="100%" height="100%" fill="white"/>' +
          edges +
          nodes +
          '</svg>',
      ],
      { type: 'image/svg+xml' },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'family-tree.svg';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="family-tree-area">
      <div className="family-tree-controls">
        <label>
          Find person
          <input
            aria-label="Find tree member"
            value={find}
            onChange={(event) => setFind(event.target.value)}
          />
        </label>
        <label>
          Tree focus
          <select
            aria-label="Tree focus"
            value={focus}
            onChange={(event) => {
              setFocus(event.target.value);
              setCollapsed([]);
            }}
          >
            <option value="">Choose member</option>
            {graph.members
              .filter(
                (row) =>
                  row.id === focus || memberName(row).toLowerCase().includes(find.toLowerCase()),
              )
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {memberName(row)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Generations
          <select
            aria-label="Generations"
            value={depth}
            onChange={(event) => setDepth(Number(event.target.value))}
          >
            {[1, 2, 3, 4].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Branch
          <select
            aria-label="Family branch"
            value={branch}
            onChange={(event) => setBranch(event.target.value)}
          >
            <option value="all">All relatives</option>
            <option value="ancestors">Ancestors</option>
            <option value="descendants">Descendants</option>
          </select>
        </label>
        <label>
          Connections
          <select
            aria-label="Connection filter"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">All connections</option>
            <option value="ancestry">Parentage</option>
            <option value="partnerships">Partnerships</option>
          </select>
        </label>
        <label className="family-check">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => setArchived(event.target.checked)}
          />
          Include archived
        </label>
      </div>
      <div className="family-tree-toolbar">
        <div className="family-tree-tool-group">
          <IconButton icon={ZoomOut} label="Zoom out" onClick={() => zoom(1 / 1.2)} />

          <span className="family-tree-zoom">{Math.round(view.z * 100)}%</span>

          <IconButton icon={ZoomIn} label="Zoom in" onClick={() => zoom(1.2)} />

          <div className="family-tree-divider" />

          <IconButton icon={Maximize} label="Fit tree to workspace" onClick={fit} />

          <IconButton icon={Expand} label="Expand all branches" onClick={() => setCollapsed([])} />
        </div>

        <div className="family-tree-tool-group">
          {edit && (
            <>
              <IconButton
                icon={GitFork}
                label="Link relative"
                disabled={!focus}
                onClick={() => onLink(focus)}
              />

              <IconButton
                icon={UserRoundPlus}
                label="Add new relative"
                disabled={!focus}
                onClick={() => onAddMember(focus)}
              />

              <div className="family-tree-divider" />
            </>
          )}

          <IconButton
            icon={Download}
            label="Export family tree as SVG"
            disabled={!layout.nodes.length}
            onClick={() => {
              if (window.confirm('Export the visible tree, including profile photos and names?')) {
                void run(exportSvg);
              }
            }}
          />
        </div>
      </div>
      <small>
        Drag empty space to pan. Select a name to open its profile. Dashed lines mark non-biological
        connections.
      </small>
      {layout.truncated && <p>Showing 250 people. Choose another focus or narrow the filters.</p>}
      <div
        className="family-tree-viewport"
        ref={viewport}
        aria-label="Interactive family tree"
        onPointerDown={(event) => {
          if (event.target.closest('button')) return;
          drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (drag.current)
            setView((previous) => ({
              ...previous,
              x: drag.current.vx + event.clientX - drag.current.x,
              y: drag.current.vy + event.clientY - drag.current.y,
            }));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        {!layout.nodes.length ? (
          <p>Add members to start your family tree.</p>
        ) : (
          <div
            className="family-tree-board"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate(${view.x}px,${view.y}px) scale(${view.z})`,
            }}
          >
            <svg width={layout.width} height={layout.height} aria-hidden="true">
              {layout.edges.map((edge) => {
                const a = positions.get(edge.from_id),
                  b = positions.get(edge.to_id);
                return (
                  <line
                    key={edge.id}
                    x1={a.x + 105}
                    y1={a.y + 55}
                    x2={b.x + 105}
                    y2={b.y + 55}
                    stroke={edge.kind === 'biological_parent' ? '#bba4cf' : '#72bfc1'}
                    strokeWidth={2}
                    strokeDasharray={edge.kind === 'biological_parent' ? undefined : '6 4'}
                  >
                    <title>{relationshipKinds[edge.kind]}</title>
                  </line>
                );
              })}
            </svg>
            {layout.nodes.map((row) => (
              <article
                key={row.id}
                className={'family-tree-node' + (row.id === focus ? ' family-tree-focus' : '')}
                style={{ left: row.x, top: row.y }}
              >
                <div>
                  {row.profile.photo && <img src={row.profile.photo} alt="" />}
                  <button
                    className="family-tree-name"
                    title={memberName(row)}
                    onClick={() => onOpen(row.id)}
                  >
                    {memberName(row)}
                  </button>
                </div>
                <small>
                  {row.profile.birth_date?.slice(0, 4) || 'Birth year unknown'}
                  {row.archived ? ' · Archived' : ''}
                </small>
                <small title={(graph.kinships[row.id] || []).join(', ')}>
                  {(graph.kinships[row.id] || []).join(', ') || 'Connected relative'}
                </small>
                <div className="family-tree-node-actions">
                  <button
                    aria-label={'Focus on ' + memberName(row)}
                    onClick={() => {
                      setFocus(row.id);
                      setCollapsed([]);
                    }}
                  >
                    Focus
                  </button>
                  <button
                    aria-label={
                      (collapsed.includes(row.id) ? 'Expand ' : 'Collapse ') + memberName(row)
                    }
                    onClick={() =>
                      setCollapsed((previous) =>
                        previous.includes(row.id)
                          ? previous.filter((id) => id !== row.id)
                          : [...previous, row.id],
                      )
                    }
                  >
                    {collapsed.includes(row.id) ? 'Expand' : 'Collapse'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {focus && (
        <details>
          <summary>Relationships to the focused member</summary>
          <div className="family-kinships">
            {graph.members
              .filter((row) => (graph.kinships[row.id] || []).length && row.id !== focus)
              .map((row) => (
                <button key={row.id} onClick={() => onOpen(row.id)}>
                  {memberName(row)}
                  <small>{graph.kinships[row.id].join(', ')}</small>
                </button>
              ))}
          </div>
        </details>
      )}
    </section>
  );
}
