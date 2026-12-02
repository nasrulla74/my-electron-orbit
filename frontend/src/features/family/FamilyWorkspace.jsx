import React, { useEffect, useRef, useState } from 'react';
import './family.css';
import FamilyOrganization, { OrganizationDashboard } from './FamilyOrganization.jsx';
import MemberProfileFields from './MemberProfileFields.jsx';
import FamilyDocuments, { FamilyDocumentAlerts } from './FamilyDocuments.jsx';
import FamilyTree, { RelationshipEditor } from './FamilyTree.jsx';

import FamilyMemberDirectory from './FamilyMemberDirectory.jsx';
import { DetailPanel } from '@/components/common/detail-panel';
import FamilyMemberProfile from './FamilyMemberProfile.jsx';
import FamilyMemberDialog from './FamilyMemberDialog.jsx';

import {
  Plus,
  RefreshCw,
  Pencil,
  Eye,
  House,
  CalendarDays,
  FileText,
  Archive,
  ArchiveRestore,
  GitFork,
} from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';

const emptyProfile = () => ({
  first_name: '',
  middle_name: '',
  last_name: '',
  maiden_name: '',
  alternative_names: '',
  gender: '',
  birth_date: '',
  birth_place: '',
  nationality: '',
  marital_status: '',
  living_status: 'Living',
  death_date: '',
  death_place: '',
  occupation: '',
  education: '',
  languages: '',
  phones: '',
  emails: '',
  interests: '',
  biography: '',
  notes: '',
  photo: '',
  visibility: 'shared',
});
const emptyField = () => ({
  label: '',
  type: 'text',
  options: '',
  description: '',
  required: false,
  sensitive: false,
  default_value: '',
});
const fieldTypes = [
  'text',
  'longtext',
  'number',
  'date',
  'boolean',
  'select',
  'multiselect',
  'email',
  'phone',
  'url',
  'member',
];
const nameOf = (profile) =>
  [profile.first_name, profile.middle_name, profile.last_name].filter(Boolean).join(' ');
async function api(method, input = {}) {
  const result = await window.orbit.family[method](input);
  if (result.error) {
    const error = new Error(result.error);
    error.code = result.code;
    throw error;
  }
  return result.data;
}

