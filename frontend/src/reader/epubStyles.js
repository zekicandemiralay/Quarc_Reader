// How the page of an EPUB looks: the paper (white, sepia or dark, the same three as a PDF's), the size and spacing of the text.
// A book brings its own styles; these go on top of them. Pure (a string of CSS), so it is tested without a browser.

export const EPUB_PAPER = {
  white: { bg: '#ffffff', fg: '#1a1a1a', link: '#1d4ed8' },
  sepia: { bg: '#f5ebd4', fg: '#3d3120', link: '#7a4a12' },
  dark: { bg: '#1c1a24', fg: '#e7e3ef', link: '#b9a2ff' },
};

// The desk the chapters lie on in the scrolled layout (the sheets are the paper): the same three colours as a PDF's desk (paper.js).
export const EPUB_DESK = { white: '#e5e0d6', sepia: '#d7cab0', dark: '#0e0b14' };

export const FONT_SIZES = [70, 80, 90, 100, 115, 130, 150, 175, 200]; // percent of the book's own size
export const SPACINGS = [1.2, 1.35, 1.5, 1.7, 1.9];

const nearest = (list, value) => list.reduce((best, v) => (Math.abs(v - value) < Math.abs(best - value) ? v : best), list[0]);
export const clampFontSize = (v) => nearest(FONT_SIZES, Number(v) || 100);
export const clampSpacing = (v) => nearest(SPACINGS, Number(v) || 1.5);

// One step bigger or smaller (the list above is the steps); stays at the ends.
export function stepFontSize(current, dir) {
  const i = FONT_SIZES.indexOf(clampFontSize(current));
  return FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, i + dir))];
}

// `paper`: 'white' | 'sepia' | 'dark'.
export function epubCss({ paper = 'white', fontSize = 100, spacing = 1.5, justify = true } = {}) {
  const c = EPUB_PAPER[paper] || EPUB_PAPER.white;
  const dark = paper === 'dark';
  const force = paper !== 'white'; // on white the book's own colours stand; sepia and dark need the text to match the paper
  return `
    html {
      color-scheme: ${dark ? 'dark' : 'light'};
      font-size: ${clampFontSize(fontSize)}% !important;
      background: ${c.bg} !important;
      color: ${c.fg} !important;
    }
    body {
      background: transparent !important;
      color: ${c.fg} !important;
      font-size: 1rem !important;
    }
    ${force ? `body *:not(svg):not(svg *):not(img):not(a) { color: inherit !important; background-color: transparent !important; }` : ''}
    a:link, a:visited { color: ${c.link} !important; }
    p, li, blockquote, dd {
      line-height: ${clampSpacing(spacing)} !important;
      text-align: ${justify ? 'justify' : 'start'};
      -webkit-hyphens: ${justify ? 'auto' : 'manual'};
      hyphens: ${justify ? 'auto' : 'manual'};
      widows: 2;
      orphans: 2;
    }
    /* what the book aligns by hand stays that way */
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    img, svg { max-width: 100%; }
    ${dark ? 'img { filter: brightness(0.86) contrast(1.05); }' : ''}
    ::selection { background: ${dark ? 'rgba(160, 130, 255, 0.45)' : 'rgba(124, 58, 237, 0.28)'}; }
  `;
}
