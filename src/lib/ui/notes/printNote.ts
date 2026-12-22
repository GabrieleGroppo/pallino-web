import { imageFiles, pictureName } from '$lib/logic/notes/noteImages';
import { shownPicture, type NotePictures } from './pictures';
import { calloutLook } from '$lib/logic/notes/callouts';
import type { Seg } from '$lib/logic/notes/markdownInline';
import { diagramKind, diagramSources, isDiagram } from '$lib/logic/notes/diagrams';
import { PRINT_LOOK } from '$lib/logic/notes/diagramTheme';
import { drawBlock, parseNote, referencesOf, type DrawnBlock } from '$lib/logic/notes/preview';
import { PATHS } from '$lib/ui/components/Icon.svelte';
import { build as buildInline } from './Inline.svelte';
import { buildCode } from './codeColors';
import { languageReady } from './codeLanguages';
import { drawDiagram, type DrawnDiagram } from './diagrams';
import { drawFormula, formulasReady } from './math';

/*
 * A note as a PDF: the note becomes a page of HTML, white with dark text, in a frame of its own, and the browser's
 * print (Chrome's "Save as PDF", or any printer) takes it. Built as the preview is, from the note's blocks, with DOM
 * calls: the text is always a text node, never HTML. Everything is drawn, the whole note at once (the preview draws
 * only what is in view), formulas and diagrams included, and a folded callout is open: a sheet of paper can't be
 * clicked.
 */

export interface PrintableNote {
	title: string;
	body: string;
	type: string;
	/** Where its pictures are had from. */
	pictures?: NotePictures | null;
}

/**
 * The page's own look: the note's typeface, the callouts' tones (app.css) on white, links that stay links in the PDF.
 * Blocks one after the other, not a column of flex: that is what browsers break into pages well. What fits in a page
 * isn't cut; code, tables and callouts longer than that ("long") go on in the next from where they are, or they would
 * leave the rest of a page empty. From the second page on, its number.
 */
