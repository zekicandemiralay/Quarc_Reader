// A PDF with comments in it, made the way Acrobat writes them (used by the comment tests).
//   page 1: a commented highlight by Ann with a reply by Bob and a "Completed" status, a sticky note by Cem,
//           an empty highlight and a link (neither is a comment).
import { PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts } from 'pdf-lib';

export async function commentedPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Call me Ishmael. Some years ago, never mind how long precisely,', { x: 72, y: 700, size: 13, font });
  page.drawText('having little or no money in my purse, and nothing particular', { x: 72, y: 678, size: 13, font });
  const ctx = doc.context;
  const annots = [];
  const add = (dict) => {
    const ref = ctx.register(ctx.obj(dict));
    annots.push(ref);
    return ref;
  };
  const quad = (x1, y1, x2, y2) => [x1, y2, x2, y2, x1, y1, x2, y1];

  const highlight = add({
    Type: 'Annot', Subtype: 'Highlight', Rect: [72, 697, 300, 713], QuadPoints: quad(72, 697, 300, 713), C: [1, 0.9, 0.2], F: 4,
    T: PDFString.of('Ann'), Contents: PDFHexString.fromText('Check this opening — ünlü'), M: PDFString.of("D:20260105103000+02'00'"),
  });
  add({
    Type: 'Annot', Subtype: 'Text', Rect: [72, 697, 92, 717], IRT: highlight, RT: 'R', F: 28,
    T: PDFString.of('Bob'), Contents: PDFHexString.fromText('Looks right to me'), M: PDFString.of('D:20260106090000Z'),
  });
  add({
    Type: 'Annot', Subtype: 'Text', Rect: [72, 697, 92, 717], IRT: highlight, F: 30, State: PDFString.of('Completed'), StateModel: PDFString.of('Review'),
    T: PDFString.of('Bob'), Contents: PDFHexString.fromText('Completed set by Bob'), M: PDFString.of('D:20260107090000Z'),
  });
  const sticky = add({
    Type: 'Annot', Subtype: 'Text', Rect: [400, 640, 420, 660], Name: 'Comment', C: [0.4, 0.7, 1], F: 28,
    T: PDFString.of('Cem'), Contents: PDFHexString.fromText('A sticky note in the margin'), CreationDate: PDFString.of('D:20260108120000Z'),
  });
  add({ Type: 'Annot', Subtype: 'Highlight', Rect: [72, 675, 200, 691], QuadPoints: quad(72, 675, 200, 691), C: [0.5, 1, 0.5], F: 4 });
  add({ Type: 'Annot', Subtype: 'Link', Rect: [72, 500, 200, 520], A: ctx.obj({ S: 'URI', URI: PDFString.of('https://example.com/') }) });
  page.node.set(PDFName.of('Annots'), ctx.obj(annots));
  const bytes = await doc.save({ useObjectStreams: false });
  const refOf = (ref) => `${ref.objectNumber}R`;
  return { bytes, highlightRef: refOf(highlight), stickyRef: refOf(sticky) };
}

// The annotations of every page, read with pdf.js (as the app reads them).
export async function readAnnotations(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  const pdf = await task.promise;
  const pages = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    pages.push({ viewport: page.getViewport({ scale: 96 / 72 }), annotations: await page.getAnnotations({ intent: 'any' }) });
  }
  await task.destroy();
  return pages;
}
