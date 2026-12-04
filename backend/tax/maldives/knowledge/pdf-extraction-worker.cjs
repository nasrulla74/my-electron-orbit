const { parentPort, workerData } = require('node:worker_threads');

const MAX_PAGES = 500;
const MAX_TEXT_LENGTH = 5_000_000;

async function extract() {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const loadingTask = getDocument({
    data: new Uint8Array(workerData.content),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
  });

  try {
    const document = await loadingTask.promise;

    if (document.numPages > MAX_PAGES) {
      throw new Error('PDF exceeds the maximum supported page count.');
    }

    const pages = [];
    const emptyPages = [];

    let totalLength = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);

      try {
        const content = await page.getTextContent();

        const text = content.items
          .filter((item) => typeof item.str === 'string')
          .map((item) => item.str + (item.hasEOL ? '\n' : ' '))
          .join('')
          .trim();

        totalLength += text.length;

        if (totalLength > MAX_TEXT_LENGTH) {
          throw new Error('Extracted text exceeds the supported limit.');
        }

        if (!text) {
          emptyPages.push(pageNumber);
        }

        pages.push({
          page_number: pageNumber,
          text,
        });
      } finally {
        page.cleanup();
      }
    }

    if (!pages.some((page) => page.text.length > 0)) {
      throw new Error('No searchable text found. This document may require OCR.');
    }

    return {
      page_count: document.numPages,
      pages,
      empty_pages: emptyPages,
      requires_ocr: emptyPages.length > 0,
    };
  } finally {
    await loadingTask.destroy();
  }
}

extract()
  .then((data) => {
    parentPort.postMessage({
      data,
    });
  })
  .catch((error) => {
    parentPort.postMessage({
      error: error.message || 'PDF extraction failed.',
    });
  });
