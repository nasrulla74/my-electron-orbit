export const relationshipKinds = {
  biological_parent:'Biological parent',adoptive_parent:'Adoptive parent',step_parent:'Step-parent',guardian:'Legal guardian',spouse:'Spouse',former_spouse:'Former spouse',sibling:'Sibling',grandparent:'Grandparent',aunt_uncle:'Aunt / uncle',cousin:'Cousin',
};
export const memberName = member => [member.profile.first_name,member.profile.middle_name,member.profile.last_name].filter(Boolean).join(' ');
const ancestors = new Set(['biological_parent','adoptive_parent','step_parent','grandparent']);
const partnership = new Set(['spouse','former_spouse']);
export function layoutFamily(members, relationships, focus, { depth=2, branch='all', category='all', collapsed=[] }={}) {
  const byId = new Map(members.map(row=>[row.id,row]));
  if (!byId.has(focus)) return {nodes:[],edges:[],width:600,height:400,truncated:false};
  const edges = relationships.filter(row=>byId.has(row.from_id)&&byId.has(row.to_id)&&(category==='all'||(category==='ancestry'?ancestors.has(row.kind):partnership.has(row.kind))));
  const adjacent = new Map(members.map(row=>[row.id,[]]));
  for (const edge of edges) { adjacent.get(edge.from_id).push(edge);adjacent.get(edge.to_id).push(edge); }
  const visited = new Map([[focus,{generation:0,hops:0}]]); const queue = [focus]; let truncated=false;
  for (let i=0;i<queue.length;i++) {
    const id=queue[i], current=visited.get(id);
    if (collapsed.includes(id)||current.hops>=depth*2+1) continue;
    for (const edge of adjacent.get(id)) {
      const forward=edge.from_id===id;const other=forward?edge.to_id:edge.from_id;
      if (branch!=='all' && (!ancestors.has(edge.kind)||(branch==='ancestors'?forward:!forward)))continue;
      const span=edge.kind==='grandparent'?2:ancestors.has(edge.kind)||edge.kind==='aunt_uncle'?1:0;
      const generation=current.generation+(forward?span:-span);
      if(Math.abs(generation)>depth||visited.has(other))continue;
      if(visited.size>=250){truncated=true;continue;}
      visited.set(other,{generation,hops:current.hops+1});queue.push(other);
    }
  }
  const layers = new Map();
  for (const [id,value]of visited) {if(!layers.has(value.generation))layers.set(value.generation,[]);layers.get(value.generation).push(byId.get(id));}
  const levels=[...layers.keys()].sort((a,b)=>a-b);const columns=Math.max(...[...layers.values()].map(rows=>rows.length));
  const nodes=levels.flatMap((level,index)=>layers.get(level).sort((a,b)=>memberName(a).localeCompare(memberName(b))).map((row,column)=>({...row,x:30+(columns-layers.get(level).length)*120+column*240,y:30+index*160,generation:level})));
  const ids=new Set(nodes.map(row=>row.id));
  return {nodes,edges:edges.filter(row=>ids.has(row.from_id)&&ids.has(row.to_id)),width:columns*240+40,height:levels.length*160+40,truncated};
}
