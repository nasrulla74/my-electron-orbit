const { createHash } = require('node:crypto');

const { MIRA_SOURCES } = require('./mira-sources.cjs');

const MAX_DOWNLOAD_SIZE = 20 * 1024 * 1024;

function getMiraSource(sourceId) {
  const source = MIRA_SOURCES.find((item) => item.id === sourceId);

  if (!source) {
    throw new Error('Unknown MIRA knowledge source.');
  }

  return source;
}

function validateMiraUrl(value) {
  const url = new URL(value);

  const allowedHosts = ['www.mira.gov.mv', 'mira.gov.mv'];

  if (
    url.protocol !== 'https:' ||
    !allowedHosts.includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error('Invalid official MIRA address.');
  }

  return url;
}

async function downloadMiraSource(sourceId, fetcher = fetch) {
  const source = getMiraSource(sourceId);

  const url = validateMiraUrl(source.url);

  const response = await fetcher(url.href, {
    method: 'GET',

    headers: {
      Accept: 'text/html, application/pdf',
    },

    redirect: 'error',
    credentials: 'omit',

    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    throw new Error(`MIRA returned HTTP ${response.status}.`);
  }

  const contentType = (response.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!['text/html', 'application/pdf', 'application/xhtml+xml'].includes(contentType)) {
    throw new Error('Unsupported MIRA document type.');
  }

  const contentLength = Number(response.headers.get('content-length') || 0);

  if (contentLength > MAX_DOWNLOAD_SIZE) {
    throw new Error('MIRA document exceeds the size limit.');
  }

  if (!response.body) {
    throw new Error('MIRA returned an empty response.');
  }

  const reader = response.body.getReader();
  const chunks = [];

  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > MAX_DOWNLOAD_SIZE) {
        throw new Error('MIRA document exceeds the size limit.');
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (size === 0) {
    throw new Error('Downloaded document is empty.');
  }

  const content = Buffer.concat(chunks);

  const contentHash = createHash('sha256').update(content).digest('hex');

  return {
    source_id: source.id,
    source_name: source.name,
    source_url: url.href,
    source_type: source.type,

    content_type: contentType,
    content_hash: contentHash,

    content,
    size_bytes: size,

    retrieved_at: new Date().toISOString(),
  };
}

module.exports = {
  getMiraSource,
  downloadMiraSource,
};
