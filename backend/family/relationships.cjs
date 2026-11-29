const { randomUUID } = require('node:crypto');
const kinds = ['biological_parent','adoptive_parent','step_parent','guardian','spouse','former_spouse','sibling','grandparent','aunt_uncle','cousin'];
const lineage = new Set(['biological_parent','adoptive_parent','step_parent']);
const symmetric = new Set(['spouse','former_spouse','sibling','cousin']);

function kinships(focus, members, links) {
  const labels = Object.fromEntries(members.map(row => [row.id, []]));
  const add = (id, label) => { if (id !== focus && labels[id] && !labels[id].includes(label)) labels[id].push(label); };
  const parents = id => links.filter(row => lineage.has(row.kind) && row.to_id === id);
  const children = id => links.filter(row => lineage.has(row.kind) && row.from_id === id);
  const spouses = id => links.filter(row => row.kind === 'spouse' && [row.from_id,row.to_id].includes(id)).map(row => row.from_id === id ? row.to_id : row.from_id);
  const siblings = id => new Set([
    ...parents(id).flatMap(parent => children(parent.from_id).map(child => child.to_id)),
    ...links.filter(row => row.kind === 'sibling' && [row.from_id,row.to_id].includes(id)).map(row => row.from_id === id ? row.to_id : row.from_id),
  ].filter(other => other !== id));
  for (const row of links) {
    if (![row.from_id,row.to_id].includes(focus)) continue;
    const forward = row.from_id === focus; const other = forward ? row.to_id : row.from_id;
    if (lineage.has(row.kind)) add(other, forward ? 'Child (' + row.kind.replace('_parent','') + ')' : (row.parent_title || 'Parent') + ' (' + row.kind.replace('_parent','') + ')');
    else add(other, { guardian:forward?'Ward':'Guardian',spouse:'Spouse',former_spouse:'Former spouse',sibling:'Sibling',grandparent:forward?'Grandchild':'Grandparent',aunt_uncle:forward?'Niece / nephew':'Aunt / uncle',cousin:'Cousin' }[row.kind]);
  }
  for (const direction of ['up','down']) {
    const queue = [{ id:focus, depth:0, qualifier:'' }]; const seen = new Set([focus + ':0:']);
    for (let index=0;index<queue.length;index++) {
      const item = queue[index]; if (item.depth >= 4) continue;
      for (const edge of direction === 'up' ? parents(item.id) : children(item.id)) {
        const id = direction === 'up' ? edge.from_id : edge.to_id;
        const depth = item.depth + 1;
        const qualifier = item.qualifier === 'step-family' || edge.kind === 'step_parent' ? 'step-family' : item.qualifier === 'adoptive' || edge.kind === 'adoptive_parent' ? 'adoptive' : '';
        const key = id + ':' + depth + ':' + qualifier; if (seen.has(key)) continue;seen.add(key);queue.push({id,depth,qualifier});
        if (depth >= 2) add(id, (depth === 2 ? '' : 'Great-'.repeat(depth-2)) + (direction === 'up' ? 'Grandparent' : 'Grandchild') + (qualifier ? ' (' + qualifier + ')' : ''));
      }
    }
  }
  for (const sibling of siblings(focus)) { add(sibling,'Sibling');for (const child of children(sibling)) add(child.to_id,'Niece / nephew'); }
  for (const parent of parents(focus)) {
    for (const relative of siblings(parent.from_id)) { add(relative,'Aunt / uncle');for (const child of children(relative)) add(child.to_id,'Cousin'); }
    for (const partner of spouses(parent.from_id)) {
      if (!parents(focus).some(row => row.from_id === partner)) {
        add(partner,'Stepparent');for(const child of children(partner))if(!siblings(focus).has(child.to_id))add(child.to_id,'Stepsibling');
      }
    }
  }
  for (const partner of spouses(focus)) for (const child of children(partner)) if (!children(focus).some(row => row.to_id === child.to_id)) add(child.to_id,'Stepchild');
  if (labels[focus]) labels[focus] = ['Self'];
  return labels;
}