function CustomInput({ field, value, change, members, disabled = false, prefix = '' }) {
  const label = prefix + field.label + (field.required ? ' *' : '');
  if (field.type === 'boolean')
    return (
      <label>
        {label}
        <select
          aria-label={label}
          disabled={disabled}
          value={value === true ? 'yes' : value === false ? 'no' : ''}
          onChange={(event) =>
            change(event.target.value === '' ? null : event.target.value === 'yes')
          }
        >
          <option value="">Choose</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
    );
  if (['select', 'multiselect', 'member'].includes(field.type))
    return (
      <label>
        {label}
        <select
          aria-label={label}
          disabled={disabled}
          multiple={field.type === 'multiselect'}
          value={value ?? (field.type === 'multiselect' ? [] : '')}
          onChange={(event) =>
            change(
              field.type === 'multiselect'
                ? Array.from(event.target.selectedOptions, (option) => option.value)
                : event.target.value,
            )
          }
        >
          {field.type !== 'multiselect' && <option value="">Choose</option>}
          {field.type === 'member'
            ? members.map((row) => (
                <option key={row.id} value={row.id}>
                  {nameOf(row.profile)}
                  {row.archived ? ' (archived)' : ''}
                </option>
              ))
            : field.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
        </select>
      </label>
    );
  return (
    <label>
      {label}
      {field.type === 'longtext' ? (
        <textarea
          aria-label={label}
          disabled={disabled}
          value={value ?? ''}
          onChange={(event) => change(event.target.value)}
          rows={3}
        />
      ) : (
        <input
          aria-label={label}
          disabled={disabled}
          type={['number', 'date', 'email', 'url'].includes(field.type) ? field.type : 'text'}
          step={field.type === 'number' ? 'any' : undefined}
          value={value ?? ''}
          onChange={(event) =>
            change(
              field.type === 'number' && event.target.value !== ''
                ? Number(event.target.value)
                : event.target.value,
            )
          }
        />
      )}
      {field.description && <small>{field.description}</small>}
    </label>
  );
}

export default function FamilyWorkspace() {
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);

  const memberSnapshot = useRef(null);

  const [organizationMember, setOrganizationMember] = useState('');
  const [documentMember, setDocumentMember] = useState(''),
    [documentAccess, setDocumentAccess] = useState(false);
  const [relationInitial, setRelationInitial] = useState(null),
    [relativeFrom, setRelativeFrom] = useState('');
  const [trees, setTrees] = useState([]),
    [tree, setTree] = useState(''),
    [newTree, setNewTree] = useState('');
  const [tab, setTab] = useState('Overview'),
    [query, setQuery] = useState(''),
    [archived, setArchived] = useState(false);
  const [data, setData] = useState({
    members: [],
    fields: [],
    role: 'Viewer',
    can_sensitive: false,
  });
  const [editor, setEditor] = useState(null),
    [field, setField] = useState(null),
    [people, setPeople] = useState([]),
    [log, setLog] = useState([]);
  const [email, setEmail] = useState(''),
    [role, setRole] = useState('Viewer'),
    [sensitive, setSensitive] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    sequence = useRef(0);
  useEffect(() => {
    alive.current = true;
    api('trees')
      .then((rows) => {
        if (alive.current) {
          setTrees(rows);
          if (rows.length) setTree(rows[0].id);
        }
      })
      .catch((err) => {
        if (alive.current) setError(err.message);
      });
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    const version = ++sequence.current;
    setEditor(null);
    setField(null);
    setRelationInitial(null);
    setRelativeFrom('');
    setDocumentMember('');
    setDocumentAccess(false);
    setOrganizationMember('');
    setPeople([]);
    setLog([]);
    setError('');
    setNotice('');
    setData({ members: [], fields: [], role: 'Viewer', can_sensitive: false });
    if (!tree) return;
    api('list', { tree, archived: true })
      .then((value) => {
        if (alive.current && version === sequence.current) setData(value);
      })
      .catch((err) => {
        if (alive.current && version === sequence.current) setError(err.message);
      });
  }, [tree]);
  const admin = data.role === 'Administrator',
    edit = data.role !== 'Viewer';
  const activeFields = data.fields.filter((item) => !item.archived);
  const members = data.members.filter(
    (row) =>
      (archived || !row.archived) &&
      (!query ||
        JSON.stringify({ ...row.profile, photo: '' })
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  async function reload() {
    const value = await api('list', { tree, archived: true });
    if (alive.current) setData(value);
  }
  async function run(work) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (err) {
      if (alive.current) setError(err.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function openMember(id, reveal = false) {
    const row = await api('get', { tree, id, reveal });
    if (alive.current) {
      setEditor(row);
      setTab('Members');
    }
  }

  function startMember(relative = '') {
    if (busy || !edit) return;

    setRelativeFrom(typeof relative === 'string' ? relative : '');

    const custom = {};

    for (const item of activeFields) {
      if (!item.sensitive && item.default_value !== null) {
        custom[item.id] = item.default_value;
      }
    }

    const draft = {
      profile: emptyProfile(),
      custom,
      hidden: [],
    };

    memberSnapshot.current = structuredClone(draft);

    setEditor(draft);
    setMemberDialogOpen(true);
    setTab('Members');
    setError('');
  }

  function updateProfile(key, value) {
    setEditor((previous) => ({ ...previous, profile: { ...previous.profile, [key]: value } }));
  }
  async function saveMember() {
    const input = { tree, ...editor };
    let row;
    try {
      row = await api('save', input);
    } catch (err) {
      if (err.code !== 'DUPLICATE' || !window.confirm(err.message + ' Create a separate person?'))
        throw err;
      row = await api('save', { ...input, allow_duplicate: true });
    }
    setEditor(row);
    finishMemberDialog();

    await reload();
    setNotice('Member saved.');
    if (relativeFrom && !editor.id) {
      setRelationInitial({ from_id: relativeFrom, to_id: row.id });
      setRelativeFrom('');
      setTab('Relationships');
    }
  }
  async function photo(file) {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 10 * 1024 * 1024)
      throw new Error('Choose a PNG/JPEG photo up to 10 MB.');
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Cannot read this image.'));
      reader.readAsDataURL(file);
    });
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Cannot read this image.'));
      image.src = url;
    });
    if (image.width * image.height > 25000000) throw new Error('Choose a smaller image.');
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 256 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    updateProfile('photo', canvas.toDataURL('image/jpeg', 0.8));
  }
  const tabs = [
    'Overview',
    'Family Tree',
    'Members',
    'Relationships',
    'Households',
    'Locations',
    'Events',
    ...(data.can_documents ? ['Documents'] : []),
    ...(admin ? ['Custom fields', 'Access', 'Audit'] : []),
  ];

  function openEditDialog() {
    if (!editor || busy) return;

    memberSnapshot.current = structuredClone(editor);
    setMemberDialogOpen(true);
  }

  function closeMemberDialog() {
    if (busy) return;

    const original = memberSnapshot.current;

    const changed = JSON.stringify(editor) !== JSON.stringify(original);

    if (changed && !window.confirm('Discard unsaved changes?')) {
      return;
    }

    setEditor(original?.id ? original : null);
    memberSnapshot.current = null;
    setMemberDialogOpen(false);
    setRelativeFrom('');
    setError('');
  }

  function finishMemberDialog() {
    memberSnapshot.current = null;
    setMemberDialogOpen(false);
  }

  function toggleMemberArchive() {
    if (!editor?.id || busy || !edit) return;

    const member = editor;

    const confirmed = window.confirm(
      member.archived
        ? 'Restore this member?'
        : 'Archive this member? The profile will be preserved.',
    );

    if (!confirmed) return;

    void run(async () => {
      await api('archive', {
        tree,
        id: member.id,
        revision: member.revision,
        archived: !member.archived,
      });

      await reload();
      await openMember(member.id);

      setNotice(member.archived ? 'Member restored.' : 'Member archived.');
    });
  }

  return (
    <section className="family-workspace">
      <PageHeader
        title="Family Records"
        description="Manage family members, relationships and documents."
        actions={
          <>
            <IconButton
              icon={RefreshCw}
              label="Refresh family records"
              disabled={busy || !tree}
              onClick={() => void run(reload)}
            />

            {tree && edit && (
              <IconButton
                icon={Plus}
                label="Add family member"
                variant="outline"
                disabled={busy}
                onClick={() => startMember()}
              />
            )}
          </>
        }
      />

      <div className="family-control-bar">
        <div className="family-selector">
          <span>Family</span>

          <select
            aria-label="Family"
            disabled={busy}
            value={tree}
            onChange={(event) => {
              setTree(event.target.value);
              setTab('Overview');
              setQuery('');
            }}
          >
            <option value="">Choose family</option>

            {trees.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </div>

        <form
          className="family-create-form"
          onSubmit={(event) => {
            event.preventDefault();

            void run(async () => {
              const row = await api('createTree', {
                name: newTree,
              });

              setTrees(await api('trees'));
              setTree(row.id);
              setNewTree('');
              setTab('Overview');
              setQuery('');
            });
          }}
        >
          <input
            aria-label="New family name"
            placeholder="New family name..."
            value={newTree}
            disabled={busy}
            maxLength={100}
            onChange={(event) => setNewTree(event.target.value)}
          />

          <IconButton
            icon={Plus}
            label="Create family"
            variant="outline"
            disabled={busy || !newTree.trim()}
            onClick={() => {
              void run(async () => {
                const row = await api('createTree', {
                  name: newTree,
                });

                setTrees(await api('trees'));
                setTree(row.id);
                setNewTree('');
                setTab('Overview');
                setQuery('');
              });
            }}
          />
        </form>
      </div>
      {error && (
        <p className="family-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!tree ? (
        <p>Create your first family collection to begin.</p>
      ) : (
        <>
          <nav className="family-tabs" aria-label="Family sections">
            {tabs.map((item) => (
              <button
                key={item}
                disabled={busy}
                aria-pressed={tab === item}
                onClick={() =>
                  void run(async () => {
                    setTab(item);
                    if (['Households', 'Locations', 'Events'].includes(item))
                      setOrganizationMember('');
                    if (item === 'Access') setPeople(await api('access', { tree }));
                    if (item === 'Audit') setLog(await api('audit', { tree }));
                  })
                }
              >
                {item}
              </button>
            ))}
            <span>{data.role}</span>
          </nav>
          {tab === 'Overview' && (
            <div className="family-overview">
              <div className="family-stats">
                <article>
                  <strong>{data.members.filter((row) => !row.archived).length}</strong>Active
                  members
                </article>
                <article>
                  <strong>{data.members.filter((row) => row.archived).length}</strong>Archived
                  members
                </article>
                <article>
                  <strong>{activeFields.length}</strong>Custom fields
                </article>
              </div>
              <div className="family-actions">
                {edit && (
                  <button disabled={busy} onClick={startMember}>
                    Add member
                  </button>
                )}
                <button disabled={busy} onClick={() => setTab('Members')}>
                  Browse members
                </button>
              </div>
              {data.can_documents && (
                <FamilyDocumentAlerts
                  tree={tree}
                  onOpen={() => {
                    setDocumentMember('');
                    setTab('Documents');
                  }}
                />
              )}
              <OrganizationDashboard
                tree={tree}
                onOpen={(value) => {
                  setOrganizationMember('');
                  setTab(value);
                }}
              />
              <h4>Recently updated</h4>
              {data.members.slice(0, 8).map((row) => (
                <button
                  className="family-recent"
                  key={row.id}
                  disabled={busy}
                  onClick={() => void run(() => openMember(row.id))}
                >
                  {nameOf(row.profile)}
                  <small>
                    {row.archived ? 'Archived · ' : ''}
                    {new Date(row.updated_at).toLocaleString()}
                  </small>
                </button>
              ))}
            </div>
          )}
          {tab === 'Documents' && data.can_documents && (
            <FamilyDocuments
              key={tree}
              tree={tree}
              members={data.members}
              edit={edit}
              busy={busy}
              run={run}
              initialMember={documentMember}
              onOpenMember={(id) => void run(() => openMember(id))}
            />
          )}
          {['Households', 'Locations', 'Events'].includes(tab) && (
            <FamilyOrganization
              key={tree + '-' + tab}
              tree={tree}
              members={data.members}
              section={tab}
              initialMember={organizationMember}
              edit={edit}
              busy={busy}
              run={run}
              onOpenMember={(id) => void run(() => openMember(id))}
            />
          )}
          {tab === 'Family Tree' && (
            <FamilyTree
              key={tree}
              tree={tree}
              edit={edit}
              run={run}
              onOpen={(id) => void run(() => openMember(id))}
              onLink={(id) => {
                setRelationInitial({ from_id: id });
                setTab('Relationships');
              }}
              onAddMember={startMember}
            />
          )}
          {tab === 'Relationships' && (
            <RelationshipEditor
              key={tree}
              tree={tree}
              members={data.members}
              edit={edit}
              busy={busy}
              run={run}
              initial={relationInitial}
              onAddMember={startMember}
            />
          )}
          {tab === 'Members' && (
            <div className={`family-members-layout ${editor?.id ? 'has-details' : ''}`}>
              <FamilyMemberDirectory
                key={tree}
                members={members}
                query={query}
                onQueryChange={setQuery}
                archived={archived}
                onArchivedChange={setArchived}
                selectedId={editor?.id}
                onSelect={(id) => void run(() => openMember(id))}
                onAdd={() => startMember()}
                canEdit={edit}
                busy={busy}
              />
              {editor?.id && (
                <DetailPanel
                  title={nameOf(editor.profile)}
                  description="Member profile"
                  className="family-detail-panel"
                  onClose={() => {
                    if (!busy) {
                      setEditor(null);
                      setRelativeFrom('');
                    }
                  }}
                  actions={
                    <IconButton
                      icon={edit && !editor.archived ? Pencil : Eye}
                      label={edit && !editor.archived ? 'Edit member' : 'View full profile'}
                      disabled={busy}
                      onClick={openEditDialog}
                    />
                  }
                  footer={
                    <div className="flex flex-wrap items-center gap-2">
                      <IconButton
                        icon={House}
                        label="Households and addresses"
                        disabled={busy}
                        onClick={() => {
                          setOrganizationMember(editor.id);
                          setTab('Households');
                        }}
                      />

                      <IconButton
                        icon={CalendarDays}
                        label="Member events"
                        disabled={busy}
                        onClick={() => {
                          setOrganizationMember(editor.id);
                          setTab('Events');
                        }}
                      />

                      {data.can_documents && (
                        <IconButton
                          icon={FileText}
                          label="Member documents"
                          disabled={busy}
                          onClick={() => {
                            setDocumentMember(editor.id);
                            setTab('Documents');
                          }}
                        />
                      )}

                      {edit && !editor.archived && (
                        <IconButton
                          icon={GitFork}
                          label="Link family relationship"
                          disabled={busy}
                          onClick={() => {
                            setRelationInitial({
                              from_id: editor.id,
                            });

                            setTab('Relationships');
                          }}
                        />
                      )}

                      {edit && (
                        <div className="ml-auto">
                          <IconButton
                            icon={editor.archived ? ArchiveRestore : Archive}
                            label={editor.archived ? 'Restore member' : 'Archive member'}
                            disabled={busy}
                            onClick={toggleMemberArchive}
                          />
                        </div>
                      )}
                    </div>
                  }
                >
                  <FamilyMemberProfile
                    member={memberSnapshot.current || editor}
                    fields={activeFields}
                    members={data.members}
                  />
                </DetailPanel>
              )}

              {editor && memberDialogOpen && (
                <FamilyMemberDialog
                  title={
                    !editor.id
                      ? 'Add family member'
                      : edit && !editor.archived
                        ? 'Edit family member'
                        : 'View family member'
                  }
                  busy={busy}
                  onClose={closeMemberDialog}
                >
                  {error && (
                    <p className="family-error mb-3" role="alert">
                      {error}
                    </p>
                  )}

                  <div className="family-editor">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void run(saveMember);
                      }}
                    >
                      <div className="family-editor-heading">
                        <h4>{editor.id ? nameOf(editor.profile) : 'New family member'}</h4>
                        {editor.archived && <span>Archived</span>}
                      </div>
                      <fieldset disabled={busy || !edit || editor.archived}>
                        <div className="family-photo">
                          {editor.profile.photo && <img src={editor.profile.photo} alt="Profile" />}
                          <label>
                            Profile photograph
                            <input
                              type="file"
                              accept="image/png,image/jpeg"
                              onChange={(event) => {
                                const file = event.target.files[0];
                                event.target.value = '';
                                void run(() => photo(file));
                              }}
                            />
                          </label>
                          {editor.profile.photo && (
                            <button type="button" onClick={() => updateProfile('photo', '')}>
                              Remove photo
                            </button>
                          )}
                        </div>
                        <div className="family-grid">
                          <MemberProfileFields
                            key={editor.id || 'new-member'}
                            profile={editor.profile}
                            onChange={updateProfile}
                          />
                          <label>
                            Living status
                            <select
                              value={editor.profile.living_status}
                              onChange={(event) =>
                                updateProfile('living_status', event.target.value)
                              }
                            >
                              {['Living', 'Deceased', 'Unknown'].map((value) => (
                                <option key={value}>{value}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Profile visibility
                            <select
                              value={editor.profile.visibility}
                              onChange={(event) => updateProfile('visibility', event.target.value)}
                            >
                              <option value="shared">Family access</option>
                              <option value="private">Creator and administrators</option>
                            </select>
                          </label>
                        </div>
                        {['biography', 'notes'].map((key) => (
                          <label key={key}>
                            {key}
                            <textarea
                              rows={3}
                              value={editor.profile[key]}
                              onChange={(event) => updateProfile(key, event.target.value)}
                            />
                          </label>
                        ))}
                      </fieldset>
                      <h4>Custom fields</h4>
                      {!activeFields.length && <p>No custom fields configured for this family.</p>}
                      {!!editor.hidden.length && (
                        <p>
                          Sensitive values are hidden.
                          {data.can_sensitive && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const row = await api('get', {
                                    tree,
                                    id: editor.id,
                                    reveal: true,
                                  });
                                  setEditor((previous) => ({
                                    ...previous,
                                    custom: { ...row.custom, ...previous.custom },
                                    hidden: row.hidden,
                                  }));
                                })
                              }
                            >
                              Reveal sensitive values
                            </button>
                          )}
                        </p>
                      )}
                      <fieldset disabled={busy || !edit || editor.archived}>
                        <div className="family-grid">
                          {activeFields.map((item) =>
                            editor.hidden.includes(item.id) ? (
                              <label key={item.id}>
                                {item.label}
                                <input
                                  disabled
                                  value="••••••••"
                                  aria-label={item.label + ' hidden'}
                                />
                              </label>
                            ) : (
                              <CustomInput
                                key={item.id}
                                field={item}
                                value={editor.custom[item.id]}
                                disabled={item.sensitive && !data.can_sensitive}
                                members={data.members}
                                change={(value) =>
                                  setEditor((previous) => ({
                                    ...previous,
                                    custom: { ...previous.custom, [item.id]: value },
                                  }))
                                }
                              />
                            ),
                          )}
                        </div>
                      </fieldset>
                      <div className="family-actions">
                        {editor.id && (
                          <>
                            <button type="button" disabled={busy} onClick={closeMemberDialog}>
                              {edit && !editor.archived ? 'Cancel' : 'Close'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setOrganizationMember(editor.id);
                                setTab('Households');
                              }}
                            >
                              Households and addresses
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setOrganizationMember(editor.id);
                                setTab('Events');
                              }}
                            >
                              Member events
                            </button>
                          </>
                        )}
                        {data.can_documents && editor.id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDocumentMember(editor.id);
                              setTab('Documents');
                            }}
                          >
                            Member documents
                          </button>
                        )}
                        {edit && !editor.archived && (
                          <button disabled={busy} type="submit">
                            Save member
                          </button>
                        )}
                        {edit && editor.id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  editor.archived
                                    ? 'Restore this member?'
                                    : 'Archive this member? The profile will be preserved.',
                                )
                              )
                                void run(async () => {
                                  await api('archive', {
                                    tree,
                                    id: editor.id,
                                    revision: editor.revision,
                                    archived: !editor.archived,
                                  });
                                  await reload();
                                  await openMember(editor.id);
                                });
                            }}
                          >
                            {editor.archived ? 'Restore member' : 'Archive member'}
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                </FamilyMemberDialog>
              )}
            </div>
          )}
          {tab === 'Custom fields' && admin && (
            <div className="family-settings">
              <div>
                <h4>Member custom fields</h4>
                <button disabled={busy} onClick={() => setField({ definition: emptyField() })}>
                  Add custom field
                </button>
                {data.fields.map((item) => (
                  <button
                    className="family-recent"
                    key={item.id}
                    disabled={busy}
                    onClick={() =>
                      setField({
                        id: item.id,
                        revision: item.revision,
                        archived: item.archived,
                        definition: { ...item, options: item.options.join('\n') },
                      })
                    }
                  >
                    {item.label}
                    <small>
                      {item.type}
                      {item.required ? ' · Required' : ''}
                      {item.sensitive ? ' · Sensitive' : ''}
                      {item.archived ? ' · Archived' : ''}
                    </small>
                  </button>
                ))}
              </div>
              {field && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      await api('saveField', { tree, ...field });
                      await reload();
                      setField(null);
                      setNotice('Custom field saved.');
                    });
                  }}
                >
                  <fieldset disabled={busy}>
                    <label>
                      Field name
                      <input
                        aria-label="Field name"
                        required
                        maxLength={80}
                        value={field.definition.label}
                        onChange={(event) =>
                          setField({
                            ...field,
                            definition: { ...field.definition, label: event.target.value },
                          })
                        }
                      />
                    </label>
                    <label>
                      Field type
                      <select
                        aria-label="Field type"
                        value={field.definition.type}
                        onChange={(event) =>
                          setField({
                            ...field,
                            definition: {
                              ...field.definition,
                              type: event.target.value,
                              default_value: '',
                            },
                          })
                        }
                      >
                        {fieldTypes.map((type) => (
                          <option key={type}>{type}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Help text
                      <input
                        value={field.definition.description}
                        maxLength={500}
                        onChange={(event) =>
                          setField({
                            ...field,
                            definition: { ...field.definition, description: event.target.value },
                          })
                        }
                      />
                    </label>
                    {['select', 'multiselect'].includes(field.definition.type) && (
                      <label>
                        Options, one per line
                        <textarea
                          aria-label="Field options"
                          rows={5}
                          value={field.definition.options}
                          onChange={(event) =>
                            setField({
                              ...field,
                              definition: { ...field.definition, options: event.target.value },
                            })
                          }
                        />
                      </label>
                    )}
                    <label className="family-check">
                      <input
                        type="checkbox"
                        checked={field.definition.required}
                        onChange={(event) =>
                          setField({
                            ...field,
                            definition: { ...field.definition, required: event.target.checked },
                          })
                        }
                      />
                      Required when saving a member
                    </label>
                    <label className="family-check">
                      <input
                        type="checkbox"
                        checked={field.definition.sensitive}
                        onChange={(event) =>
                          setField({
                            ...field,
                            definition: {
                              ...field.definition,
                              sensitive: event.target.checked,
                              default_value: '',
                            },
                          })
                        }
                      />
                      Sensitive, encrypted and hidden by default
                    </label>
                    {!field.definition.sensitive && (
                      <CustomInput
                        field={{
                          ...field.definition,
                          label: 'Default value',
                          required: false,
                          options: field.definition.options
                            .split('\n')
                            .map((value) => value.trim())
                            .filter(Boolean),
                        }}
                        value={field.definition.default_value}
                        members={data.members}
                        change={(value) =>
                          setField({
                            ...field,
                            definition: { ...field.definition, default_value: value },
                          })
                        }
                      />
                    )}
                    {field.id && (
                      <label className="family-check">
                        <input
                          type="checkbox"
                          checked={field.archived}
                          onChange={(event) =>
                            setField({ ...field, archived: event.target.checked })
                          }
                        />
                        Archive field and preserve its values
                      </label>
                    )}
                    <button>Save custom field</button>
                    <p>
                      Defaults apply to new members. Existing values survive field renaming and
                      archiving.
                    </p>
                  </fieldset>
                </form>
              )}
            </div>
          )}
          {tab === 'Access' && admin && (
            <div className="family-settings">
              <div>
                <h4>Family access</h4>
                <p>Accounts must already exist in this Orbit installation.</p>
                {people.map((person) => (
                  <article className="family-access-row" key={person.user_id}>
                    <strong>{person.name}</strong>
                    <small>
                      {person.email} · {person.role}
                      {person.owner_id === person.user_id ? ' · Owner' : ''}
                      {person.sensitive ? ' · Sensitive access' : ''}
                      {person.documents || person.role === 'Administrator' ? ' · Documents' : ''}
                    </small>
                  </article>
                ))}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await api('setAccess', {
                      tree,
                      email,
                      role,
                      sensitive,
                      documents: documentAccess,
                    });
                    setPeople(await api('access', { tree }));
                    setEmail('');
                    setNotice('Access updated.');
                  });
                }}
              >
                <fieldset disabled={busy}>
                  <label>
                    Existing account email
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </label>
                  <label>
                    Role
                    <select value={role} onChange={(event) => setRole(event.target.value)}>
                      {['Viewer', 'Editor', 'Administrator', 'Remove'].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                  <label className="family-check">
                    <input
                      type="checkbox"
                      checked={sensitive}
                      onChange={(event) => setSensitive(event.target.checked)}
                    />
                    Allow sensitive custom-field access
                  </label>
                  <label className="family-check">
                    <input
                      type="checkbox"
                      checked={documentAccess}
                      onChange={(event) => setDocumentAccess(event.target.checked)}
                    />
                    Allow identity document access
                  </label>
                  <button>Save access</button>
                </fieldset>
              </form>
            </div>
          )}
          {tab === 'Audit' && admin && (
            <div className="family-audit">
              <h4>Recent activity</h4>
              {log.map((row, index) => (
                <article key={index}>
                  <strong>{row.action}</strong>
                  <span>
                    {row.name} · {new Date(row.created_at).toLocaleString()}
                  </span>
                  <small>{row.target}</small>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
