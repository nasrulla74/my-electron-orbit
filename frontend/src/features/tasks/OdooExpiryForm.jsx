import React, { useEffect, useRef, useState } from 'react';
import CustomerRouting from './CustomerRouting.jsx';

const emptyConnection = () => ({ name: 'Recruitment', origin: 'https://recruit.appeul.com', database: '',
  login: '', secret: '', token: '', chat_id: '', model: '', action_id: 411 });
export const emptyExpiry = () => ({ revision: '', group_field: '', name_field: 'display_name',
  reference_field: '', date_fields: [], days: 15, timezone: 'Indian/Maldives', include_overdue: false, domain: [] });

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function OdooExpiryForm({ model, prompt, onChange }) {
  const [profiles, setProfiles] = useState([]);
  const [draft, setDraft] = useState(emptyConnection);
  const [chats, setChats] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('[]');
  const live = useRef(false);
  let spec;
  try { spec = { ...emptyExpiry(), ...JSON.parse(prompt) }; } catch { spec = emptyExpiry(); }
  const profile = profiles.find(row => row.id === model);
  const fields = Object.entries(profile?.schema.fields || {}).map(([id, field]) => ({ id, ...field }));
  const named = fields.filter(field => ['char', 'many2one'].includes(field.type));
  const dates = fields.filter(field => ['date', 'datetime'].includes(field.type));

  useEffect(() => {
    live.current = true;
    void request(window.orbit.expiry.list()).then(rows => { if (live.current) setProfiles(rows); })
      .catch(err => { if (live.current) setError(err.message); });
    return () => { live.current = false; };
  }, []);
  useEffect(() => {
    try { setFilter(JSON.stringify(JSON.parse(prompt).domain || [])); } catch { setFilter('[]'); }
    setPreview(null);
  }, [model]);

  function update(patch) {
    setPreview(null);
    onChange({ prompt: JSON.stringify({ ...spec, ...patch }) });
  }
  function select(row) {
    setFilter('[]'); setPreview(null);
    if (!row) { onChange({ model: '', prompt: JSON.stringify(emptyExpiry()) }); return; }
    if (row.id === model && profile?.origin === row.origin && profile.database === row.database
        && profile.schema.model === row.schema.model && spec.revision) {
      const kept = { ...spec, revision: row.revision,
        group_field: row.schema.fields[spec.group_field] ? spec.group_field : '',
        name_field: row.schema.fields[spec.name_field] ? spec.name_field : '',
        reference_field: row.schema.fields[spec.reference_field] ? spec.reference_field : '',
        date_fields: spec.date_fields.filter(name => ['date', 'datetime'].includes(row.schema.fields[name]?.type)) };
      setFilter(JSON.stringify(kept.domain));
      onChange({ model: row.id, prompt: JSON.stringify(kept) });
      return;
    }
    const all = Object.entries(row.schema.fields).map(([id, value]) => ({ id, ...value }));
    const groups = all.filter(field => ['char', 'many2one'].includes(field.type) && /client|customer/i.test(field.id + ' ' + field.string));
    const group = groups.find(field => field.type === 'many2one') || groups[0];
    const person = all.find(field => ['char', 'many2one'].includes(field.type) && /partner.*name|expatriate.*name|employee.*name/i.test(field.string));
    const reference = all.find(field => ['char', 'integer'].includes(field.type) && /work.*permit|permit.*number|wp.*number/i.test(field.id + ' ' + field.string));
    onChange({ model: row.id, prompt: JSON.stringify({ ...emptyExpiry(), revision: row.revision,
      group_field: group?.id || '', name_field: person?.id || (row.schema.fields.display_name ? 'display_name' : 'name'),
      reference_field: reference?.id || '', date_fields: all.filter(field => ['date', 'datetime'].includes(field.type)
        && /expir|valid.*until/i.test(field.id + ' ' + field.string)).map(field => field.id) }) });
  }
  function input(name, value) { setDraft(current => ({ ...current, [name]: value })); }
  async function perform(method) {
    setBusy(true); setError(''); setNotice('');
    try {
      const value = await request(window.orbit.expiry[method](
        method === 'save' ? draft : method === 'chats' ? { id: draft.id, token: draft.token }
          : { id: model, spec: prompt },
      ));
      if (!live.current) return;
      if (method === 'save') {
        const row = draft.id ? value.find(item => item.id === draft.id) : value.find(item => !profiles.some(old => old.id === item.id));
        setProfiles(value); setDraft({ ...emptyConnection(), ...row, model: row.schema.model, secret: '', token: '' });
        select(row); setNotice('Connections verified and saved securely. Review the fields, preview, then save the task.');
      } else if (method === 'chats') {
        setChats(value); setNotice(value.length ? 'Choose a Telegram chat below.' : 'No chats found. Send /start to your bot, then try again.');
      } else if (method === 'remove') {
        setProfiles(value); setDraft(emptyConnection()); select(null); setNotice('Stored credentials deleted. Pause or update tasks that used this connection.');
      } else if (method === 'preview') { setPreview(value); setNotice('Preview only. No Telegram messages were sent.'); }
      else setNotice('Telegram test message sent.');
    } catch (err) { if (live.current) setError(err.message); }
    finally { if (live.current) setBusy(false); }
  }

  return <div className='expiry-settings'>
    <label>Odoo / Telegram connection<select aria-label='Expiry connection' value={model} disabled={busy}
      onChange={event => select(profiles.find(row => row.id === event.target.value))}>
      <option value=''>Choose connection</option>
      {profiles.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>
    <details>
      <summary>Connection settings</summary>
      <p className='tasks-note'>Use an Odoo account that can read the recruitment records. Leave saved keys blank to keep them.</p>
      <fieldset disabled={busy}>
        <div className='tasks-toolbar'>
          <button type='button' onClick={() => { setDraft(emptyConnection()); setChats([]); }}>New connection</button>
          <button type='button' disabled={!profile} onClick={() => {
            setDraft({ ...emptyConnection(), ...profile, model: profile.schema.model, secret: '', token: '' });
          }}>Edit selected connection</button>
          <button type='button' disabled={!profile} onClick={() => {
            if (window.confirm('Delete this connection and its stored credentials?')) void perform('remove');
          }}>Delete selected connection</button>
        </div>
        <div className='tasks-fields'>
          <label>Connection name<input aria-label='Connection name' value={draft.name} onChange={event => input('name', event.target.value)} /></label>
          <label>Odoo address<input aria-label='Odoo address' value={draft.origin} onChange={event => input('origin', event.target.value)} /></label>
          <label>Database<input aria-label='Odoo database' value={draft.database} onChange={event => input('database', event.target.value)} /></label>
          <label>Login<input aria-label='Odoo login' value={draft.login} onChange={event => input('login', event.target.value)} /></label>
          <label>Password / API key<input aria-label='Odoo secret' type='password' autoComplete='new-password' value={draft.secret} onChange={event => input('secret', event.target.value)} /></label>
          <label>Telegram bot token<input aria-label='Telegram bot token' type='password' autoComplete='new-password' value={draft.token} onChange={event => input('token', event.target.value)} /></label>
          <label>Telegram chat ID<input aria-label='Telegram chat ID' value={draft.chat_id} onChange={event => input('chat_id', event.target.value)} /></label>
          <label>Odoo action number<input aria-label='Odoo action number' type='number' value={draft.action_id} onChange={event => input('action_id', event.target.value)} /></label>
          <label>Technical model (optional)<input aria-label='Technical model' value={draft.model} placeholder='Detect from action 411' onChange={event => input('model', event.target.value)} /></label>
        </div>
        <div className='tasks-toolbar'>
          <button type='button' onClick={() => perform('chats')}>Find Telegram chats</button>
          <button type='button' onClick={() => perform('save')}>Test and save connection</button>
        </div>
        {chats.length > 0 && <label>Available Telegram chats<select aria-label='Available Telegram chats' value={draft.chat_id}
          onChange={event => input('chat_id', event.target.value)}>
          <option value=''>Choose chat</option>
          {chats.map(chat => <option key={chat.id} value={chat.id}>{chat.name} · {chat.id}</option>)}
        </select></label>}
      </fieldset>
    </details>
    {error && <div className='tasks-error' role='alert'>{error}</div>}
    {notice && <p role='status'>{notice}</p>}
    {profile && <>
      <label>Delivery destination<select aria-label='Delivery destination' value={spec.delivery || 'single'} onChange={event => update({ delivery: event.target.value })}>
        <option value='single'>My configured Telegram chat</option>
        <option value='customers'>Each customer’s Telegram chat</option>
      </select></label>
      {spec.delivery === 'customers' && <CustomerRouting key={model + ':' + profile.revision + ':' + spec.group_field}
        profile={profile} field={spec.group_field} onChanged={() => setPreview(null)} />}
      <p className='tasks-note'>Model: {profile.schema.model}. Checks use this Odoo account’s record permissions.
        Group by the Client/Customer field, rather than Odoo’s internal company field.</p>
      {profile.revision !== spec.revision && <p className='tasks-error'>Connection changed.
        <button type='button' onClick={() => select(profile)}>Use updated connection</button></p>}
      <fieldset disabled={busy}>
        <div className='tasks-fields'>
          <label>Group by client/customer<select aria-label='Group by client/customer' value={spec.group_field} onChange={event => update({ group_field: event.target.value })}>
            <option value=''>Choose client/customer field</option>
            {named.map(field => <option key={field.id} value={field.id}>{field.string} ({field.id})</option>)}
          </select></label>
          <label>Expatriate name<select aria-label='Expatriate name' value={spec.name_field} onChange={event => update({ name_field: event.target.value })}>
            <option value=''>Choose expatriate name field</option>
            {named.map(field => <option key={field.id} value={field.id}>{field.string} ({field.id})</option>)}
          </select></label>
          <label>Work permit / reference<select aria-label='Work permit reference' value={spec.reference_field} onChange={event => update({ reference_field: event.target.value })}>
            <option value=''>None</option>
            {fields.filter(field => ['char', 'integer'].includes(field.type)).map(field => <option key={field.id} value={field.id}>{field.string} ({field.id})</option>)}
          </select></label>
          <label>Alert window (days)<input aria-label='Alert window days' type='number' min={15} max={365} value={spec.days} onChange={event => update({ days: Number(event.target.value) })} /></label>
          <label>Date timezone<input aria-label='Date timezone' value={spec.timezone} onChange={event => update({ timezone: event.target.value })} /></label>
        </div>
        <p>Expiry dates to check</p>
        <div className='expiry-dates'>{dates.map(field => <label className='tasks-check' key={field.id}>
          <input type='checkbox' checked={spec.date_fields.includes(field.id)} onChange={event => update({ date_fields: event.target.checked
            ? [...spec.date_fields, field.id] : spec.date_fields.filter(id => id !== field.id) })} />
          {field.string} ({field.id})
        </label>)}</div>
        <label className='tasks-check'><input type='checkbox' checked={spec.include_overdue} onChange={event => update({ include_overdue: event.target.checked })} />Include overdue dates</label>
        <details><summary>Record filter</summary>
          <p className='tasks-note'>Optional JSON conditions, for example [["active","=",true]]. Browser search filters are not copied.</p>
          <textarea aria-label='Record filter JSON' rows={3} value={filter} onChange={event => {
            const text = event.target.value; setFilter(text);
            try { const domain = JSON.parse(text); onChange({ prompt: JSON.stringify({ ...spec, domain }) }); setError(''); }
            catch {
              onChange({ prompt: JSON.stringify({ ...spec, domain: null }) });
              setError('Record filter must be valid JSON before saving.');
            }
          }} />
        </details>
        <div className='tasks-toolbar'>
          <button type='button' onClick={() => perform('preview')}>Preview expiry report</button>
          <button type='button' onClick={() => perform('testTelegram')}>{spec.delivery === 'customers' ? 'Send test to my configured chat' : 'Send Telegram test'}</button>
        </div>
      </fieldset>
    </>}
    {preview && <div className='expiry-preview'><strong>{preview.alerts} expiry dates · {preview.companies} clients · {preview.today}</strong>
      {!preview.alerts && <p>No matching dates in the selected window.</p>}
      {preview.skipped?.map(row => <p key={row.company} className='tasks-error'>Skipped: {row.name} · {row.reason}</p>)}
      {preview.messages.map((message, index) => <div key={index}><strong>To: {message.chat_name} ({message.chat_id})</strong><pre>{message.text}</pre></div>)}
    </div>}
  </div>;
}
