import { EditorState, StateEffect, StateField, Transaction, type Range } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { keepsBlocks, liveBlocks, type LiveBlock } from '$lib/logic/notes/liveMarkdown';
import { calloutLook, calloutTitle } from '$lib/logic/notes/callouts';
import { drawBlock, parseNote, type DrawnBlock as NoteBlock } from '$lib/logic/notes/preview';
import { toggleTodoLine } from '$lib/logic/notes/NoteLanguage';
import { imageLineRe } from '$lib/logic/notes/noteImages';
import { flushSync, mount, unmount } from 'svelte';
import MarkdownBlock from './MarkdownBlock.svelte';
import { picturesContext } from './pictures';
import { PATHS } from '$lib/ui/components/Icon.svelte';
import { inlineSegments, type References } from '$lib/logic/notes/markdownInline';
import { build as buildInline } from './Inline.svelte';
import { watchSize } from './steady';
import { KeptWidget } from './keptDom';
import { textOf } from './docText';
import { hidden, lineOf, blocksField, focusEffect, liveHandlers, reveal, writable } from './liveState';

/* Callouts ("> [!TIP] Title"), in their box (MarkdownBlock's, CalloutBlock.kt). */

/** A callout: its lines (from 0, both included), its kind, title and fold; where its title starts. */
interface CalloutBox {
	from: number;
	to: number;
	kind: string;
	title: string;
	fold: '+' | '-' | null;
	titleAt: number;
	/** The code blocks, formulas and tables written in it, on the note's own lines. */
	blocks: LiveBlock[];
	/** Those of its lines that are drawn whole, from one to the other: a formula, a diagram, a table, a picture. */
	parts: { from: number; to: number }[];
}

const calloutHeadRe = /^( {0,3}>[ \t]?)(\[!([\p{L}][\p{L}\p{N}_-]*)\]([+-]?)[ \t]*)(.*)$/u;
const quoteStartRe = /^ {0,3}>/;

function readCallouts(state: EditorState): CalloutBox[] {
	const doc = state.doc;
	if (!textOf(doc).includes('[!')) return [];
	const { blocks } = state.field(blocksField);
	let block = 0;
	const out: CalloutBox[] = [];
	let open: CalloutBox | null = null;
	for (let n = 0; n < doc.lines; n++) {
		if (blocks[block]?.from === n) {
			n = blocks[block++].to;
			open = null;
			continue;
		}
		const t = doc.line(n + 1).text;
		if (!t.includes('>')) {
			open = null;
			continue;
		}
		const m = t.length < 2000 ? calloutHeadRe.exec(t) : null;
		if (m) {
			open = { from: n, to: n, kind: m[3].toUpperCase(), title: m[5].trim(), fold: (m[4] || null) as '+' | '-' | null, titleAt: m[1].length + m[2].length, blocks: [], parts: [] };
			out.push(open);
		} else if (open && quoteStartRe.test(t)) open.to = n;
		else open = null;
	}
	for (const c of out) readInside(state, c);
	return out;
}

