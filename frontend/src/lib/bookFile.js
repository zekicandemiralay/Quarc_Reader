// What a file handed to the library is: a PDF or an EPUB. Pure, so it is tested without a browser (test/bookFile.test.js).

export const isBookName = (name) => /\.(pdf|epub)$/i.test(String(name || ''));

// By the name and type the file came with: enough to filter a file picker or a drop. (A file opened from another app can carry a
// wrong name — Android hands over a copy named .pdf whatever it is — so `kindOfFile` looks inside.)
export const looksLikeBook = (file) => !!file && (file.type === 'application/pdf' || file.type === 'application/epub+zip' || isBookName(file.name));

// 'epub' for a ZIP (an EPUB is one; whether it is a readable book is found out when it is opened), else 'pdf' — which, as before,
// is left to pdf.js to accept or refuse.
export async function kindOfFile(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04 ? 'epub' : 'pdf';
}

export const titleFromName = (name) => String(name || '').replace(/\.(pdf|epub)$/i, '').replace(/[_]+/g, ' ').trim() || 'Untitled';

// The type a file with this name is passed on with (the bytes decide what it is, see kindOfFile; this is only the label).
export const mimeFor = (name) => (/\.epub$/i.test(String(name || '')) ? 'application/epub+zip' : 'application/pdf');
