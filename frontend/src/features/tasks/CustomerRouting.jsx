import React, { useEffect, useRef, useState } from 'react';

export default function CustomerRouting({ profile, field, onChanged }) {
  const [routes, setRoutes] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [chats, setChats] = useState([]);
  const [query, setQuery] = useState('');
  const [customer, setCustomer] = useState('');
  const [chat, setChat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const live = useRef(false);
  const relational = profile.schema.fields[field]?.type === 'many2one';
  async function request(method, extra = {}) {
    const result = await window.orbit.expiry[method]({ id: profile.id, field, revision: profile.revision, ...extra });
    if (result.error) throw new Error(result.error);
    return result.data;
  }
  useEffect(() => {
    live.current = true;
    if (relational) void request('routes').then(value => { if (live.current) setRoutes(value); })
      .catch(err => { if (live.current) setError(err.message); });
    return () => { live.current = false; };
  }, []);
  async function act(method, extra) {
    setBusy(true); setError(''); setNotice('');
    try {
      const value = await request(method, extra);
      if (!live.current) return;
      if (method === 'customers') { setCustomers(value); setCustomer(''); }
      else if (method === 'chats') setChats(value);
      else {
        setRoutes(value); onChanged();
        setNotice(method === 'saveRoute' ? 'Customer chat verified and saved. No message sent.' : 'Mapping removed.');
      }
    } catch (err) { if (live.current) setError(err.message); }
    finally { if (live.current) setBusy(false); }
  }
  if (!relational) return <p className='tasks-error'>Choose a relational Client/Customer field to route by customer ID.</p>;
  return <div className='expiry-settings'>
    <strong>Customer Telegram destinations</strong>
    <p className='tasks-note'>Mappings are shared by tasks using this connection and customer field.
      Customers must start the bot or add it to their group. Unmapped customers are skipped; no fallback chat is used.</p>
    {error && <p className='tasks-error' role='alert'>{error}</p>}
    {notice && <p role='status'>{notice}</p>}
    <fieldset disabled={busy}>
      <div className='tasks-fields'>
        <label>Search Odoo customers<input aria-label='Search Odoo customers' value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type='button' onClick={() => act('customers', { query })}>Search customers</button>
        <label>Customer<select aria-label='Route customer' value={customer} onChange={event => setCustomer(event.target.value)}>
          <option value=''>Choose customer</option>
          {customers.map(row => <option key={row.id} value={row.id}>{row.name} · ID {row.id}</option>)}
        </select></label>
        <label>Customer chat ID<input aria-label='Customer chat ID' value={chat} onChange={event => setChat(event.target.value)} /></label>
      </div>
      <div className='tasks-toolbar'>
        <button type='button' onClick={() => act('chats')}>Find customer Telegram chats</button>
        <button type='button' disabled={!customer || !chat} onClick={() => act('saveRoute', { customer_id: customer, chat_id: chat })}>Verify and save customer chat</button>
      </div>
      {chats.length > 0 && <label>Telegram chats<select aria-label='Customer Telegram chats' value={chat} onChange={event => setChat(event.target.value)}>
        <option value=''>Choose chat</option>
        {chats.map(row => <option key={row.id} value={row.id}>{row.name} · {row.id}</option>)}
      </select></label>}
      {!routes.length && <p>No customer mappings saved yet.</p>}
      {routes.map(row => <div key={row.customer_id} className='tasks-toolbar'>
        <span>{row.customer_name} · ID {row.customer_id} → {row.chat_name} ({row.chat_id}){!row.active && ' · Needs verification'}</span>
        <button type='button' onClick={() => {
          setCustomers([{ id: row.customer_id, name: row.customer_name }]);
          setCustomer(String(row.customer_id)); setChat(row.chat_id);
        }}>Edit</button>
        <button type='button' onClick={() => {
          if (window.confirm('Remove the Telegram mapping for ' + row.customer_name + '?')) void act('removeRoute', { customer_id: row.customer_id });
        }}>Remove</button>
      </div>)}
    </fieldset>
  </div>;
}