/** The blocks and the pictures written in callout [c], as they would be without its ">". */
function readInside(state: EditorState, c: CalloutBox) {
	const lines: string[] = [];
	for (let n = c.from + 1; n <= c.to; n++) lines.push(calloutLine(state.doc.line(n + 1).text));
	if (!lines.some((l) => /`{3}|~{3}|\$\$|\||\]\(img\//.test(l))) return;
	const first = c.from + 1;
	c.blocks = liveBlocks(lines).map((b) => ({ ...b, from: b.from + first, to: b.to + first }));
	c.parts = c.blocks.filter((b) => b.closed && b.kind !== 'code' && !(b.kind === 'math' && b.to === b.from + 1)).map(({ from, to }) => ({ from, to }));
	if (state.facet(liveHandlers)?.pictures) lines.forEach((l, i) => {
		const n = i + first;
		if (l.includes('](img/') && imageLineRe.test(l) && !c.blocks.some((b) => b.from <= n && n <= b.to)) c.parts.push({ from: n, to: n });
	});
	c.parts.sort((a, b) => a.from - b.from);
}

/** The code block, formula or table line [n] (from 0) of callout [c] is in. */
export const blockInside = (c: CalloutBox, n: number) => c.blocks.find((b) => b.from <= n && n <= b.to);

/** A line of a callout without its ">". */
export const calloutLine = (text: string) => text.slice(quoteMarkRe.exec(text)?.[0].length ?? 0);

// Normal typing after a quote marker leaves the boxes and their line numbers intact.
// A line break, a header, or changing the prefix can split a box or join two of them.
function touchesCallouts(tr: Transaction): boolean {
	let found = false;
	tr.changes.iterChanges((from, to, next, _end, inserted) => {
		if (found) return;
		const before = tr.startState.doc.lineAt(from);
		if (inserted.lines > 1 || to > before.to) {
			found = true;
			return;
		}
		const after = tr.newDoc.lineAt(next);
		const mark = quoteMarkRe.exec(before.text)?.[0];
		found = mark !== quoteMarkRe.exec(after.text)?.[0]
			|| calloutHeadRe.test(before.text) || calloutHeadRe.test(after.text)
			// a fence, a table's row or a picture in it
			|| (mark != null && (!keepsBlocks(before.text, after.text) || before.text.includes('](img/') || after.text.includes('](img/')));
	});
	return found;
}

export const calloutsField = StateField.define<CalloutBox[]>({
	create: readCallouts,
	update: (v, tr) => tr.docChanged && (touchesCallouts(tr) || tr.startState.field(blocksField) !== tr.state.field(blocksField)) ? readCallouts(tr.state) : v
});

/** The callout around line [n] (from 0), if any. */
export function calloutAt(state: EditorState, n: number): CalloutBox | undefined {
	const boxes = state.field(calloutsField, false) ?? [];
	let lo = 0, hi = boxes.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (boxes[mid].to < n) lo = mid + 1;
		else hi = mid;
	}
	return boxes[lo]?.from <= n ? boxes[lo] : undefined;
}

// Follow the same caret as inline Markdown so a drag keeps the layout it started with.
export function activeCallout(state: EditorState) {
	const line = state.field(reveal).line;
	return line == null ? undefined : calloutAt(state, line);
}

/** A callout opened or closed by its chevron: the line of its head (from 0). */
export const foldEffect = StateEffect.define<number>();
/** The callouts opened or closed here, by the line of their head; the others as written ("[!TIP]-" closed). */
export const foldsField = StateField.define<Map<number, boolean>>({
	create: () => new Map(),
	update(v, tr) {
		// Inserting a paragraph above an open callout must not close it or transfer its state to another box.
		if (tr.docChanged && v.size) {
			const moved = new Map<number, boolean>();
			for (const [n, folded] of v) {
				const pos = tr.changes.mapPos(tr.startState.doc.line(n + 1).from, 1);
				const next = tr.newDoc.lineAt(pos).number - 1;
				const box = calloutAt(tr.state, next);
				if (box?.from === next && box.fold && box.fold === calloutAt(tr.startState, n)?.fold) moved.set(next, folded);
			}
			v = moved;
		}
		for (const e of tr.effects) {
			if (!e.is(foldEffect)) continue;
			const box = tr.state.field(calloutsField).find((c) => c.from === e.value);
			if (!box) continue;
			v = new Map(v);
			v.set(e.value, !(v.get(e.value) ?? box.fold === '-'));
		}
		return v;
	}
});

function svgIcon(name: string, size: number): SVGSVGElement {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('aria-hidden', 'true');
	// the paths are Icon.svelte's own constants, never text from a note
	svg.innerHTML = PATHS[name] ?? '';
	return svg;
}

/** The mark of a callout's line. A tab just after it is the line's own: code is that far in. */
export const quoteMarkRe = /^ {0,3}> ?/u;

/**
 * Lines of a callout drawn as the blocks they are (MarkdownBlock), in [at]; the editor told as their size changes.
 * Returns what lets go of them.
 */
function calloutBody(view: EditorView, at: HTMLElement, lines: string, refs: References, ontodo?: (line: number) => void): () => void {
	const pictures = view.state.facet(liveHandlers)?.pictures;
	const context = pictures ? picturesContext(pictures) : undefined;
	const written = lines.split('\n');
	const blocks = parseNote(lines).blocks.map((b) => {
		const row = document.createElement('div');
		// the empty lines above it, as tall as they are while the callout is written
		let blank = 0;
		while (b.line - blank > 0 && written[b.line - blank - 1].trim() === '') blank++;
		if (blank > 0) row.style.paddingTop = `${blank * 1.55}em`;
		at.append(row);
		const block: NoteBlock = drawBlock(b, refs);
		return mount(MarkdownBlock, { target: row, props: { block, folded: false, onfold: () => {}, ontodo }, context });
	});
	// whole at once: its last touches (the look of a table, a formula) a moment later changed its height while the page
	// scrolled, and what was being read moved
	flushSync();
	const unwatch = watchSize(view, at);
	return () => {
		unwatch();
		for (const b of blocks) void unmount(b);
	};
}

/** A formula, a diagram, a table or a picture in a callout, drawn whole while the callout isn't the one being written. */
class CalloutPart extends KeptWidget {
	constructor(
		readonly lines: string,
		readonly tone: string,
		readonly last: boolean,
		readonly refs: References
	) {
		super();
	}
	eq(o: CalloutPart) {
		return o.lines === this.lines && o.tone === this.tone && o.last === this.last && o.refs === this.refs;
	}
	get estimatedHeight() {
		return this.lines.includes('](img/') ? 320 : this.lines.split('\n').length * 30 + 10;
	}
	protected make(view: EditorView) {
		const at = document.createElement('div');
		at.className = `cm-live-callout cm-live-callout-part tone-${this.tone}${this.last ? ' cm-live-callout-last' : ''}`;
		const gone = calloutBody(view, at, this.lines, this.refs);
		at.addEventListener('mousedown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const line = view.state.doc.lineAt(view.posAtDOM(at));
			view.dispatch({ selection: { anchor: line.to }, userEvent: 'select.pointer' });
			view.focus();
		});
		return { dom: at, gone };
	}
	ignoreEvent() {
		return true;
	}
}

/**
 * A callout drawn whole, as the preview draws it (MarkdownBlock): its box in its kind's colours, its head (a button
 * that opens and closes it when it folds) and its lines. Only used when locked.
 */
class CalloutWidget extends KeptWidget {
	constructor(
		readonly kind: string,
		readonly title: string,
		readonly fold: '+' | '-' | null,
		readonly lines: string,
		readonly folded: boolean,
		readonly refs: References
	) {
		super();
	}
	eq(o: CalloutWidget) {
		return o.kind === this.kind && o.title === this.title && o.fold === this.fold && o.lines === this.lines && o.folded === this.folded && o.refs === this.refs;
	}
	get estimatedHeight() {
		return 54 + (this.folded || this.lines === '' ? 0 : this.lines.split('\n').length * 28);
	}
	protected make(view: EditorView) {
		const look = calloutLook(this.kind);
		let gone: (() => void) | undefined;
		const wrap = document.createElement('div');
		wrap.className = 'cm-live-callout-wrap';
		const box = document.createElement('div');
		box.className = `cm-live-callout-box tone-${look.tone}`;
		box.dataset.callout = this.kind.toLowerCase();
		const head = document.createElement(this.fold ? 'button' : 'div');
		head.className = 'cm-live-callout-head';
		head.append(svgIcon(look.icon, 18));
		const title = document.createElement('span');
		title.className = 'cm-live-callout-title';
		buildInline(title, inlineSegments(calloutTitle({ kind: this.kind, title: this.title, fold: this.fold }), this.refs));
		head.append(title);
		const lineOfBox = () => view.state.doc.lineAt(view.posAtDOM(wrap)).number - 1;
		if (this.fold) {
			const b = head as HTMLButtonElement;
			b.type = 'button';
			b.setAttribute('aria-expanded', String(!this.folded));
			const chevron = document.createElement('span');
			chevron.className = 'cm-live-callout-chevron' + (this.folded ? '' : ' open');
			chevron.append(svgIcon('chevronDown', 16));
			b.append(chevron);
			b.addEventListener('mousedown', (e) => {
				e.preventDefault();
				e.stopPropagation();
			});
			b.addEventListener('click', (e) => {
				e.stopPropagation();
				view.dispatch({ effects: foldEffect.of(lineOfBox()) });
			});
		}
		box.append(head);
		if (!this.folded && this.lines !== '') {
			const text = document.createElement('div');
			text.className = 'cm-live-callout-text';
			// its blocks as the note's own: lists, to-dos to tick, headings, code, tables, formulas
			gone = calloutBody(view, text, this.lines, this.refs, (line) => {
				const at = view.state.doc.line(lineOfBox() + line + 2);
				const words = calloutLine(at.text);
				view.dispatch({ changes: { from: at.to - words.length, to: at.to, insert: toggleTodoLine(words, 0) }, userEvent: 'input' });
			});
			box.append(text);
		}
		wrap.append(box);
		return { dom: wrap, gone };
	}
	ignoreEvent() {
		return true;
	}
}

/** In Live only the marker is a widget. The title and body are real editor text, even before the first click. */
/** The button that folds or unfolds the callout whose first line [inside] is in. */
function foldToggle(view: EditorView, inside: HTMLElement, folded: boolean): HTMLButtonElement {
	const toggle = document.createElement('button');
	toggle.type = 'button';
	toggle.setAttribute('aria-label', folded ? 'Expand callout' : 'Collapse callout');
	toggle.setAttribute('aria-expanded', String(!folded));
	toggle.append(svgIcon('chevronDown', 16));
	toggle.addEventListener('mousedown', (e) => e.preventDefault());
	toggle.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		const line = view.state.doc.lineAt(view.posAtDOM(inside));
		view.dispatch({ effects: foldEffect.of(line.number - 1), selection: { anchor: line.to } });
		view.focus();
	});
	return toggle;
}

/** The fold of the callout being written, at the end of its first line: its Markdown stays as written before it. */
class CalloutFold extends WidgetType {
	constructor(readonly folded: boolean) {
		super();
	}
	eq(other: CalloutFold) {
		return other.folded === this.folded;
	}
	toDOM(view: EditorView) {
		const wrap = document.createElement('span');
		wrap.className = 'cm-callout-fold';
		wrap.append(foldToggle(view, wrap, this.folded));
		return wrap;
	}
	ignoreEvent() {
		return true;
	}
}

class CalloutMarker extends WidgetType {
	constructor(readonly kind: string, readonly placeholder: string, readonly folded: boolean | null) {
		super();
	}
	eq(other: CalloutMarker) {
		return other.kind === this.kind && other.placeholder === this.placeholder && other.folded === this.folded;
	}
	toDOM(view: EditorView) {
		const marker = document.createElement('span');
		marker.className = 'cm-callout-marker';
		marker.append(svgIcon(calloutLook(this.kind).icon, 18));
		if (this.placeholder) marker.dataset.placeholder = this.placeholder;
		const header = () => view.state.doc.lineAt(view.posAtDOM(marker));
		if (this.folded != null) marker.prepend(foldToggle(view, marker, this.folded));
		marker.addEventListener('mousedown', (e) => e.preventDefault());
		marker.addEventListener('click', () => {
			const line = header();
			const c = calloutAt(view.state, line.number - 1);
			if (c) view.dispatch({ selection: { anchor: line.from + c.titleAt } });
			view.focus();
		});
		return marker;
	}
}

export function foldedCallout(state: EditorState, c: CalloutBox) {
	return c.fold != null && (state.field(foldsField).get(c.from) ?? c.fold === '-');
}

function calloutDecorations(state: EditorState): DecorationSet {
	const boxes = state.field(calloutsField);
	if (boxes.length === 0) return Decoration.none;
	const active = activeCallout(state);
	const { refs } = state.field(blocksField);
	const doc = state.doc;
	const out: Range<Decoration>[] = [];
	for (const c of boxes) {
		const folded = foldedCallout(state, c);
		if (!writable(state)) {
			const lines: string[] = [];
			for (let n = c.from + 1; n <= c.to; n++) lines.push(calloutLine(doc.line(n + 1).text));
			const widget = new CalloutWidget(c.kind, c.title, c.fold, lines.join('\n'), folded, refs);
			out.push(Decoration.replace({ widget, block: true }).range(doc.line(c.from + 1).from, doc.line(c.to + 1).to));
			continue;
		}
		const tone = calloutLook(c.kind).tone;
		const first = doc.line(c.from + 1);
		const last = folded ? c.from : c.to;
		// the box being written is its Markdown, as written: its ">" faint and aligned down its lines, no icon (LiveLines
		// marks them); the others have their icon and title in place of "> [!KIND]", their ">" out of sight
		if (c !== active) {
			const marker = new CalloutMarker(c.kind, c.title ? '' : calloutTitle(c), c.fold ? folded : null);
			out.push(Decoration.replace({ widget: marker }).range(first.from, first.from + c.titleAt));
		} else if (c.fold) out.push(Decoration.widget({ widget: new CalloutFold(folded), side: 1 }).range(first.to));
		if (folded && c.to > c.from) out.push(hidden.range(first.to, doc.line(c.to + 1).to));
		const parts = c === active || folded ? [] : c.parts;
		for (let n = c.from; n <= last; n++) {
			const line = doc.line(n + 1);
			const part = parts.find((p) => p.from === n);
			if (part) {
				const lines: string[] = [];
				for (let i = part.from; i <= part.to; i++) lines.push(calloutLine(doc.line(i + 1).text));
				const widget = new CalloutPart(lines.join('\n'), tone, part.to === last, refs);
				out.push(Decoration.replace({ widget, block: true }).range(line.from, doc.line(part.to + 1).to));
				n = part.to;
				continue;
			}
			let cls = `cm-live-callout tone-${tone}`;
			if (c === active) cls += ' cm-live-callout-written';
			if (n === c.from) cls += ' cm-live-callout-first';
			else if (c !== active) out.push(hidden.range(line.from, line.from + quoteMarkRe.exec(line.text)![0].length));
			if (n === last) cls += ' cm-live-callout-last';
			out.push(lineOf(cls).range(line.from));
		}
	}
	return Decoration.set(out, true);
}

export const calloutDecoField = StateField.define<DecorationSet>({
	create: calloutDecorations,
	update(value, tr) {
		const again = tr.reconfigured || tr.effects.some((e) => e.is(foldEffect))
			|| activeCallout(tr.startState) !== activeCallout(tr.state);
		if (!again) {
			if (!tr.docChanged) return value;
			if (writable(tr.state) && tr.startState.field(calloutsField) === tr.state.field(calloutsField)) return value.map(tr.changes);
		}
		return calloutDecorations(tr.state);
	},
	provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))]
});

/** The title or body starts after its Markdown prefix. */
function calloutCursor(state: EditorState, head: number) {
	if (state.readOnly) return null;
	const line = state.doc.lineAt(head);
	const c = calloutAt(state, line.number - 1);
	if (!c) return null;
	const header = c.from === line.number - 1;
	const start = line.from + (header ? c.titleAt : quoteMarkRe.exec(line.text)![0].length);
	return { line, c, header, start, head };
}

export const keepCalloutCursor = EditorState.transactionFilter.of((tr) => {
	if (!tr.selection && !tr.reconfigured && !tr.effects.some((e) => e.is(focusEffect))) return tr;
	const sel = tr.state.selection.main;
	const cursor = calloutCursor(tr.state, sel.from);
	// the first line of the box being written is its Markdown, "> [!KIND]" to be changed; on the others the cursor stays
	// after the ">", seen and aligned, so that Home, Backspace and a click by the margin keep the box whole
	if (!cursor || (cursor.header && cursor.c === activeCallout(tr.state))) return tr;
	const { start, head, c, header } = cursor;
	if (!sel.empty) {
		// Shift+Home and a drag to the left margin select just the words, keeping the prefix intact.
		if (!tr.isUserEvent('select') || (sel.from === 0 && sel.to === tr.newDoc.length)) return tr;
		if (sel.from >= start || calloutAt(tr.state, tr.newDoc.lineAt(sel.to).number - 1) !== c) return tr;
		const from = Math.min(start, sel.to);
		const selection = sel.anchor < sel.head ? { anchor: from, head: sel.to } : { anchor: sel.to, head: from };
		return [tr, { selection, sequential: true }];
	}
	if (!header && foldedCallout(tr.state, c)) {
		const last = tr.newDoc.line(c.to + 1);
		const after = last.to < tr.newDoc.length && tr.startState.selection.main.head < head;
		const anchor = after ? last.to + 1 : tr.newDoc.line(c.from + 1).to;
		return [tr, { selection: { anchor }, sequential: true }];
	}
	if (head >= start) return tr;
	return [tr, { selection: { anchor: start }, sequential: true }];
});

function calloutKey(view: EditorView, key: 'Enter' | 'Backspace' | 'Delete' | 'ArrowLeft') {
	const { state } = view;
	const sel = state.selection.main;
	if (!sel.empty && key !== 'Enter') return false;
	const cursor = calloutCursor(state, sel.from);
	if (!cursor || sel.from < cursor.start || (!sel.empty && calloutAt(state, state.doc.lineAt(sel.to).number - 1) !== cursor.c)) return false;
	const { line, c, header, start, head } = cursor;
	const last = c.to === line.number - 1;
	const blank = line.text.trim() === '>';
	const change = (from: number, to: number, insert: string) => {
		view.dispatch({
			changes: { from, to, insert }, selection: { anchor: from + insert.length },
			userEvent: insert ? 'input' : 'delete', scrollIntoView: true, annotations: isolateHistory.of('full')
		});
		return true;
	};
	if (key === 'Enter') {
		// Let Markdown's list commands continue and renumber items inside the quote.
		const code = blockInside(c, line.number - 1);
		// under the fence that opens a block, or over a table; in code it is lineInCode's (indent.ts)
		if (code && line.number - 1 < code.to) return change(head, sel.to, '\n> ');
		if (sel.empty && !header && /^\s*(?:[-+*]|(?:\d+|[a-c]?[a-z])[.)])\s/.test(line.text.slice(start - line.from))) return false;
		if (last && blank) return change(line.from, line.to, '');
		if (foldedCallout(state, c)) {
			const end = state.doc.line(c.to + 1).to;
			return change(end, end, '\n');
		}
		return change(head, sel.to, '\n> ');
	}
	if (key === 'Delete') {
		if (last || head !== line.to) return false;
		if (header) return true;
		const next = state.doc.line(line.number + 1);
		return change(head, next.from + quoteMarkRe.exec(next.text)![0].length, '');
	}
	if (head !== start) return false;
	if (header) {
		if (key === 'Backspace' && line.to === start && last) return change(line.from, start, '');
		return false;
	}
	if (key === 'Backspace') {
		if (blank && last) return change(line.from, line.to, '');
		if (line.number > c.from + 2) return change(line.from - 1, start, '');
	}
	if (line.from) view.dispatch({ selection: { anchor: line.from - 1 }, scrollIntoView: true });
	return true;
}

export const calloutKeys = keymap.of((['Enter', 'Backspace', 'Delete', 'ArrowLeft'] as const).map((key) => ({
	key, run: (view) => calloutKey(view, key)
})));

export const pasteInCallout = EditorView.clipboardInputFilter.of((text, state) => {
	if (!text.includes('\n')) return text;
	const { from, to } = state.selection.main;
	const cursor = calloutCursor(state, from);
	if (!cursor || from < cursor.start || calloutAt(state, state.doc.lineAt(to).number - 1) !== cursor.c) return text;
	return text.replace(/\n(?! {0,3}>)/g, '\n> ');
});