const PRINT_CSS = `
@page { margin: 18mm 17mm 20mm; @bottom-center { content: counter(page) " / " counter(pages); font: 8pt system-ui, sans-serif; color: #8a8a94; } }
@page :first { @bottom-center { content: none; } }
html, body { height: auto; margin: 0; background: #fff; color: #1b1b21; }
body { font-family: var(--note-font, system-ui, -apple-system, 'Segoe UI', sans-serif); font-size: 11pt; line-height: 1.55;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; overflow-wrap: anywhere; orphans: 3; widows: 3; }
.note { max-width: 720px; margin: 0 auto; padding: 24px 8px; }
@media print { .note { padding: 0; max-width: none; } }
.note > * { margin-block: 0; }
.note > * + * { margin-top: 7pt; }
h2, h3, h4, p { margin: 0; }
h2, h3, h4 { break-after: avoid; break-inside: avoid; line-height: 1.25; text-wrap: balance; }
h2 { font-size: 17pt; letter-spacing: -0.01em; }
h3 { font-size: 13.5pt; letter-spacing: -0.005em; }
h4 { font-size: 11.5pt; }
h4.small { color: #4a4a55; }
.note > * + h2 { margin-top: 20pt; }
.note > * + h3 { margin-top: 15pt; }
.note > * + h4 { margin-top: 11pt; }
.note > :is(h2, h3, h4) + * { margin-top: 5pt; }
/* the heading a note starts with is its title */
.note > h2:first-child { font-size: 23pt; line-height: 1.15; letter-spacing: -0.02em; }
.note > h2:first-child + * { margin-top: 11pt; }
.item { display: flex; align-items: flex-start; gap: 9px; break-inside: avoid; }
.note > .item + .item, .callout > .item + .item { margin-top: 2.5pt; }
.bullet { width: 5px; height: 5px; border-radius: 50%; background: currentColor; margin: 0.65em 5px 0 4px; flex: none; }
.bullet.hollow { background: transparent; box-shadow: inset 0 0 0 1.2px currentColor; }
.num { min-width: 18px; text-align: right; flex: none; font-weight: 500; font-variant-numeric: tabular-nums; }
.box { width: 12px; height: 12px; border: 1.4px solid #6b6b76; border-radius: 3.5px; flex: none; margin-top: 0.24em;
  display: flex; align-items: center; justify-content: center; }
.box svg { width: 10px; height: 10px; fill: none; stroke: #fff; stroke-width: 3.4; stroke-linecap: round; stroke-linejoin: round; }
.done .box { background: #6b6b76; }
.done > span:last-child { text-decoration: line-through; text-decoration-color: #9a9aa4; color: #5c5c67; }
blockquote { margin: 0; padding: 1px 0 1px 13px; border-left: 2.5px solid #c4c4ce; color: #3b3b45; }
.note > blockquote.joined { margin-top: 0; padding-top: 5pt; }
.callout { border-radius: 9px; background: var(--c-bg); box-shadow: inset 3.5px 0 0 var(--c-accent); padding: 9px 13px 9px 16px; }
.callout > * + * { margin-top: 4pt; }
.callout-head { display: flex; align-items: center; gap: 7px; color: var(--c-accent); font-weight: 700; font-size: 0.94em; break-after: avoid; }
.callout-head svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.callout > * { max-width: 100%; }
pre { margin: 0; padding: 9px 13px; border-radius: 8px; background: #f6f6f9; border: 0.75pt solid #e4e4eb; white-space: pre-wrap; font-size: 8.8pt; line-height: 1.5; tab-size: 4; }
.callout pre { background: #ffffff8c; border-color: #00000014; }
code, .code, .math { font-family: 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, 'DejaVu Sans Mono', monospace; font-variant-ligatures: none; }
.formula { text-align: center; overflow: hidden; break-inside: avoid; }
.formula .katex-display { margin: 2pt 0; }
hr.rule { border: 0; border-top: 0.75pt solid #cfcfd8; }
.note > hr.rule, .note > hr.rule + * { margin-top: 12pt; }
figure { margin: 0; break-inside: avoid; text-align: center; }
figure.picture img { max-width: 100%; max-height: 70vh; border-radius: 6px; }
figure.picture figcaption { font-size: 0.86em; color: #5c5c67; margin-top: 3pt; }
figure.diagram img { max-width: 100%; max-height: 20cm; height: auto; object-fit: contain; }
table { border-collapse: collapse; font-size: 0.92em; line-height: 1.4; width: 100%; font-variant-numeric: tabular-nums; }
th { font-weight: 700; border-bottom: 1.2pt solid #8a8a94; }
td { border-bottom: 0.6pt solid #dedee6; }
th, td { padding: 4.5px 10px; vertical-align: top; }
th:first-child, td:first-child { padding-left: 4px; }
th:last-child, td:last-child { padding-right: 4px; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
pre, table, .callout { break-inside: avoid; }
.long { break-inside: auto; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.footnote { font-size: 0.85em; color: #3b3b45; border-top: 0.6pt solid #dedee6; padding-top: 5px; }
.note > .footnote + .footnote { border-top: 0; padding-top: 0; margin-top: 2pt; }
.b { font-weight: 700; } .i { font-style: italic; } .u { text-decoration: underline; } .s { text-decoration: line-through; }
.u.s { text-decoration: underline line-through; }
.hl { background: #ffe68f; color: #1b1b21; padding: 0 2px; border-radius: 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.code, .math { font-size: 0.88em; background: #efeff4; padding: 0.5px 4px; border-radius: 4px; }
.math.drawn { font-family: inherit; font-size: inherit; background: none; padding: 0; }
.tag { font-weight: 500; color: #4a4a55; }
a { color: inherit; text-decoration: underline; text-decoration-color: #9a9aa4; text-underline-offset: 2px; }
sup { font-size: 0.7em; }
`;

/** Lines of code, or rows of a table, that can be on one page together: more, and they go on in the next. */
const TOGETHER = 28;

