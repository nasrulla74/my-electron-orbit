const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { imageInfo } = require('../invoices/ocr.cjs');
const documentTypes = ['National ID','Passport','Birth certificate','Marriage certificate','Driving licence','Residence permit','Other'];
function calendar(now, zone) { const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(item=>[item.type,item.value]));return {day:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute}; }
function expiryStatus(expiry,today,window=30) {if(!expiry)return {status:'No expiry',days:null};const days=Math.round((Date.parse(expiry+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);return {status:days<0?'Expired':days===0?'Expires today':days<=window?'Expiring':'Valid',days};}

function createDocuments({ app,db,auth,safeStorage,dialog,access,member,audit,transaction,date,listMembers,now=()=>new Date(),notify=()=>false }) {
  if(!db.prepare('PRAGMA table_info(family_access)').all().some(row=>row.name==='documents'))db.exec('ALTER TABLE family_access ADD COLUMN documents INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS family_documents(id TEXT PRIMARY KEY,tree_id TEXT NOT NULL,member_id TEXT NOT NULL,type TEXT NOT NULL,issue_date TEXT NOT NULL,expiry_date TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'Active',details TEXT NOT NULL,renewed_from TEXT UNIQUE REFERENCES family_documents(id),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,FOREIGN KEY(tree_id,member_id) REFERENCES family_members(tree_id,id));
    CREATE TABLE IF NOT EXISTS family_document_files(id TEXT PRIMARY KEY,tree_id TEXT NOT NULL,document_id TEXT NOT NULL REFERENCES family_documents(id),details TEXT NOT NULL,wrapped_key TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS family_document_reminders(tree_id TEXT NOT NULL REFERENCES family_trees(id),user_id INTEGER NOT NULL REFERENCES users(id),enabled INTEGER NOT NULL DEFAULT 0,days INTEGER NOT NULL DEFAULT 30,include_expired INTEGER NOT NULL DEFAULT 0,zone TEXT NOT NULL,time TEXT NOT NULL DEFAULT '09:00',last_day TEXT NOT NULL DEFAULT '',PRIMARY KEY(tree_id,user_id));
    CREATE INDEX IF NOT EXISTS family_documents_tree ON family_documents(tree_id,member_id);`);
  const folder=path.join(app.getPath('userData'),'family-documents');fs.mkdirSync(folder,{recursive:true,mode:0o700});
  let warning='';
  function secure() {if(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==='basic_text')throw new Error('Secure operating-system storage is required for family documents.');}
  function seal(value){secure();return safeStorage.encryptString(JSON.stringify(value)).toString('base64');}
  function unseal(value){secure();try{return JSON.parse(safeStorage.decryptString(Buffer.from(value,'base64')));}catch{throw new Error('Document encryption cannot be unlocked on this computer.');}}
  function rights(user,tree,edit=false){const r=access(user,tree,edit);if(r.role!=='Administrator'&&!r.documents)throw new Error('Ask an administrator to grant document access.');return r;}
  function get(user,input,edit=false){rights(user,input.tree,edit);const row=db.prepare('SELECT * FROM family_documents WHERE id=? AND tree_id=?').get(input.id,input.tree);if(!row)throw new Error('Document not found.');member(user,input.tree,row.member_id);return row;}
  function clean(value,max=500){if(typeof value!=='string'||value.length>max)throw new Error('Invalid document text.');return value.trim();}
  function settings(user,tree){rights(user,tree);return db.prepare('SELECT * FROM family_document_reminders WHERE tree_id=? AND user_id=?').get(tree,user)||{tree_id:tree,user_id:user,enabled:0,days:30,include_expired:0,zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',time:'09:00',last_day:''};}
  function visible(user,tree){rights(user,tree);const ids=new Set(listMembers(user,{tree,archived:false}).members.map(row=>row.id));return db.prepare('SELECT id,member_id,type,expiry_date,state FROM family_documents WHERE tree_id=?').all(tree).filter(row=>ids.has(row.member_id));}
  function summary(user,tree){const config=settings(user,tree),today=calendar(now(),config.zone).day;const docs=visible(user,tree).filter(row=>row.state==='Active').map(row=>({...row,...expiryStatus(row.expiry_date,today,config.days)}));return {today,config,documents:docs,expired:docs.filter(row=>row.status==='Expired').length,expiring:docs.filter(row=>['Expiring','Expires today'].includes(row.status)).length,warning};}
  function file(user,input,edit=false){const row=get(user,input,edit);const found=db.prepare('SELECT * FROM family_document_files WHERE id=? AND document_id=? AND tree_id=?').get(input.file_id,row.id,input.tree);if(!found)throw new Error('Document attachment not found.');return {row,found,details:unseal(found.details)};}
  function decryptFile(found){const content=fs.readFileSync(path.join(folder,found.id+'.bin'));let key;try{key=Buffer.from(unseal(found.wrapped_key),'base64');const decipher=createDecipheriv('aes-256-gcm',key,content.subarray(0,12));decipher.setAAD(Buffer.from(found.id));decipher.setAuthTag(content.subarray(12,28));return Buffer.concat([decipher.update(content.subarray(28)),decipher.final()]);}catch{throw new Error('Attachment integrity check failed or encryption is unavailable.');}finally{key?.fill(0);}}
  const actions={
    documentSummary(user,input){return summary(user,input.tree);},
    listDocuments(user,input){
      rights(user,input.tree);const config=settings(user,input.tree),today=calendar(now(),config.zone).day;const names=new Map(listMembers(user,{tree:input.tree,archived:true}).members.map(row=>[row.id,[row.profile.first_name,row.profile.middle_name,row.profile.last_name].filter(Boolean).join(' ')]));
      const query=clean(input.query||'',200).toLowerCase();
      return db.prepare('SELECT * FROM family_documents WHERE tree_id=? ORDER BY updated_at DESC,id').all(input.tree).flatMap(row=>{
        if(!names.has(row.member_id)||(!input.history&&row.state!=='Active')||(input.member_id&&input.member_id!==row.member_id))return [];
        const details=unseal(row.details);
        if(query&&![names.get(row.member_id),row.type,details.number,details.country,details.authority].some(value=>String(value||'').toLowerCase().includes(query)))return [];
        return [{id:row.id,member_id:row.member_id,member_name:names.get(row.member_id),type:row.type,state:row.state,expiry_date:row.expiry_date,issue_date:row.issue_date,revision:row.revision,renewed_from:row.renewed_from,...expiryStatus(row.expiry_date,today,config.days)}];
      });
    },
    getDocument(user,input){const row=get(user,input);const details=unseal(row.details);const files=db.prepare('SELECT id,details,created_at FROM family_document_files WHERE document_id=? ORDER BY created_at').all(row.id).map(f=>{const meta=unseal(f.details);return {...meta,filename:input.reveal?meta.filename:meta.side+(meta.mime==='application/pdf'?'.pdf':meta.mime==='image/png'?'.png':'.jpg'),id:f.id,created_at:f.created_at};});const successor=db.prepare('SELECT id FROM family_documents WHERE renewed_from=?').get(row.id);if(input.reveal)audit(user,input.tree,'document.number_revealed',row.id);return {...row,details:undefined,number:input.reveal?details.number:'',number_masked:details.number?'••••'+(details.number.length>4?details.number.slice(-4):''):'',has_number:Boolean(details.number),country:details.country,authority:details.authority,notes:details.notes,files,successor:successor?.id||''};},
    saveDocument(user,input){
      rights(user,input.tree,true);const old=input.id?get(user,input,true):null;
      if(old&&old.member_id!==input.member_id)throw new Error('Document holder cannot be changed. Create a separate document record.');
      if(old&&old.revision!==input.revision)throw new Error('This document changed. Reopen it before saving.');
      if(old?.state==='Superseded')throw new Error('Renewed document history is read-only. Open the newer document.');
      const person=member(user,input.tree,input.member_id);if(person.archived)throw new Error('Restore the member before changing documents.');
      if(!documentTypes.includes(input.type))throw new Error('Choose a document type.');
      const issue=date(clean(input.issue_date||'',10)),expiry=date(clean(input.expiry_date||'',10));if(issue&&expiry&&expiry<issue)throw new Error('Expiry date cannot be before issue date.');
      const previous=!old&&input.renewed_from?get(user,{tree:input.tree,id:input.renewed_from},true):null;
      if(previous&&(old||previous.state!=='Active'||previous.revision!==input.previous_revision||previous.member_id!==input.member_id||previous.type!==input.type))throw new Error('The previous document changed. Start renewal again.');
      if(previous&&db.prepare('SELECT id FROM family_documents WHERE renewed_from=?').get(previous.id))throw new Error('A renewed document is already recorded.');
      const saved=old?unseal(old.details):{};const number=input.number_action==='replace'?clean(input.number||'',200):input.number_action==='clear'?'':saved.number||'';
      const details=seal({number,country:clean(input.country||'',100),authority:clean(input.authority||'',200),notes:clean(input.notes||'',10000)});
      const state=old?input.state||old.state:'Active';if(!['Active','Archived','Lost','Revoked'].includes(state))throw new Error('Choose a valid document status.');
      return transaction(()=>{const id=old?.id||randomUUID();const time=now().toISOString();if(old)db.prepare('UPDATE family_documents SET type=?,issue_date=?,expiry_date=?,state=?,details=?,revision=revision+1,updated_at=? WHERE id=?').run(input.type,issue,expiry,state,details,time,id);else db.prepare('INSERT INTO family_documents(id,tree_id,member_id,type,issue_date,expiry_date,details,renewed_from,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,input.tree,input.member_id,input.type,issue,expiry,details,previous?.id||null,time);
        if(previous)db.prepare("UPDATE family_documents SET state='Superseded',revision=revision+1,updated_at=? WHERE id=?").run(time,previous.id);
        audit(user,input.tree,previous?'document.renewed':old?'document.updated':'document.created',id);return {id};});
    },
    uploadDocumentFile(user,input){
      const row=get(user,input,true);secure();if(row.revision!==input.revision)throw new Error('This document changed. Reopen it before uploading.');
      if(!['Front','Back','Scan'].includes(input.side))throw new Error('Choose Front, Back or Scan.');
      if(typeof input.content!=='string'||input.content.length>11200000||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.content))throw new Error('Choose a PDF, PNG or JPEG up to 8 MB.');
      const bytes=Buffer.from(input.content,'base64');if(!bytes.length||bytes.length>8*1024*1024||bytes.toString('base64')!==input.content)throw new Error('Choose a file up to 8 MB.');
      let mime;if(bytes.subarray(0,5).toString()==='%PDF-')mime='application/pdf';else{const image=imageInfo(bytes);mime=image.extension==='png'?'image/png':'image/jpeg';}
      const filename=clean(input.filename||'document',160).replace(/[\\/\x00-\x1f<>:"|?*]/g,'_').replace(/\.[^.]*$/,'')+(mime==='application/pdf'?'.pdf':mime==='image/png'?'.png':'.jpg');const id=randomUUID(),key=randomBytes(32),nonce=randomBytes(12);let location,written=false;
      try{const cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from(id));const data=Buffer.concat([cipher.update(bytes),cipher.final()]);const envelope=Buffer.concat([nonce,cipher.getAuthTag(),data]);const wrapped=seal(key.toString('base64')),details=seal({filename,mime,size:bytes.length,side:input.side});location=path.join(folder,id+'.bin');fs.writeFileSync(location,envelope,{flag:'wx',mode:0o600});written=true;
        transaction(()=>{db.prepare('INSERT INTO family_document_files VALUES(?,?,?,?,?,?)').run(id,input.tree,row.id,details,wrapped,now().toISOString());db.prepare('UPDATE family_documents SET revision=revision+1,updated_at=? WHERE id=?').run(now().toISOString(),row.id);audit(user,input.tree,'document.file_uploaded',row.id);});return {id};
      }catch(error){if(written)fs.rmSync(location,{force:true});throw error;}finally{bytes.fill(0);key.fill(0);}
    },
    documentImage(user,input){const {row,found,details}=file(user,input);if(!details.mime.startsWith('image/'))throw new Error('Save the PDF to view it with your PDF reader.');const bytes=decryptFile(found);try{audit(user,input.tree,'document.image_viewed',row.id);return {image:'data:'+details.mime+';base64,'+bytes.toString('base64')};}finally{bytes.fill(0);}},
    async saveDocumentFile(user,input){
      const initial=file(user,input);if(!dialog)throw new Error('Open Orbit desktop to save attachments.');
      const result=await dialog.showSaveDialog({title:'Save decrypted document copy',defaultPath:initial.details.filename,buttonLabel:'Save decrypted copy',properties:['showOverwriteConfirmation']});if(result.canceled||!result.filePath)return {canceled:true};
      if(auth.current()?.id!==user)throw new Error('Sign in again before saving this file.');
      const {row,found}=file(user,input);const bytes=decryptFile(found);const temporary=path.join(path.dirname(result.filePath),'.orbit-document-'+randomUUID());
      try{fs.writeFileSync(temporary,bytes,{flag:'wx',mode:0o600});fs.renameSync(temporary,result.filePath);audit(user,input.tree,'document.file_exported',row.id);return {saved:true};}finally{bytes.fill(0);fs.rmSync(temporary,{force:true});}
    },
    testDocumentReminder(user,input){rights(user,input.tree);const available=notify({title:'Family document reminder',body:'Document reminders are ready. Open Family Records → Documents to review expiry alerts.'})===true;audit(user,input.tree,'document.reminder_test',String(user));return {available};},
    reminderSettings(user,input){return {...settings(user,input.tree),warning};},
    saveReminderSettings(user,input){rights(user,input.tree);if(typeof input.enabled!=='boolean'||typeof input.include_expired!=='boolean'||!Number.isInteger(input.days)||input.days<1||input.days>3650||typeof input.zone!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time||''))throw new Error('Choose an alert window of 1–3650 days, timezone and daily time.');try{calendar(now(),input.zone);}catch{throw new Error('Choose a valid IANA timezone, such as Indian/Maldives.');}
      db.prepare('INSERT INTO family_document_reminders(tree_id,user_id,enabled,days,include_expired,zone,time) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tree_id,user_id) DO UPDATE SET enabled=excluded.enabled,days=excluded.days,include_expired=excluded.include_expired,zone=excluded.zone,time=excluded.time').run(input.tree,user,input.enabled?1:0,input.days,input.include_expired?1:0,input.zone,input.time);audit(user,input.tree,'document.reminders_updated',String(user));return settings(user,input.tree);
    },
  };
  function tick(){const user=auth.current()?.id;if(!user)return;const configs=db.prepare('SELECT * FROM family_document_reminders WHERE user_id=? AND enabled=1').all(user);for(const config of configs){const local=calendar(now(),config.zone);if(local.time<config.time||config.last_day===local.day)continue;
    try{const data=summary(user,config.tree_id);const count=data.expiring+(config.include_expired?data.expired:0);if(count&&notify({title:'Family document reminder',body:count+' document'+(count===1?' needs':'s need')+' renewal. Open Family Records → Documents to review.'})!==true){warning='Desktop notifications are unavailable. Expiry alerts remain visible in Documents.';continue;}db.prepare('UPDATE family_document_reminders SET last_day=? WHERE tree_id=? AND user_id=?').run(local.day,config.tree_id,user);warning='';}catch{warning='A reminder could not run. Check family document permissions and secure storage.';}
  }}
  const timer=setInterval(()=>{try{tick();}catch{warning='Reminder check failed. Review Documents.';}},60000);timer.unref?.();
  return {actions,tick,close(){clearInterval(timer);}};
}
module.exports={createDocuments,expiryStatus,calendar};