function createRelationships({ db, access, member, audit, transaction, date, listMembers }) {
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS family_member_tree_identity ON family_members(tree_id,id);
    CREATE TABLE IF NOT EXISTS family_relationships(
      id TEXT PRIMARY KEY,tree_id TEXT NOT NULL REFERENCES family_trees(id),from_id TEXT NOT NULL,to_id TEXT NOT NULL,
      kind TEXT NOT NULL,parent_title TEXT NOT NULL DEFAULT 'Parent',start_date TEXT NOT NULL DEFAULT '',end_date TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY(tree_id,from_id) REFERENCES family_members(tree_id,id),FOREIGN KEY(tree_id,to_id) REFERENCES family_members(tree_id,id),CHECK(from_id!=to_id));
    CREATE INDEX IF NOT EXISTS family_relationships_tree ON family_relationships(tree_id);`);
  const read = tree => db.prepare('SELECT * FROM family_relationships WHERE tree_id=? ORDER BY rowid').all(tree);
  function endpoints(user, tree, row) { member(user,tree,row.from_id);member(user,tree,row.to_id); }
  return {
    graph(user,input) {
      access(user,input.tree);
      const members = listMembers(user,{tree:input.tree,archived:input.archived === true}).members.map(row => ({ id:row.id,archived:row.archived,profile:Object.fromEntries(['first_name','middle_name','last_name','birth_date','gender','photo'].map(key=>[key,row.profile[key]])) }));
      const ids = new Set(members.map(row=>row.id));
      const relationships = read(input.tree).filter(row=>ids.has(row.from_id)&&ids.has(row.to_id));
      const focus = ids.has(input.focus) ? input.focus : members[0]?.id || '';
      return { members,relationships,focus,kinships:kinships(focus,members,relationships) };
    },
    recordTreeExport(user,input) {
      access(user,input.tree);
      const visible = new Set(listMembers(user,{tree:input.tree,archived:true}).members.map(row=>row.id));
      if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 250 || input.ids.some(id=>typeof id !== 'string' || !visible.has(id))) throw new Error('Tree access changed. Reload before exporting.');
      audit(user,input.tree,'tree.export_requested',String(new Set(input.ids).size) + ' members');
      return { allowed:true };
    },
    saveRelationship(user,input) {
      access(user,input.tree,true);
      const old = input.id ? db.prepare('SELECT * FROM family_relationships WHERE tree_id=? AND id=?').get(input.tree,input.id) : null;
      if (input.id && (!old || old.revision !== input.revision)) throw new Error('This relationship changed. Reload before saving.');
      if (old) endpoints(user,input.tree,old);
      if (!kinds.includes(input.kind) || input.from_id === input.to_id) throw new Error('Choose two different members and a valid relationship.');
      const a = member(user,input.tree,input.from_id); const b = member(user,input.tree,input.to_id);
      if (a.archived || b.archived) throw new Error('Restore archived members before adding or editing relationships.');
      if ((input.start_date != null && typeof input.start_date !== 'string') || (input.end_date != null && typeof input.end_date !== 'string')) throw new Error('Enter valid relationship dates.');
      const start = date(input.start_date || '');
      const end = date(input.end_date || '');
      if (start && end && end < start) throw new Error('End date cannot be before start date.');
      if (input.kind === 'spouse' && end) throw new Error('Use Former spouse for a partnership with an end date.');
      const title = ['Parent','Father','Mother'].includes(input.parent_title) ? input.parent_title : 'Parent';
      if (typeof (input.notes ?? '') !== 'string' || (input.notes || '').length > 2000) throw new Error('Relationship notes must be under 2,000 characters.');
      const rows = read(input.tree).filter(row=>row.id !== input.id);
      if (rows.some(row=>row.kind === input.kind && ((row.from_id === input.from_id && row.to_id === input.to_id) || (symmetric.has(input.kind) && row.from_id === input.to_id && row.to_id === input.from_id)) && (input.kind !== 'former_spouse' || (row.start_date === start && row.end_date === end)))) throw new Error('This relationship is already recorded. Edit the existing link.');
      if (lineage.has(input.kind) || input.kind === 'grandparent') {
        const seen = new Set([input.to_id]); const queue = [input.to_id];
        for (let index=0;index<queue.length;index++) for(const row of rows) {
          if (!(lineage.has(row.kind) || row.kind === 'grandparent') || row.from_id !== queue[index]) continue;
          if (row.to_id === input.from_id) throw new Error('This relationship would create an ancestry cycle.');
          if (!seen.has(row.to_id)) { seen.add(row.to_id);queue.push(row.to_id); }
        }
      }
      return transaction(()=>{
        const id = old?.id || randomUUID();
        if (old) db.prepare('UPDATE family_relationships SET from_id=?,to_id=?,kind=?,parent_title=?,start_date=?,end_date=?,notes=?,revision=revision+1 WHERE id=?').run(input.from_id,input.to_id,input.kind,title,start,end,input.notes || '',id);
        else db.prepare('INSERT INTO family_relationships(id,tree_id,from_id,to_id,kind,parent_title,start_date,end_date,notes) VALUES(?,?,?,?,?,?,?,?,?)').run(id,input.tree,input.from_id,input.to_id,input.kind,title,start,end,input.notes || '');
        audit(user,input.tree,old ? 'relationship.updated' : 'relationship.created',id);return {id};
      });
    },
    removeRelationship(user,input) {
      access(user,input.tree,true);
      const row = db.prepare('SELECT * FROM family_relationships WHERE tree_id=? AND id=?').get(input.tree,input.id);
      if (!row || row.revision !== input.revision) throw new Error('This relationship changed. Reload before removing.');
      endpoints(user,input.tree,row);
      if (input.confirmed !== true) throw new Error('Confirm removing this relationship link.');
      return transaction(()=>{db.prepare('DELETE FROM family_relationships WHERE id=?').run(row.id);audit(user,input.tree,'relationship.removed',row.id);return {id:row.id};});
    },
  };
}

module.exports = { createRelationships, kinships };
