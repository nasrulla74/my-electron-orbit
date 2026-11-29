function journalName(data) {
  const saved = data.invoice?.journal_id;
  const candidates = [Array.isArray(saved) ? saved[1] : '', data.simple_plan?.summary?.journal];
  for (const text of [data.review_text, data.raw]) {
    if (typeof text === 'string') candidates.push(text.match(/^[ \t]*Journal[ \t]*:[ \t]*([^\r\n]*)/im)?.[1]);
  }
  return candidates.find(value => typeof value === 'string' && value.trim() && !/^#\d+$/.test(value.trim()))?.trim() || 'Unassigned';
}

function listImportHistory(db, user) {
  return db.prepare('SELECT id,filename,state,step,error,created_at,data FROM invoice_imports WHERE user_id=? ORDER BY created_at DESC,id DESC').all(user).map(({ data, ...row }) => {
    let saved = {};
    try { saved = JSON.parse(data) || {}; } catch { /* Keep damaged entries visible for inspection. */ }
    return { ...row, journal_name: journalName(saved) };
  });
}

module.exports = { listImportHistory };
