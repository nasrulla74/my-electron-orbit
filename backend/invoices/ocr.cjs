const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function imageInfo(bytes) {
  const data = Buffer.from(bytes || []);
  if (data.length < 24 || data.length > 15 * 1024 * 1024) throw new Error('Choose a PNG or JPEG image under 15 MiB.');
  let width; let height; let extension;
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    width = data.readUInt32BE(16); height = data.readUInt32BE(20); extension = 'png';
  } else if (data[0] === 255 && data[1] === 216) {
    extension = 'jpg'; let offset = 2;
    while (offset + 8 < data.length) {
      if (data[offset++] !== 255) break;
      let marker = data[offset++];
      while (marker === 255 && offset < data.length) marker = data[offset++];
      if (marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      const length = data.readUInt16BE(offset);
      if (length < 2 || offset + length > data.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        height = data.readUInt16BE(offset + 3); width = data.readUInt16BE(offset + 5); break;
      }
      offset += length;
    }
  }
  if (!width || !height || width * height > 25000000 || width > 20000 || height > 20000) {
    throw new Error('Use a valid PNG/JPEG image up to 25 megapixels.');
  }
  return { data, extension };
}

function runOcr(filename, signal) {
  const windows = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tesseract-OCR', 'tesseract.exe');
  const executable = process.platform === 'win32' && fs.existsSync(windows) ? windows : 'tesseract';
  return new Promise((resolve, reject) => {
    execFile(executable, [filename, 'stdout', '-l', 'eng', '--psm', '3'],
      { timeout: 90000, maxBuffer: 512000, windowsHide: true, signal }, (error, stdout) => {
        if (error) return reject(new Error(error.code === 'ENOENT'
          ? 'Install Tesseract OCR with English language data, then fully restart Orbit.'
          : 'Local OCR failed or timed out. Try a clearer, smaller invoice image.'));
        if (!stdout.trim()) return reject(new Error('No text found. Try a clearer image.'));
        resolve(stdout.slice(0, 100000));
      });
  });
}

function suggest(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const find = pattern => lines.map(line => line.match(pattern)?.[1]?.trim()).find(Boolean) || '';
  const number = find(/^(?:tax invoice no\.?|invoice (?:no\.?|number)|reference)\s*[:#]?\s*(.+)$/i)
    || lines.find(line => /^[A-Z][A-Z0-9-]*\/\w+\/\d{4}\/\d+$/i.test(line)) || '';
  const total = find(/^(?:grand total|total)\s*:?\s*(?:[A-Z]{2,3}|Rf|MVR|USD|[$€£])?\s*([\d,]+\.\d{2})\s*$/i);
  const date = find(/^(?:invoice date|date)\s*:?\s*(\d{4}-\d{2}-\d{2})\s*$/i);
  const partner = find(/^(?:customer|supplier|vendor|bill to)(?:\s*:\s*|\s+)(?!invoice\b)(.+)$/i);
  const items = [];
  for (const line of lines) {
    const match = line.match(/^(.{3,100}?)\s+(\d+(?:\.\d+)?)\s+([\d,]+\.\d{2})(?:\s+([\d,]+\.\d{2}))?$/);
    if (match && !/total|tax|balance|paid|payment|amount due/i.test(match[1])) {
      items.push({ name: match[1], quantity: Number(match[2]), price: Number(match[3].replace(/,/g, '')) });
    }
  }
  return { reference: number, partner_name: partner, date, total: total.replace(/,/g, ''),
    lines: items.slice(0, 100), paid_hint: /\bpaid\b/i.test(text) };
}

module.exports = { imageInfo, runOcr, suggest };
