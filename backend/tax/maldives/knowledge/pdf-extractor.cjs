const path = require('node:path');
const { Worker } = require('node:worker_threads');

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const EXTRACTION_TIMEOUT = 120000;

function extractPdfText(content) {
  if (
    !(content instanceof Uint8Array) ||
    content.byteLength === 0 ||
    content.byteLength > MAX_FILE_SIZE
  ) {
    throw new Error('Invalid PDF content.');
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'pdf-extraction-worker.cjs'), {
      workerData: {
        content,
      },

      resourceLimits: {
        maxOldGenerationSizeMb: 256,
      },
    });

    let finished = false;

    function finish(error, data) {
      if (finished) return;

      finished = true;

      clearTimeout(timer);

      void worker.terminate();

      if (error) {
        reject(error);
      } else {
        resolve(data);
      }
    }

    const timer = setTimeout(() => {
      finish(new Error('PDF extraction timed out.'));
    }, EXTRACTION_TIMEOUT);

    worker.once('message', (result) => {
      if (result.error) {
        finish(new Error(result.error));
        return;
      }

      finish(null, result.data);
    });

    worker.once('error', (error) => {
      finish(error);
    });

    worker.once('exit', () => {
      if (!finished) {
        finish(new Error('PDF extraction stopped unexpectedly.'));
      }
    });
  });
}

module.exports = {
  extractPdfText,
};
