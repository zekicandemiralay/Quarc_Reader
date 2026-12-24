// Excalidraw 0.18 walks every element of the drawing, several times on every
// redraw of its interface (so on every scroll frame), to find the selected
// ones — even when nothing is selected. In a notebook of thousands of strokes
// that is a large part of each frame. These two edits to its build answer
// "nothing" straight away in that case; the result is the same.
//
// The names are from the minified build: after upgrading Excalidraw, check
// that test/excalidrawPerf.test.js still passes.

export const PATCHES = [
  // isSomeElementSelected
  {
    find: 'n=o.some(a=>i.selectedElementIds[a.id])',
    replace: 'n=Object.keys(i.selectedElementIds).length>0&&o.some(a=>i.selectedElementIds[a.id])',
  },
  // getSelectedElements
  {
    find: 'at=(e,t,n)=>{let r=new Set,o=[];',
    replace: 'at=(e,t,n)=>{if(!Object.keys(t.selectedElementIds).length)return[];let r=new Set,o=[];',
  },
];

export default function excalidrawPerf() {
  const applied = new Set();
  return {
    name: 'excalidraw-perf',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('@excalidraw/excalidraw/dist/prod/')) return null;
      let out = code;
      PATCHES.forEach(({ find, replace }, i) => {
        if (!out.includes(find)) return;
        out = out.replace(find, () => replace);
        applied.add(i);
      });
      return out === code ? null : { code: out, map: null };
    },
    buildEnd() {
      if (applied.size < PATCHES.length) this.warn('Excalidraw has changed: the selection speed-up was not applied (excalidrawPerf.js).');
    },
  };
}