const long = (lines: number) => (lines > TOGETHER ? 'long' : '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text: string | null = null): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}

/** An icon of Icon.svelte: its paths are the app's own constants, never text from a note. */
function icon(name: string): SVGSVGElement {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	svg.innerHTML = PATHS[name] ?? '';
	return svg;
}

function inline(tag: 'p' | 'span' | 'h2' | 'h3' | 'h4' | 'th' | 'td', segs: Seg[], cls = ''): HTMLElement {
	const e = el(tag, cls);
	const host = el('span');
	buildInline(host, segs);
	e.append(...host.childNodes);
	return e;
}

function indent(e: HTMLElement, level: number, step = 22): HTMLElement {
	if (level > 0) e.style.marginLeft = `${level * step}px`;
	return e;
}

/** The note's diagrams by their text, drawn for a print before its page is made; one that can't be is its code. */
type Diagrams = Map<string, DrawnDiagram>;

/** A block, and a callout's own: its lists, its code, its tables. */
type PrintedBlock = DrawnBlock & { inside?: PrintedBlock[] };

/** One block of the note as nodes, as MarkdownBlock.svelte draws it in the preview. */
function blockNode(b: PrintedBlock, diagrams: Diagrams): HTMLElement | null {
	switch (b.kind) {
		case 'H1':
			return inline('h2', b.segs);
		case 'H2':
			return inline('h3', b.segs);
		case 'H3':
			return inline('h4', b.segs, b.level > 0 ? 'small' : '');
		case 'Bullet': {
			const row = indent(el('div', 'item'), b.level);
			row.append(el('span', b.level % 2 === 1 ? 'bullet hollow' : 'bullet'), inline('span', b.segs));
			return row;
		}
		case 'Numbered': {
			const row = indent(el('div', 'item'), b.level);
			row.append(el('span', 'num', b.marker), inline('span', b.segs));
			return row;
		}
		case 'Todo': {
			const row = indent(el('div', b.done ? 'item todo done' : 'item todo'), b.level);
			const box = el('span', 'box');
			if (b.done) box.append(icon('check'));
			row.append(box, inline('span', b.segs));
			return row;
		}
		case 'Quote': {
			if (b.callout) {
				const look = calloutLook(b.callout.kind);
				const box = indent(el('div', `callout tone-${look.tone} ${long((b.inside ?? []).reduce((n, x) => n + (x.raw?.split('\n').length ?? 1), 0))}`), b.level);
				const head = el('div', 'callout-head');
				head.append(icon(look.icon), inline('span', b.title ?? []));
				box.append(head, ...(b.inside ?? []).map((x) => blockNode(x, diagrams)).filter((x) => x != null));
				return box;
			}
			// a line for each quote it is in, that goes on from the one above when nothing is between them
			const outer = el('blockquote', b.joined ? 'joined' : '');
			let q = outer;
			for (let i = 0; i < b.level; i++) q = q.appendChild(el('blockquote'));
			q.append(...(b.lines ?? []).map((l) => inline('p', l)));
			return outer;
		}
		case 'Code': {
			const diagram = isDiagram(b) ? diagrams.get(b.raw ?? '') : undefined;
			if (diagram) {
				const fig = el('figure', 'diagram');
				const img = el('img');
				img.src = diagram.src;
				img.alt = `Diagram: ${diagramKind(b.raw ?? '')}`;
				img.style.width = `${diagram.width}px`;
				fig.append(img);
				return fig;
			}
			const pre = el('pre', long((b.raw ?? '').split('\n').length));
			const code = el('code');
			// in the colours of its language, read already ([noteNodes])
			buildCode(code, b.raw ?? '', b.marker);
			pre.append(code);
			return pre;
		}
		case 'Math': {
			const box = el('div', 'formula');
			const pre = el('pre');
			pre.append(el('code', '', b.raw ?? ''));
			box.append(pre);
			// KaTeX is loaded already ([printNote]): the formula is drawn now, or stays as written
			drawFormula(b.raw ?? '', true, (f) => box.replaceChildren(f));
			return box;
		}
		case 'Rule':
			return el('hr', 'rule');
		case 'Image': {
			// one that couldn't be had ([printNote]) is its caption
			const fig = indent(el('figure', 'picture'), b.level);
			const url = shownPicture(pictureName(b.marker));
			const caption = b.segs.map((s) => s.text).join('');
			if (url) {
				const img = el('img');
				img.src = url;
				if (b.imageWidth) img.style.width = b.imageWidth + '%';
				img.alt = caption || 'Picture';
				fig.append(img);
			}
			if (caption || !url) fig.append(el('figcaption', '', caption || 'Picture'));
			return fig;
		}
		case 'Table': {
			if (!b.table) return null;
			const t = b.table;
			const align = (i: number) => (t.aligns[i] === 'Center' ? 'center' : t.aligns[i] === 'End' ? 'right' : 'left');
			const table = el('table', long(t.rows.length));
			const head = el('tr');
			t.header.forEach((c, i) => {
				const th = inline('th', c);
				th.style.textAlign = align(i);
				head.append(th);
			});
			const thead = el('thead');
			thead.append(head);
			const tbody = el('tbody');
			for (const r of t.rows) {
				const tr = el('tr');
				r.forEach((c, i) => {
					const td = inline('td', c);
					td.style.textAlign = align(i);
					tr.append(td);
				});
				tbody.append(tr);
			}
			table.append(thead, tbody);
			return table;
		}
		case 'Footnote': {
			const row = el('div', 'footnote');
			const n = el('sup', '', String(b.level || b.marker));
			row.append(n, document.createTextNode(' '), inline('span', b.segs));
			return row;
		}
		default:
			return inline('p', b.segs);
	}
}

const hasMath = (b: DrawnBlock) =>
	b.kind === 'Math' || [b.segs, ...(b.lines ?? []), ...(b.table ? [...b.table.header, ...b.table.rows.flat()] : [])].some((segs) => segs.some((s) => s.math));

/** The note as an article: its blocks. */
async function noteNodes(note: PrintableNote): Promise<HTMLElement> {
	const parsed = parseNote(note.body);
	const refs = referencesOf(parsed);
	const blocks = parsed.blocks.map((b): PrintedBlock => {
		const drawn = drawBlock(b, refs);
		return b.callout && b.text !== '' ? { ...drawn, inside: parseNote(b.text).blocks.map((x) => drawBlock(x, refs)) } : drawn;
	});
	const all = blocks.flatMap((b) => [b, ...(b.inside ?? [])]);
	if (all.some(hasMath)) await formulasReady().catch(() => undefined);
	await Promise.all([...new Set(all.filter((b) => b.kind === 'Code').map((b) => b.marker))].map(languageReady));
	const diagrams: Diagrams = new Map();
	for (const source of diagramSources(all)) {
		const d = await drawDiagram(source, PRINT_LOOK);
		if (d?.kind === 'drawn') diagrams.set(source, d);
	}

	const article = el('article', 'note');
	// a note is its text, its first heading leading (since the phone's 0.20)
	for (const b of blocks) {
		const node = blockNode(b, diagrams);
		if (node) article.append(node);
	}
	return article;
}

/** Resolves when [img] has loaded or failed, or after [ms]: a site's picture never holds the print up for long. */
function settled(img: HTMLImageElement, ms: number): Promise<void> {
	if (img.complete) return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => resolve();
		img.addEventListener('load', done, { once: true });
		img.addEventListener('error', done, { once: true });
		setTimeout(done, ms);
	});
}

