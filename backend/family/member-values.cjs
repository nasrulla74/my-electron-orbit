const tagFields = new Set(['education','occupation','languages','interests']);
function memberTags(value) {
  // Preserve legacy text verbatim apart from the whitespace trimming used before.
  if (typeof value === 'string') {
    if (value.length > 1000) throw new Error('A legacy member field is too long.');
    return value.trim();
  }
  if (!Array.isArray(value) || value.length > 50) throw new Error('Use up to 50 tags per member field.');
  const result = [], seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || item.length > 1000) throw new Error('Each tag must be text of up to 1,000 characters.');
    const label = item.trim().normalize('NFC'); const key = label.toLowerCase();
    if (label && !seen.has(key)) { result.push(label); seen.add(key); }
  }
  if (result.join('').length > 10000) throw new Error('Member tags are too long.');
  return result;
}
module.exports = { tagFields, memberTags };
