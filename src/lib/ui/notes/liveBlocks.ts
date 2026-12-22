import { EditorState, StateEffect, StateField, Transaction, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import type { Embed, LiveBlock } from '$lib/logic/notes/liveMarkdown';
import { createRawSnippet, mount, unmount } from 'svelte';
import NoteDiagram from './NoteDiagram.svelte';
import { drawFormula } from './math';
import { remeasure, watchSize } from './steady';
import { KeptWidget } from './keptDom';
import { TableWidget, enterTable, inCells } from './tables';
import { blockAt, blocksField, changedIn, embedOf, focusEffect, lineChanges, pastedWhole, reveal, revealChanged, writable } from './liveState';
import { activeCallout, calloutAt, calloutLine, foldedCallout } from './liveCallouts';

/* The blocks drawn whole: diagrams, formulas and tables, and how the cursor goes in them; the button that copies code. */

/** The blocks drawn whole, and the tables among them: the cursor goes in those from an end of them. */
interface Drawn {
	deco: DecorationSet;
	tables: DecorationSet;
}

/**
 * The closed diagrams, formulas and tables drawn whole. A diagram or formula shows its source under the cursor.
 * A table written by hand (the text changed there, or it was shown as written already) stays as it is written, and one
 * drawn stays drawn, the cursor going in its cells: so does one changed in them, or by another tab.
 */
export function drawn(state: EditorState, before: DecorationSet | null, tr: Transaction | null): Drawn {
	const out: Range<Decoration>[] = [];
	const tables: Range<Decoration>[] = [];
	for (const b of state.field(blocksField).blocks) {
		const d = drawnOne(state, b, before, tr);
		if (!d) continue;
		out.push(d);
		if (b.kind === 'table') tables.push(d);
	}
	return { deco: Decoration.set(out, true), tables: Decoration.set(tables) };
}

/** Block [b] drawn whole, or null when it is shown as it is written. */
function drawnOne(state: EditorState, b: LiveBlock, before: DecorationSet | null, tr: Transaction | null): Range<Decoration> | null {
	if (!b.closed || b.kind === 'code') return null;
	const active = state.field(reveal).line;
	const start = state.doc.line(b.from + 1).from;
	const end = state.doc.line(b.to + 1).to;
	const here = active != null && active <= b.to && active >= b.from;
	// written as it is, on its background; drawn in its place once the cursor leaves it
	if (here && b.kind !== 'table') return null;
	if (here && tr?.effects.some((e) => e.is(asMarkdown))) return null;
	if (here && !tr?.effects.some((e) => e.is(inCells)) && tr?.annotation(Transaction.addToHistory) !== false && !pastedWhole(tr, start, end)) {
		let was = false;
		before?.between(start, end, (f, t) => {
			if (f === start && t === end) was = true;
		});
		if (!was || (tr?.docChanged && changedIn(tr, start, end))) return null;
	}
	const e = embedOf(state, b);
	// a formula with nothing in it yet has nothing to draw
	if (b.kind === 'math' && e.source.trim() === '') return null;
	const widget = e.kind === 'table' ? new TableWidget(e.source) : new EmbedWidget(e.kind, e.source, e.info);
	return Decoration.replace({ widget, block: true }).range(start, end);
}

/**
 * What [value] draws after [tr], which left the blocks on their lines: only those it wrote in are drawn again. null
 * when the block of the cursor may change without being written in: then all of them are looked at.
 */
function drawnAgain(value: Drawn, tr: Transaction): Drawn | null {
	const lines = lineChanges(tr);
	const { blocks } = tr.state.field(blocksField);
	if (!lines || blocks !== tr.startState.field(blocksField).blocks) return null;
	const written = new Set(lines.map(({ n }) => blockAt(blocks, n)));
	const active = tr.state.field(reveal).line;
	const here = active == null ? undefined : blockAt(blocks, active);
	if (here && !written.has(here) && tr.effects.some((e) => e.is(inCells) || e.is(asMarkdown))) return null;
	let deco = value.deco.map(tr.changes);
	let tables = value.tables.map(tr.changes);
	const before = deco;
	for (const b of written) {
		if (!b) continue;
		const from = tr.state.doc.line(b.from + 1).from;
		const to = tr.state.doc.line(b.to + 1).to;
		const d = drawnOne(tr.state, b, before, tr);
		const again = { filterFrom: from, filterTo: to, filter: (f: number, t: number) => t < from || f > to };
		deco = deco.update({ ...again, add: d ? [d] : [] });
		tables = tables.update({ ...again, add: d && b.kind === 'table' ? [d] : [] });
	}
	return { deco, tables };
}

/** The table the cursor is put in shown as it is written. */
export const asMarkdown = StateEffect.define<null>();

export const drawnField = StateField.define<Drawn>({
	create: (state) => drawn(state, null, null),
	update(value, tr) {
		const focus = tr.reconfigured || tr.effects.some((e) => e.is(focusEffect));
		if (!tr.docChanged && !focus && !revealChanged(tr)) return value;
		// Moving through a locked note and ticking a box leave every fenced block intact.
		if (!focus && tr.state.readOnly && tr.startState.field(blocksField) === tr.state.field(blocksField)) {
			if (!tr.docChanged) return value;
			let inside = false;
			tr.changes.iterChangedRanges((from, to) => value.deco.between(from, to, () => { inside = true; }));
			if (!inside) return { deco: value.deco.map(tr.changes), tables: value.tables.map(tr.changes) };
		}
		return (!focus && !revealChanged(tr) && drawnAgain(value, tr)) || drawn(tr.state, value.deco.map(tr.changes), tr);
	},
	provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).tables)]
});