/** The pictures of [note], those never in sight too, or as many as come while one waits. */
async function picturesReady({ body, pictures }: PrintableNote): Promise<void> {
	if (!pictures) return;
	const all = Promise.allSettled(imageFiles(body).map((file) => pictures.load(file)));
	await Promise.race([all, new Promise((done) => setTimeout(done, 10_000))]);
}

let current: HTMLIFrameElement | null = null;

/**
 * Prints [note] through the browser: Chrome's print dialog offers "Save as PDF". The page is made in a hidden frame,
 * with the app's stylesheets (its fonts, KaTeX's) and its own look, and goes when the dialog closes.
 */
export async function printNote(note: PrintableNote): Promise<void> {
	current?.remove();
	await picturesReady(note);
	const article = await noteNodes(note);

	const frame = document.createElement('iframe');
	current = frame;
	frame.setAttribute('aria-hidden', 'true');
	frame.tabIndex = -1;
	frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
	// a document of its own, in standards mode; the note goes in as nodes below
	frame.srcdoc = '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>';
	const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
	document.body.append(frame);
	await loaded;
	const win = frame.contentWindow;
	const doc = frame.contentDocument;
	if (!win || !doc || current !== frame) return;

	doc.title = note.title;
	// the app's stylesheets bring its fonts and KaTeX's; the page's own look comes after them
	const sheets = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => {
		const copy = doc.createElement('link');
		copy.rel = 'stylesheet';
		copy.href = link.href;
		return copy;
	});
	const ready = sheets.map((s) => new Promise<void>((resolve) => {
		s.addEventListener('load', () => resolve(), { once: true });
		s.addEventListener('error', () => resolve(), { once: true });
	}));
	const style = doc.createElement('style');
	style.textContent = PRINT_CSS;
	// the typeface notes have here, the theme's or the one chosen
	doc.documentElement.style.setProperty('--note-font', getComputedStyle(document.documentElement).getPropertyValue('--note-font'));
	doc.head.append(...sheets, style);
	doc.body.append(doc.adoptNode(article));
	await Promise.all(ready);
	await Promise.all([...doc.images].map((img) => settled(img, 2500)));
	// the fonts the page uses (KaTeX's among them) load once it is laid out
	void doc.body.offsetHeight;
	await doc.fonts.ready;
	if (current !== frame) return;

	// the file's name in "Save as PDF" is the page's title: the note's, while the dialog is open
	const appTitle = document.title;
	document.title = note.title;
	const cleanup = () => {
		document.title = appTitle;
		setTimeout(() => {
			frame.remove();
			if (current === frame) current = null;
		}, 0);
	};
	win.addEventListener('afterprint', cleanup, { once: true });
	win.focus();
	win.print();
}
