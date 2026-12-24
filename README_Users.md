# Quarc Reader — User Guide

Read PDFs and EPUB books, highlight them, write in the margins of a PDF with a pencil, and keep it all in step across your
devices — or keep a document just on one.

## Getting started

You need [Tailscale](https://tailscale.com) installed and connected. Then:

- **Android:** install the APK from [Releases](https://github.com/zekicandemiralay/Quarc_Reader/releases/latest)
- **Windows / macOS / Linux:** install the desktop app from Releases
- **iOS:** open `https://quarcnet0.tail84500c.ts.net:4008` in Safari → Share → **Add to Home Screen**
- **Anything else:** just open that address in a browser

Sign in with the same username and password as Quarc Music — it is the same account.

## Adding PDFs and books

Tap **Add book** (or drop files on the library). It takes **PDF** and **EPUB** files. For every one you choose where it lives:

| | Keep on this device only | Sync with my server |
|---|---|---|
| Where the file is | Only on this device | On your server, and on any device you open it on |
| Highlights, notes, drawings | Only here | On all your devices |
| Reading position, bookmarks | Only here | On all your devices |
| Share links | Not possible | Yes |
| Works offline | Always | Yes, once downloaded to the device |

Tick **Remember my choice** to stop being asked (change it in Settings → Library and sync). You can change any single
document later: card menu **⋮ → Sync with my server…** or **Stop syncing (keep on this device)…**. Stopping removes the
document from the server and from your other devices; this device keeps the file and everything you wrote.

## Opening a PDF or EPUB from another app

You don't have to start in Quarc Reader. A file you open this way is added to your library exactly like **Add book** (you are asked
whether it stays on this device or syncs, unless you ticked "Remember my choice"), then it opens. A PDF you already have just
opens, where you left off.

- **Android:** in a file manager, a mail app, Drive or a download notification, tap the PDF and choose **Quarc Reader** (tap
  **Always** to make it the default), or use **Share → Quarc Reader** — one PDF or several at once.
- **Windows / macOS / Linux:** right-click a PDF → **Open with → Quarc Reader**, or drag it onto the app. If Quarc Reader is
  already open, the PDF opens in that window. (To make it your default PDF app, use your system's "Default apps" setting.)
- **Installed web app (Chrome, Edge):** once you have installed Quarc Reader from the browser, it is offered under **Open with**
  too; on Android, installed this way it also appears in the share sheet.
- **iOS:** not possible for a web app added to the Home Screen — use **Add book** inside the app.
- A PDF *link* in a browser is not handled yet: download it first, then open it from the downloads.

## Reading

- **Scroll or book?** Every time you open a document the reader asks how you want to read it. **Scroll** — the pages run
  down the screen. **Book** — one whole page at a time; swipe, tap the left/right edge, or use the arrow keys / Page Up /
  Page Down. Tick **Remember my choice** to stop being asked; change or undo that in **Settings → Reading → Reading style**
  (*Ask me / Scroll / Book*). The **View** menu (top right) switches style for the current reading only.
- **Paper** is sepia by default. Pick white, dark, or "follow theme" as the default in **Settings → Reading → Paper**; the
  **View** menu changes it for one document.
- **Paper texture:** the page is not one flat colour but has the grain of real paper. Choose **Book** (the default), **Laid** (ruled
  like old writing paper), **Linen**, **Aged** (stains and darker edges) or **Smooth** (flat), in the **View** menu or in
  **Settings → Reading**. It works on sepia and white paper, for PDFs and EPUBs alike; dark paper stays smooth. It is only on the
  screen: a saved or snipped copy of the page has none.
- Double-tap fits the page (and, on a fitted page, zooms to its width); pinch to zoom as far as you need for fine handwriting.
- **Snip part of a page:** tap the **crop** button on the toolbar, then drag a rectangle on a page. The rest of the page dims; drag the
  handles to resize the rectangle or drag inside it to move it. **Copy image** (or **Ctrl+C**) puts a sharp picture of that part
  on the clipboard, **Save image** saves a PNG (on Android it opens the share sheet), **Copy text** copies the words in the
  rectangle. The picture is the page as it is printed; switch **Ink** off to leave out your own drawings and highlights. Press
  **Esc** or the cross to leave.
- **Paste:** **Ctrl+V** puts a picture or text from the clipboard onto the page — a snip you just copied (at the size you selected),
  a screenshot, text from another program — selected, so you can drag it where you want it.
- **Find a word:** press **Ctrl+F** (**Cmd+F** on a Mac) or tap the **search** button at the top. Type, and every place the word
  occurs in the whole document is marked; **Enter** / the arrows go to the next one (**Shift+Enter** back), **Esc** closes. The
  counter ("3 of 17") fills in as the document is searched. Capital letters never matter, and accents don't either unless you
  switch **á** on ("cay" then no longer finds "çay"). A scanned PDF has no text to search. In a document that lives only on
  your server, searching reads all of it once.
- **Scroll bar (on a computer):** a bar at the right edge, like in other PDF readers. Drag its thumb to go through the whole document
  — a tooltip shows the page you are on — or click the bar to jump to that place. In book mode it slides from page to page.
- **Comments in a PDF:** comments made in Acrobat, a browser or another reader are marked with a blue speech bubble (a sticky note
  keeps its icon). Tap one to read it with its replies; **reply**, mark it **resolved** (or reopen it), **edit** its words or
  **delete** it — undo brings it back. All of them are listed under **Notes and highlights → Comments in this PDF**. Your PDF in the
  library is not changed; **Save PDF** writes your replies, changes and notes into the copy, where other PDF readers see them (your
  account name is the author).
- **Sticky notes:** press the **note** button on the dock and tap anywhere on a page, then type. Tap the note's icon to read, recolour
  or delete it. A note you leave empty is not kept.
- **Links in the PDF:** tap a web link (or an email address) to open it, or a link inside the document (a table of contents, a
  footnote, "see page 12") to jump there — a **Back** button appears to return to where you were. A short tap is enough, whichever
  pen is in your hand; dragging the pen over a link still writes. Hover over a link with the mouse or pen and it is outlined.
- Your place is remembered, and follows you to your other devices for synced documents.
- **Bookmark** this page with the ribbon icon; the list icon shows your bookmarks, highlights and notes.
- Tap the corner button in the page counter to hide the toolbars while you read.

## Reading an EPUB

An EPUB is read in the same screen, but it is not a fixed page: the text flows to fit your screen. So there is no pencil on an
EPUB — you highlight text and write notes instead (and there are no note pages).

- **Scroll or book?** The same question as for a PDF. In **scroll** the whole book is one long scroll: each chapter is a sheet of
  paper on the desk, with a gap between them like the pages of a PDF, and the next one is already there when you get to the end of
  a chapter — wheel, finger, scroll bar, Space / Page Down, Home / End all just keep going. In **book** it is one page (or two
  side by side on a wide screen) at a time: swipe, tap the edge, or use the arrow keys. Changing between them (View menu) keeps
  your place; going from book back to scroll opens at the top of the page you were on.
- **Where am I?** The bar at the bottom shows the chapter and how far through the book you are; drag it to go anywhere. The
  **contents** button (top) lists the chapters.
- **Make it comfortable:** **View** (top right) has the paper (sepia, white, dark) and its texture, the **text size**, the line spacing and
  whether the text is justified. The text size and spacing are the same for every book; the paper is remembered per book.
- **Find in the book:** **Ctrl+F** or the search button — every match in the book, with a bit of the sentence; tap one to go there.
- **Highlight:** select text, then pick a colour, underline, strike through, or add a note. Tap a highlight to change it, read
  its note or delete it. Everything you marked is listed under the **notes** button. **Undo** (Ctrl+Z) works as in a PDF.
- **Bookmarks** mark a place in the text; they follow you when you change the text size.
- It is the same account, the same sync: a synced EPUB, its highlights, notes, bookmarks and your place are on all your devices
  (a book is downloaded to a device when you first open it there).
- Not yet: **share links** for an EPUB, and books with copy protection (DRM) — those cannot be read and are refused when added.

## Writing and highlighting

**On a computer** (the desktop app, or a browser with a mouse) a document opens with the **Hand** selected: dragging with the mouse
moves the page and nothing is written. Press **Pen** (or **Highlighter**) on the dock to write with the mouse, and the Hand again
to go back to moving the page. On a phone or tablet the pen is selected as before. You can change this with
**Settings → Handwriting → Start with** (Automatic / Pen / Hand).

The floating dock at the top of the page has **Hand** (on a computer), **Pen**, **Highlighter**, **Eraser**, **Select text** and **Snip**, with colours and
sizes, **undo/redo** (Ctrl+Z / Ctrl+Y — they take back *everything*: strokes, text highlights, notes, bookmarks and inserted or
deleted note pages) and the **Finger** switch. The **Tools** button next to it opens everything else (shapes, arrows, text,
image…) plus the **cut selection** tools; the slider icon has **Snap shapes** and **Snap to text**. The bar at the bottom turns
pages, jumps to any page (tap the counter) and zooms.

- **Eraser:** the rubber on the dock; drag across a stroke to erase it, press it again to go back to the pen.
- **Text:** Tools → text, then click where it should start: the box reaches to the edge of the page and your words wrap onto
  the next line. Drag instead of clicking to choose the width yourself; the box's side handles change it later.
- **Colours:** the dots are the ready-made colours. The last, rainbow-coloured dot opens **recent colours** (the ones you used
  lately, newest first — the pen and the highlighter each have their own) and a **colour picker**: drag in the square, slide the
  hue, type or paste a code like `#12ab34`, or pick a colour from anywhere on the screen with the pipette (where your
  browser has one).

- **Pencil / stylus:** pressure-sensitive. A **finger only scrolls** — writing with a finger is closed whenever you open a
  document. Press **Finger** on the dock to write with it for that reading (it is closed again the next time you open a
  document); if you always want it open, choose **Settings → Handwriting → Finger → Finger draws**. Hold the pen still at the end of a stroke to snap it
  to a clean line, circle, rectangle… The eraser end (or the barrel button) erases.
- **Highlighter:** swipe over text — with **Snap to text** on it becomes a real highlight of the whole words; over blank
  paper it stays freehand ink.
- **Select text:** long-press / drag over text, then pick a colour to highlight, underline, strike through, add a note, or copy.
  Tap a highlight any time to change it, write a note on it, or delete it.
- **Note pages:** **⋮ → Insert a note page here…** adds a blank, lined, squared or dotted page after the current one.

## Saving the PDF

**⋮ → Save PDF**

- **Save a copy** — a normal PDF with your ink (sharp vector lines), real highlights/notes and note pages. On Android it
  opens the share sheet (Save to Files, mail, Drive…); on the desktop a Save-as dialog; in a browser it downloads.
- **Replace the original in my library** — the document in your library becomes the annotated one. Your marks become part of
  the pages (no longer editable here); the previous version is kept, and **Revert to the original** brings it back.
  (This changes the copy inside Quarc Reader, not the file on your device that you imported from.)

## Sharing

For a synced document: **⋮ → Share…** → choose whether your highlights/notes/drawings are included and how long the link
lasts → **Create link and copy it**. Anyone on your Tailscale network who has the link can read it — no account needed, read
only. Turn a link off any time in the same dialog. A Quarc user who opens the link can press **Add to my library** to get
their own copy.

## Good to know

- **The screen stays on while you read.** While a document is open the screen does not dim or lock by itself (it is a reading
  app). It dims as usual in the library and elsewhere. Turn it off in **Settings → Reading → Keep the screen on while reading**
  if you would rather save the battery. (On Android this needs the new app version; the web app and the desktop app do it
  wherever the browser supports it.)
- **A document that will not open says why.** *Your sign-in has expired* — sign in again. *The server does not have this file* — it
  may still be uploading from your other device. *The server could not be reached* — check that Tailscale is connected. The
  small "Details" line under the message is what to send along if you ask for help.

- A document kept on one device only is only on that device: back it up, and note that clearing the app's data deletes it.
  Settings → *Clear data on this device* warns you how many such documents you have.
- Password-protected PDFs are not supported yet. EPUBs with copy protection (DRM) cannot be read.
- A book's own scripts never run: an EPUB is shown as text and pictures only.
- Library trash: moving to the trash is undoable; **Delete forever** is not.