/** A block drawn whole: from where to where, and whether it is a table. */
interface DrawnBlock {
	from: number;
	to: number;
	table: boolean;
}

/** The block drawn whole from [start], or ending at [end]: the first found. */
function drawnBlock(state: EditorState, start: number | null, end: number | null): DrawnBlock | null {
	const at = (start ?? end)!;
	let found: DrawnBlock | null = null;
	state.field(drawnField).deco.between(at, at, (from, to, d) => {
		if (to > from && (start == null || from === start) && (end == null || to === end)) {
			found = { from, to, table: d.spec.widget instanceof TableWidget };
		}
	});
	return found;
}
export const drawnAt = (state: EditorState, start: number) => drawnBlock(state, start, null);
const drawnEndingAt = (state: EditorState, end: number) => drawnBlock(state, null, end);

/** Place the caret in the source of a diagram or formula. */
function clickInto(view: EditorView, box: HTMLElement) {
	const { state } = view;
	const line = state.doc.lineAt(view.posAtDOM(box));
	const b = state.field(blocksField).blocks.find((block) => block.from === line.number - 1);
	if (!b) return;
	const embed = embedOf(state, b);
	// In an empty block, Enter from the opening fence creates the first line.
	const anchor = embed.innerStart === embed.innerEnd && b.from !== b.to ? line.to : embed.innerEnd;
	view.dispatch({ selection: { anchor } });
	view.focus();
}

/** Copy on a code block: its code whole, a tick for a moment. */
async function copyFrom(button: HTMLElement, text: string) {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		return;
	}
	button.classList.add('done');
	button.setAttribute('aria-label', 'Copied');
	setTimeout(() => {
		button.classList.remove('done');
		button.setAttribute('aria-label', 'Copy code');
	}, 1500);
}

const COPY_ICON =
	'<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 9h10v12H9zM5 15H4V3h11v1"/></svg>';

/** Copy the current code, using the button's position even after edits above it. */
class CodeCopy extends WidgetType {
	toDOM(view: EditorView) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'cm-live-copy';
		button.setAttribute('aria-label', 'Copy code');
		button.title = 'Copy the code';
		button.innerHTML = COPY_ICON;
		button.addEventListener('mousedown', (e) => e.preventDefault());
		button.addEventListener('click', () => {
			const { state } = view;
			const line = state.doc.lineAt(view.posAtDOM(button));
			const box = calloutAt(state, line.number - 1);
			const block = (box?.blocks ?? state.field(blocksField).blocks).find((b) => b.from === line.number - 1);
			if (block?.kind !== 'code' || !block.closed) return;
			const lines: string[] = [];
			if (box) for (let n = block.from + 1; n < block.to; n++) lines.push(calloutLine(state.doc.line(n + 1).text));
			void copyFrom(button, box ? lines.join('\n') : embedOf(state, block).source);
		});
		return button;
	}
}

/**
 * The words of a line of code. CodeMirror takes how tall a line is from the first short one that is only text: one of
 * code, closer together than the others, made it forget every height it knew and guess them all again, and the page
 * leapt (with the cursor in a code block, 2,400 px). In a mark, a line isn't only text.
 */
export const codeWords = Decoration.mark({ class: 'cm-live-code-words' });

export const codeCopy = Decoration.widget({ widget: new CodeCopy(), side: -1 });

/** A diagram or a formula of its own lines drawn whole. */
class EmbedWidget extends KeptWidget {
	constructor(
		readonly kind: Embed['kind'],
		readonly source: string,
		readonly info: string
	) {
		super();
	}

	eq(o: EmbedWidget) {
		return o.kind === this.kind && o.source === this.source && o.info === this.info;
	}

	get estimatedHeight() {
		const lines = this.source.split('\n').length;
		if (this.kind === 'diagram') return 220;
		if (this.kind === 'math') return 64;
		return lines * 22 + 36;
	}

