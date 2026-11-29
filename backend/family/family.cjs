const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { tagFields, memberTags } = require('./member-values.cjs');
const { createRelationships } = require('./relationships.cjs');
const { createDocuments } = require('./documents.cjs');
const { createOrganization } = require('./organization.cjs');

function registerFamily({ app, ipcMain, auth, safeStorage, isTrustedRequest, dialog, Notification }, dependencies = {}) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS family_trees(id TEXT PRIMARY KEY,name TEXT NOT NULL,owner_id INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS family_access(tree_id TEXT NOT NULL REFERENCES family_trees(id),user_id INTEGER NOT NULL REFERENCES users(id),role TEXT NOT NULL CHECK(role IN ('Administrator','Editor','Viewer')),sensitive INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(tree_id,user_id));
    CREATE TABLE IF NOT EXISTS family_members(id TEXT PRIMARY KEY,tree_id TEXT NOT NULL REFERENCES family_trees(id),creator_id INTEGER NOT NULL REFERENCES users(id),profile TEXT NOT NULL,custom_values TEXT NOT NULL DEFAULT '{}',archived INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS family_members_tree ON family_members(tree_id,archived);
    CREATE TABLE IF NOT EXISTS family_fields(id TEXT PRIMARY KEY,tree_id TEXT NOT NULL REFERENCES family_trees(id),definition TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS family_audit(id INTEGER PRIMARY KEY,tree_id TEXT NOT NULL REFERENCES family_trees(id),actor_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL,target TEXT NOT NULL,created_at TEXT NOT NULL);`);
  let closed = false;
  const types = ['text','longtext','number','date','boolean','select','multiselect','email','phone','url','member'];
  const profileKeys = ['first_name','middle_name','last_name','maiden_name','alternative_names','gender','birth_date','birth_place','nationality','marital_status','living_status','death_date','death_place','occupation','education','languages','phones','emails','interests','biography','notes','photo','visibility'];
  const timestamp = () => new Date().toISOString();
  const text = (value, max = 200) => {
    if (typeof value !== 'string' || value.length > max) throw new Error('Invalid text or text is too long.');
    return value.trim();
  };
  function date(value) {
    if (!value) return '';
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const parsed = new Date(value + 'T00:00:00Z');
    if (!match || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value) throw new Error('Use a valid date including the year.');
    return value;
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function access(user, tree, edit = false, admin = false) {
    const row = db.prepare('SELECT a.*,t.owner_id FROM family_access a JOIN family_trees t ON t.id=a.tree_id WHERE a.tree_id=? AND a.user_id=?').get(tree, user);
    if (!row || (edit && row.role === 'Viewer') || (admin && row.role !== 'Administrator')) throw new Error('You do not have access to this operation.');
    return { ...row, can_sensitive: row.role === 'Administrator' || Boolean(row.sensitive) };
  }
  function audit(user, tree, action, target) {
    db.prepare('INSERT INTO family_audit(tree_id,actor_id,action,target,created_at) VALUES(?,?,?,?,?)').run(tree, user, action, target, timestamp());
  }
  function fields(tree) {
    return db.prepare('SELECT * FROM family_fields WHERE tree_id=? ORDER BY rowid').all(tree).map(row => ({ ...JSON.parse(row.definition), id: row.id, archived: Boolean(row.archived), revision: row.revision }));
  }
  function member(user, tree, id, edit = false) {
    const rights = access(user, tree, edit);
    const row = db.prepare('SELECT * FROM family_members WHERE tree_id=? AND id=?').get(tree, id);
    if (!row) throw new Error('Family member not found.');
    const profile = JSON.parse(row.profile);
    if (profile.visibility === 'private' && row.creator_id !== user && rights.role !== 'Administrator') throw new Error('Family member not found.');
    return { ...row, profile, rights };
  }
  function encrypted(value) {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('Secure operating-system storage is required for sensitive fields.');
    return { encrypted: safeStorage.encryptString(JSON.stringify(value)).toString('base64') };
  }
  function decrypted(value) {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('Sensitive fields cannot be unlocked on this computer.');
    try { return JSON.parse(safeStorage.decryptString(Buffer.from(value.encrypted, 'base64'))); }
    catch { throw new Error('Sensitive field cannot be unlocked.'); }
  }
  function validateValue(field, value, tree) {
    if (value === '' || value === null || value === undefined || (Array.isArray(value) && !value.length)) {
      if (field.required) throw new Error('Enter ' + field.label + '.');
      return null;
    }
    if (field.type === 'boolean') { if (typeof value !== 'boolean') throw new Error('Choose Yes or No for ' + field.label + '.'); return value; }
    if (field.type === 'number') { if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Enter a number for ' + field.label + '.'); return value; }
    if (field.type === 'multiselect') {
      if (!Array.isArray(value) || value.length > 100 || value.some(item => !field.options.includes(item))) throw new Error('Choose valid options for ' + field.label + '.');
      return [...new Set(value)];
    }
    const result = text(value, field.type === 'longtext' ? 10000 : 500);
    if (field.type === 'date') date(result);
    if (field.type === 'select' && !field.options.includes(result)) throw new Error('Choose a valid option for ' + field.label + '.');
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new Error('Enter a valid email for ' + field.label + '.');
    if (field.type === 'url') { let url; try { url = new URL(result); } catch {} if (!url || !['https:','http:'].includes(url.protocol)) throw new Error('Enter an HTTP or HTTPS URL.'); }
    if (field.type === 'member' && !db.prepare('SELECT id FROM family_members WHERE id=? AND tree_id=?').get(result, tree)) throw new Error('Choose a member from this family.');
    return result;
  }
  function profile(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Enter member details.');
    const output = {};
    for (const key of profileKeys) output[key] = tagFields.has(key) ? memberTags(input[key] ?? '') : text(input[key] ?? '', ['biography','notes'].includes(key) ? 20000 : key === 'photo' ? 400000 : 1000);
    if (!output.first_name) throw new Error('Enter a first name.');
    if (!['shared','private'].includes(output.visibility)) throw new Error('Choose profile visibility.');
    if (!['Living','Deceased','Unknown'].includes(output.living_status)) throw new Error('Choose living status.');
    date(output.birth_date); date(output.death_date);
    if (output.death_date && output.birth_date && output.death_date < output.birth_date) throw new Error('Death date cannot be before birth date.');
    if (output.living_status === 'Living' && output.death_date) throw new Error('Remove the death date or change living status.');
    if (output.photo) {
      const found = output.photo.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
      if (!found) throw new Error('Choose a PNG or JPEG profile photograph.');
      const bytes = Buffer.from(found[2], 'base64');
      if (bytes.length > 280000 || (found[1] === 'png' ? bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' : bytes[0] !== 255 || bytes[1] !== 216)) throw new Error('Invalid profile photograph.');
    }
    return output;
  }
  const actions = {
    trees(user) { return db.prepare('SELECT t.*,a.role,a.sensitive FROM family_trees t JOIN family_access a ON a.tree_id=t.id WHERE a.user_id=? ORDER BY t.name').all(user); },
    createTree(user, input) {
      const name = text(input.name, 100); if (!name) throw new Error('Enter a family name.');
      return transaction(() => { const id = randomUUID(); db.prepare('INSERT INTO family_trees VALUES(?,?,?,?)').run(id,name,user,timestamp()); db.prepare('INSERT INTO family_access(tree_id,user_id,role,sensitive) VALUES(?,?,?,1)').run(id,user,'Administrator'); audit(user,id,'tree.created',id); return { id }; });
    },
    list(user, input) {
      const rights = access(user, input.tree); const query = text(input.query ?? '', 200).toLowerCase();
      const rows = db.prepare('SELECT id,creator_id,profile,archived,revision,updated_at FROM family_members WHERE tree_id=? ORDER BY updated_at DESC,id').all(input.tree);
      const members = rows.flatMap(row => {
        const p = JSON.parse(row.profile);
        if ((p.visibility === 'private' && row.creator_id !== user && rights.role !== 'Administrator') || (!input.archived && row.archived)) return [];
        if (query && !profileKeys.filter(key => key !== 'photo').some(key => String(p[key] || '').toLowerCase().includes(query))) return [];
        return [{ id: row.id, creator_id: row.creator_id, profile: p, archived: Boolean(row.archived), revision: row.revision, updated_at: row.updated_at }];
      });
      return { members, fields: fields(input.tree), role: rights.role, can_sensitive: rights.can_sensitive, can_documents: rights.role === 'Administrator' || Boolean(rights.documents) };
    },
    get(user, input) {
      const row = member(user,input.tree,input.id); const stored = JSON.parse(row.custom_values); const values = {}; const hidden = [];
      for (const field of fields(input.tree)) {
        if (!Object.hasOwn(stored, field.id)) continue;
        if (field.sensitive && (!input.reveal || !row.rights.can_sensitive)) { hidden.push(field.id); continue; }
        values[field.id] = field.sensitive ? decrypted(stored[field.id]) : stored[field.id];
      }
      if (input.reveal && row.rights.can_sensitive) audit(user,input.tree,'member.sensitive_revealed',row.id);
      return { id: row.id, profile: row.profile, archived: Boolean(row.archived), revision: row.revision, custom: values, hidden };
    },
    save(user, input) {
      const rights = access(user,input.tree,true); const old = input.id ? member(user,input.tree,input.id,true) : null;
      if (old && old.revision !== input.revision) throw new Error('This profile changed. Reopen it before saving.');
      if (old?.archived) throw new Error('Restore this profile before editing.');
      const p = profile(input.profile); const custom = input.custom || {};
      if (typeof custom !== 'object' || Array.isArray(custom)) throw new Error('Invalid custom fields.');
      const definitions = fields(input.tree); const stored = old ? JSON.parse(old.custom_values) : {};
      if (Object.keys(custom).some(id => !definitions.some(field => field.id === id && !field.archived))) throw new Error('A custom field changed. Reload the family.');
      for (const field of definitions.filter(field => !field.archived)) {
        if (!Object.hasOwn(custom, field.id) && Object.hasOwn(stored, field.id)) continue;
        const value = Object.hasOwn(custom, field.id) ? custom[field.id] : field.default_value;
        if (field.sensitive && !rights.can_sensitive && value !== null && value !== undefined && value !== '') throw new Error('You do not have permission to change sensitive fields.');
        const validated = validateValue(field,value,input.tree);
        if (validated === null) delete stored[field.id];
        else stored[field.id] = field.sensitive ? encrypted(validated) : validated;
      }
      if (!old && input.allow_duplicate !== true) {
        const duplicates = actions.list(user,{tree:input.tree,archived:true}).members.filter(row => [row.profile.first_name,row.profile.middle_name,row.profile.last_name].join(' ').toLowerCase() === [p.first_name,p.middle_name,p.last_name].join(' ').toLowerCase() && (!p.birth_date || !row.profile.birth_date || p.birth_date === row.profile.birth_date));
        if (duplicates.length) { const error = new Error('A member with this name already exists. Review the existing profile or confirm this is a separate person.'); error.code = 'DUPLICATE'; throw error; }
      }
      return transaction(() => {
        const id = old?.id || randomUUID(); const now = timestamp();
        if (old) db.prepare('UPDATE family_members SET profile=?,custom_values=?,revision=revision+1,updated_at=? WHERE id=?').run(JSON.stringify(p),JSON.stringify(stored),now,id);
        else db.prepare('INSERT INTO family_members VALUES(?,?,?,?,?,0,1,?,?)').run(id,input.tree,user,JSON.stringify(p),JSON.stringify(stored),now,now);
        audit(user,input.tree,old ? 'member.updated' : 'member.created',id); return actions.get(user,{tree:input.tree,id});
      });
    },
    archive(user,input) {
      const row = member(user,input.tree,input.id,true);
      if (row.revision !== input.revision) throw new Error('This profile changed. Reopen it first.');
      return transaction(() => { db.prepare('UPDATE family_members SET archived=?,revision=revision+1,updated_at=? WHERE id=?').run(input.archived === true ? 1 : 0,timestamp(),row.id); audit(user,input.tree,input.archived ? 'member.archived' : 'member.restored',row.id); return { id:row.id }; });
    },
    saveField(user,input) {
      access(user,input.tree,false,true); const previous = input.id ? fields(input.tree).find(field => field.id === input.id) : null;
      if (input.id && (!previous || previous.revision !== input.revision)) throw new Error('This field changed. Reload before saving.');
      const d = input.definition || {}; const label = text(d.label,80); if (!label || !types.includes(d.type)) throw new Error('Enter a field name and choose a valid type.');
      const options = [...new Set(text(d.options || '',5000).split('\n').map(value => value.trim()).filter(Boolean))];
      if (['select','multiselect'].includes(d.type) && !options.length) throw new Error('Enter one option per line.');
      const definition = { label,type:d.type,options,required:Boolean(d.required),sensitive:Boolean(d.sensitive),description:text(d.description || '',500),default_value:d.default_value ?? null };
      if (definition.sensitive && definition.default_value !== null && definition.default_value !== '') throw new Error('Sensitive fields cannot have shared default values.');
      if (definition.default_value !== null && definition.default_value !== '') validateValue(definition,definition.default_value,input.tree);
      if (fields(input.tree).some(field => field.id !== input.id && !field.archived && field.label.toLowerCase() === label.toLowerCase())) throw new Error('A field with this name already exists.');
      if (previous) {
        const used = db.prepare('SELECT custom_values FROM family_members WHERE tree_id=?').all(input.tree).some(row => Object.hasOwn(JSON.parse(row.custom_values),previous.id));
        if (used && (previous.type !== definition.type || previous.sensitive !== definition.sensitive || previous.options.some(option => !options.includes(option)))) throw new Error('This field contains data. Keep its type, sensitivity and existing options; create a new field for a conversion.');
      }
      return transaction(() => { const id = previous?.id || randomUUID(); if (previous) db.prepare('UPDATE family_fields SET definition=?,archived=?,revision=revision+1 WHERE id=?').run(JSON.stringify(definition),input.archived === true ? 1 : 0,id); else db.prepare('INSERT INTO family_fields VALUES(?,?,?,0,1)').run(id,input.tree,JSON.stringify(definition)); audit(user,input.tree,previous ? 'field.updated' : 'field.created',id); return {id}; });
    },
    access(user,input) { access(user,input.tree,false,true); return db.prepare('SELECT a.user_id,a.role,a.sensitive,a.documents,u.name,u.email,t.owner_id FROM family_access a JOIN users u ON u.id=a.user_id JOIN family_trees t ON t.id=a.tree_id WHERE a.tree_id=? ORDER BY u.name').all(input.tree); },
    setAccess(user,input) {
      const rights = access(user,input.tree,false,true); const account = db.prepare('SELECT id FROM users WHERE email=?').get(text(input.email,254).toLowerCase());
      if (!account) throw new Error('This email must have an existing Orbit account on this computer.');
      if (account.id === rights.owner_id) throw new Error('The family owner must remain an Administrator.');
      if (!['Administrator','Editor','Viewer','Remove'].includes(input.role)) throw new Error('Choose a valid role.');
      return transaction(() => { if (input.role === 'Remove') db.prepare('DELETE FROM family_access WHERE tree_id=? AND user_id=?').run(input.tree,account.id); else db.prepare('INSERT INTO family_access(tree_id,user_id,role,sensitive,documents) VALUES(?,?,?,?,?) ON CONFLICT(tree_id,user_id) DO UPDATE SET role=excluded.role,sensitive=excluded.sensitive,documents=excluded.documents').run(input.tree,account.id,input.role,input.sensitive ? 1 : 0,input.documents === true ? 1 : 0); audit(user,input.tree,'access.'+input.role.toLowerCase(),String(account.id)); return {saved:true}; });
    },
    audit(user,input) { access(user,input.tree,false,true); return db.prepare('SELECT a.action,a.target,a.created_at,u.name FROM family_audit a JOIN users u ON u.id=a.actor_id WHERE tree_id=? ORDER BY a.id DESC LIMIT 200').all(input.tree); },
  };
  Object.assign(actions, createRelationships({ db, access, member, audit, transaction, date, listMembers:actions.list }));
  const documents = createDocuments({ app, db, auth, safeStorage, dialog, access, member, audit, transaction, date, listMembers:actions.list, ...dependencies,
    notify:dependencies.notify || (info => { if (!Notification?.isSupported()) return false; new Notification(info).show(); return true; }) });
  Object.assign(actions, documents.actions);
  Object.assign(actions, createOrganization({ db, access, member, transaction, audit, date, listMembers:actions.list, now:dependencies.now }));
  for (const [name, action] of Object.entries(actions)) ipcMain.handle('family:' + name, (event,input={}) => {
    try {
      if (closed || !isTrustedRequest(event)) throw new Error('Untrusted request.');
      const user = auth.current()?.id; if (!user) throw new Error('Sign in to continue.');
      if (!input || typeof input !== 'object' || Array.isArray(input) || JSON.stringify(input).length > (name === 'uploadDocumentFile' ? 12000000 : 1000000)) throw new Error('Invalid request.');
      const result = action(user,input);
      return result && typeof result.then === 'function' ? result.then(data => ({data}), error => ({error:error.message})) : {data:result};
    } catch (error) { return { error:error.message, code:error.code || '' }; }
  });
  return { checkDocumentReminders:documents.tick, close() { closed = true; documents.close(); db.close(); } };
}

module.exports = { registerFamily };
