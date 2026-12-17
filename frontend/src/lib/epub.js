import { makeBook } from 'foliate-js/view.js';

// Opening an EPUB is foliate-js' job (zip reading, the package file, the contents, each chapter as a page of HTML, CFIs).
// What is here is what the library and the reader need around it: a File for it to read, the title and authors as plain text,
// a check that the book can really be read, and a small cover for the library.

// foliate-js wants something with a name (it looks at the extension); a blob read from the device has none.
export const asFile = (blob) => (blob instanceof File ? blob : new File([blob], 'book.epub', { type: 'application/epub+zip' }));

export const openBook = (blob) => makeBook(asFile(blob));

// Titles and names come as text or as { language: text }; authors as one or several, text or { name }.
const langText = (x) => {
  if (!x) return '';
  if (typeof x === 'string') return x;
  const first = Object.keys(x)[0];
  return first === undefined ? '' : langText(x[first]);
};
const clean = (s) => String(s || '').replace(/\0/g, '').replace(/\s+/g, ' ').trim();

export const bookTitle = (book) => clean(langText(book?.metadata?.title));

export function bookAuthors(book) {
  const list = [].concat(book?.metadata?.author ?? []);
  return clean(list.map((a) => (typeof a === 'string' ? a : langText(a?.name))).filter(Boolean).join(', '));
}

// A book whose chapters are encrypted (DRM) opens and then shows nothing: the first chapter that should have words is read to see.
export async function assertReadable(book) {
  const sections = (book.sections || []).filter((s) => s.linear !== 'no' && s.createDocument);
  if (!sections.length) throw new Error('This book has no chapters.');
  for (const section of sections.slice(0, 4)) {
    try {
      const doc = await section.createDocument();
      if ((doc?.body?.textContent || '').trim().length > 20 || doc?.querySelector?.('img, svg, image')) return;
    } catch {
      /* try the next one */
    }
  }
  throw new Error('The chapters could not be read: the book may be protected (DRM) or damaged.');
}

// The cover as a small JPEG data URL (it is kept in the document row, like a PDF's first page), or null.
export async function coverThumb(blob, targetWidth = 220) {
  if (!blob) return null;
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null; // an SVG cover, or a format this browser cannot decode: the library draws a cloth cover instead
  }
  try {
    const scale = Math.min(1, targetWidth / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const q of [0.72, 0.55, 0.4]) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length < 60000) return url;
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}

// What the library keeps about an EPUB: { title, author, sections (the page count of a PDF), thumb }. Throws if it is not a readable book.
export async function readEpubInfo(blob) {
  const book = await openBook(blob);
  try {
    await assertReadable(book);
    const cover = await Promise.resolve(book.getCover?.()).catch(() => null);
    return {
      title: bookTitle(book),
      author: bookAuthors(book),
      sections: book.sections.length,
      thumb: await coverThumb(cover).catch(() => null),
    };
  } finally {
    book.destroy?.();
  }
}
