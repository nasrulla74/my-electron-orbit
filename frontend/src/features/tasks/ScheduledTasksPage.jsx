import React, { useEffect, useRef, useState } from 'react';
import '../../styles/tasks.css';
import OdooExpiryForm, { emptyExpiry } from './OdooExpiryForm.jsx';

const localTime = value => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const display = value => value ? new Date(value).toLocaleString() : '—';
const blank = () => ({ title: '', prompt: '', provider: '', model: '', kind: 'once',
  minutes: 60, start_at: localTime(Date.now() + 120000), enabled: true });
async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function ScheduledTasksPage({ user }) {
  const [tasks, setTasks] = useState([]);
  const [connections, setConnections] = useState([]);
  const [form, setForm] = useState(blank);
  const [selected, setSelected] = useState('');
  const [history, setHistory] = useState([]);
  const [run, setRun] = useState(null);
  const [tab, setTab] = useState('edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);
  const selectedId = useRef('');
  const runId = useRef('');
  const version = useRef(0);
  const provider = connections.find(row => row.id === form.provider);
  const task = tasks.find(row => row.id === selected);
  const active = tasks.some(row => row.running);
  const snapshot = run ? JSON.parse(run.snapshot_json) : null;
  const isExpiry = form.provider === 'odoo_expiry';

  async function refresh() {
    const stamp = ++version.current;
    const id = selectedId.current;
    const response = await window.orbit.tasks.list();
    if (response.error) throw new Error(response.error);
    const rows = response.data;
    const runs = id ? await request(window.orbit.tasks.history(id)) : [];
    const resultId = runId.current || runs[0]?.id;
    const result = resultId ? await request(window.orbit.tasks.result(resultId)) : null;
    if (mounted.current && stamp === version.current && id === selectedId.current) {
      setTasks(rows); setHistory(runs); setRun(result); setLoadError(response.warning || '');
    }
  }
  useEffect(() => {
    mounted.current = true;
    if (!user) return () => { mounted.current = false; };
    void request(window.orbit.ai.list()).then(rows => {
      if (!mounted.current) return;
      const ready = rows.filter(row => row.configured && row.models.length);
      setConnections(ready);
      setForm(value => value.provider ? value : { ...value, provider: ready[0]?.id || '',
        model: ready[0]?.selectedModel || ready[0]?.models[0]?.id || '' });
    }).catch(err => { if (mounted.current) setError(err.message); });
    const poll = () => void refresh().catch(err => { if (mounted.current) setLoadError(err.message); });
    poll(); const timer = setInterval(poll, 2000);
    return () => { mounted.current = false; clearInterval(timer); ++version.current; };
  }, [user?.id]);

  function open(row) {
    ++version.current;
    selectedId.current = row?.id || ''; runId.current = '';
    setSelected(selectedId.current); setHistory([]); setRun(null);
    setError(''); setNotice(''); setTab(row ? 'runs' : 'edit');
    setForm(row ? { ...row, start_at: localTime(Math.max(row.next_at || row.start_at, Date.now() + 120000)) }
      : { ...blank(), provider: connections[0]?.id || '', model: connections[0]?.selectedModel || connections[0]?.models[0]?.id || '' });
    void refresh().catch(err => { if (mounted.current) setError(err.message); });
  }
  function field(name, value) { setForm(current => ({ ...current, [name]: value })); }
  async function act(method, input) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await request(window.orbit.tasks[method](input));
      if (!mounted.current) return;
      if (method === 'save') {
        selectedId.current = result.id; setSelected(result.id); setTab('runs');
        runId.current = ''; setNotice('Task saved.');
      }
      if (method === 'run') { runId.current = result.id; setTab('runs'); }
      if (method === 'toggle') setForm(current => ({ ...current, enabled: input.enabled }));
      if (method === 'remove') { open(null); }
      await refresh();
    } catch (err) { if (mounted.current) setError(err.message); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    await act('save', { ...form, id: selected || undefined,
      start_at: new Date(form.start_at).getTime(), minutes: Number(form.minutes) });
  }

  if (!user) return <p>Sign in to create scheduled tasks.</p>;
  return <section className='orbit-tasks'>
    <aside className='tasks-list'>
      <button onClick={() => open(null)} disabled={busy}>New task</button>
      <h3>Scheduled tasks</h3>
      {!tasks.length && <p>No tasks yet.</p>}
      {tasks.map(row => <button key={row.id} className={selected === row.id ? 'selected' : ''}
        onClick={() => open(row)} disabled={busy}>
        <strong>{row.title}</strong>
        <small>{row.provider === 'odoo_expiry' ? 'Odoo expiry → Telegram' : 'AI prompt'} · {row.running ? 'Running' : row.enabled ? 'Scheduled' : 'Paused / finished'}</small>
        <small>Next: {row.enabled ? display(row.next_at) : '—'}</small>
      </button>)}
    </aside>
    <div className='tasks-main'>
      <div className='tasks-toolbar'>
        <strong>{task?.title || (isExpiry ? 'New expiry task' : 'New AI task')}</strong>
        {selected && <>
          <button onClick={() => setTab('edit')} disabled={busy || task?.running}>Edit</button>
          <button onClick={() => setTab('runs')}>Runs</button>
          <button onClick={() => act('toggle', { id: selected, enabled: !task?.enabled })} disabled={busy}>
            {task?.enabled ? 'Pause' : 'Enable'}</button>
          <button onClick={() => act('run', { id: selected })} disabled={busy || active}>Run now</button>
          <button onClick={() => act('stop', { id: selected })} disabled={busy || !task?.running}>Stop</button>
          <button onClick={() => {
            if (window.confirm('Delete this task and its run history?')) void act('remove', { id: selected });
          }} disabled={busy || task?.running}>Delete</button>
        </>}
      </div>
      <p className='tasks-note'>Runs while Orbit is open and you are signed in. Missed runs execute once on return.
        Pausing stops future runs; Stop cancels the current run. {isExpiry || task?.provider === 'odoo_expiry'
          ? 'No AI provider is used. Run now sends Telegram alerts; Preview checks the report without sending.'
          : 'AI requests may incur provider charges.'}</p>
      {(error || loadError) && <div className='tasks-error' role='alert'>{error || loadError}</div>}
      {notice && <p role='status'>{notice}</p>}
      {tab === 'edit' ? <form className='tasks-form' onSubmit={save}>
        <label>Task type<select aria-label='Task type' value={isExpiry ? 'odoo_expiry' : 'ai'} onChange={event => {
          setForm(current => event.target.value === 'odoo_expiry' ? { ...current,
            provider: 'odoo_expiry', model: '', prompt: JSON.stringify(emptyExpiry()),
            kind: 'interval', minutes: 1440, enabled: false,
            title: current.title || 'Expatriate expiry reminders' }
            : { ...current, provider: connections[0]?.id || '',
              model: connections[0]?.selectedModel || connections[0]?.models[0]?.id || '', prompt: '' });
        }}><option value='ai'>AI prompt</option><option value='odoo_expiry'>Odoo expiry → Telegram</option></select></label>
        <label>Task name<input aria-label='Task name' required maxLength={100} value={form.title} onChange={event => field('title', event.target.value)} /></label>
        {isExpiry ? <OdooExpiryForm key={selected || 'new'} model={form.model} prompt={form.prompt}
          onChange={patch => setForm(current => ({ ...current, ...patch }))} /> : <>
        <div className='tasks-fields'>
          <label>Provider<select aria-label='Provider' required value={form.provider} onChange={event => {
            const next = connections.find(row => row.id === event.target.value);
            setForm(current => ({ ...current, provider: next.id, model: next.selectedModel || next.models[0]?.id || '' }));
          }}><option value='' disabled>Choose provider</option>
            {connections.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <label>Model<select aria-label='Model' required value={form.model} onChange={event => field('model', event.target.value)}>
            <option value='' disabled>Choose model</option>
            {provider?.models.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}
          </select></label>
        </div>
        {!connections.length && <p>Configure and test a connection in Profile settings → APIs &amp; AI models.</p>}
        <label>Prompt<textarea aria-label='Prompt' required rows={7} maxLength={16000} value={form.prompt} onChange={event => field('prompt', event.target.value)} /></label>
        </>}
        <div className='tasks-fields'>
          <label>Schedule<select aria-label='Schedule' disabled={isExpiry} value={form.kind} onChange={event => field('kind', event.target.value)}>
            <option value='once'>Once</option><option value='interval'>Repeat at an interval</option>
          </select></label>
          <label>Start time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            <input required type='datetime-local' value={form.start_at} onChange={event => field('start_at', event.target.value)} /></label>
          {form.kind === 'interval' && <label>Repeat every (minutes)
            <input required type='number' disabled={isExpiry} min={1} max={525600} value={form.minutes} onChange={event => field('minutes', event.target.value)} /></label>}
        </div>
        <label className='tasks-check'><input type='checkbox' checked={form.enabled} onChange={event => field('enabled', event.target.checked)} />Enabled</label>
        <p className='tasks-note'>{isExpiry ? 'Daily check every 1440 minutes. Preview and send a Telegram test before enabling. No message is sent when nothing matches.'
          : 'Each run starts a fresh prompt. Intervals use elapsed minutes; manual runs do not change the schedule.'}</p>
        <button type='submit' disabled={busy || task?.running || (isExpiry ? !form.model : !connections.length)}>Save task</button>
      </form> : <div className='tasks-results'>
        <div className='tasks-history'>
          <h3>Run history</h3>
          {!history.length && <p>No runs yet.</p>}
          {history.map(row => <button key={row.id} className={run?.id === row.id ? 'selected' : ''} onClick={() => {
            runId.current = row.id; void refresh().catch(err => setError(err.message));
          }}>{display(row.started_at)} · {row.trigger} · {row.status}</button>)}
        </div>
        {run && <article className='tasks-output'>
          <p>{run.status} · Started {display(run.started_at)} · Finished {display(run.finished_at)}</p>
          {snapshot.provider === 'odoo_expiry' ? <p>Odoo expiry check → Telegram</p>
            : <details><summary>{snapshot.provider} · {snapshot.model} · Prompt used</summary><pre>{snapshot.prompt}</pre></details>}
          {run.error && <p className='tasks-error'>{run.error}</p>}
          <pre>{run.output || (run.status === 'running' ? 'Waiting for provider…' : 'No output.')}</pre>
        </article>}
      </div>}
    </div>
  </section>;
}