	protected make(view: EditorView) {
		const box = document.createElement('div');
		box.className = `cm-live-embed cm-live-${this.kind}`;
		box.setAttribute('role', 'button');
		box.setAttribute('aria-label', (this.kind === 'diagram' ? 'Diagram' : 'Formula') + ': edit');
		box.addEventListener('mousedown', (e) => {
			// locked, a part is only read: a click selects in it, as in any text
			if ((e.target as HTMLElement).closest('.cm-live-copy') || e.button !== 0 || !writable(view.state)) return;
			e.preventDefault();
			clickInto(view, box);
		});
		if (this.kind !== 'math') return { dom: box, gone: this.diagram(box, view) };
		const shown = document.createElement('pre');
		shown.textContent = this.source;
		box.append(shown);
		drawFormula(this.source.trim(), true, (f) => {
			shown.replaceWith(f);
			remeasure(view);
		});
		return { dom: box };
	}

	/** The preview's own (NoteDiagram): drawn in the page's colours, its code and what went wrong when it can't be, a
	 * click opening it on the whole screen while locked; written in, a click goes into its code (clickInto). */
	private diagram(box: HTMLElement, view: EditorView): () => void {
		const source = this.source;
		const children = createRawSnippet(() => ({
			render: () => '<pre class="code"><code></code></pre>',
			setup(node: Element) {
				// the note's text as text, never HTML
				node.querySelector('code')!.textContent = source;
			}
		}));
		const mounted = mount(NoteDiagram, { target: box, props: { source, children } });
		const unwatch = watchSize(view, box);
		// written in, the click is the editor's (into the code), not the picture's
		box.addEventListener(
			'click',
			(e) => {
				if (!writable(view.state)) return;
				e.stopPropagation();
				e.preventDefault();
			},
			true
		);
		return () => {
			unwatch();
			void unmount(mounted);
		};
	}

	ignoreEvent() {
		return true;
	}
}

/**
 * ↓ or ↑ to the line of a block drawn whole: the cursor goes into it, at its first or its last line, and it is written
 * out; into a table, in the cell it is over. CodeMirror alone would go over them. A line wrapped on more than one row is
 * gone through first.
 */
function enterBlock(view: EditorView, down: boolean): boolean {
	const { state } = view;
	const sel = state.selection.main;
	if (!sel.empty) return false;
	const line = state.doc.lineAt(sel.head);
	if (down ? line.number === state.doc.lines : line.number === 1) return false;
	const next = state.doc.line(line.number + (down ? 1 : -1));
	const d = down ? drawnAt(state, next.from) : drawnEndingAt(state, next.to);
	// up from under a callout that ends with a formula, a table or a picture: into it, and the callout is written out
	const box = down || d ? undefined : calloutAt(state, next.number - 1);
	const part = box && box !== activeCallout(state) && !foldedCallout(state, box) && box.parts.some((p) => p.to === next.number - 1);
	if (!d && !part) return false;
	const moved = view.moveVertically(sel, down);
	if (moved.head >= line.from && moved.head <= line.to) return false;
	if (!d) {
		view.dispatch({ selection: { anchor: next.to }, scrollIntoView: true });
		return true;
	}
	if (d.table) return enterTable(view, d.from, down ? 'first' : 'last', view.coordsAtPos(sel.head)?.left);
	view.dispatch({ selection: { anchor: down ? d.from : d.to }, scrollIntoView: true });
	return true;
}

/**
 * Backspace just after a block drawn whole, and Delete just before it, would break its fence or take it all.
 * They go into a table's last cell or its first instead, and into the source of a diagram or a formula.
 */
function blockBehind(view: EditorView): boolean {
	const { state } = view;
	const sel = state.selection.main;
	if (!sel.empty || sel.head === 0) return false;
	if (drawnEndingAt(state, sel.head)) return true;
	if (sel.head !== state.doc.lineAt(sel.head).from) return false;
	const d = drawnEndingAt(state, sel.head - 1);
	if (!d) return false;
	if (d.table) return enterTable(view, d.from, 'last');
	view.dispatch({ selection: { anchor: d.to } });
	return true;
}
function blockAhead(view: EditorView): boolean {
	const { state } = view;
	const sel = state.selection.main;
	if (!sel.empty || sel.head === state.doc.length) return false;
	if (drawnAt(state, sel.head)) return true;
	if (sel.head !== state.doc.lineAt(sel.head).to) return false;
	const d = drawnAt(state, sel.head + 1);
	if (!d) return false;
	if (d.table) return enterTable(view, d.from, 'first');
	view.dispatch({ selection: { anchor: d.from } });
	return true;
}
export const keepBlocks = keymap.of([
	{ key: 'ArrowDown', run: (view) => enterBlock(view, true) },
	{ key: 'ArrowUp', run: (view) => enterBlock(view, false) },
	// a word, or all of the line, taken with them ends at the block too
	...['', 'Shift-', 'Mod-', 'Alt-'].flatMap((mod) => [{ key: `${mod}Backspace`, run: blockBehind }, { key: `${mod}Delete`, run: blockAhead }])
]);
