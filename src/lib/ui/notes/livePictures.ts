import { EditorState, StateField, Transaction, type Range } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { captionPicture, imageLineRe, pictureName, pictureWidth, resizePicture, unescapeCaption } from '$lib/logic/notes/noteImages';
import { indentWidth, itemsOver, nextItem, pictureLevel, pictureStep } from '$lib/logic/notes/pictureIndent';
import { mount, unmount } from 'svelte';
import NotePicture from './NotePicture.svelte';
import { picturesContext, type NotePictures } from './pictures';
import { remeasure, watchSize } from './steady';
import { KeptWidget } from './keptDom';
import { textOf } from './docText';
import { LIST_STEP, blocksField, focusEffect, liveHandlers, writable } from './liveState';

/* The pictures of the note, on lines of their own (NotePicture, as in the preview). */

// A DOM node can outlive several equal decorations, including while its width is being changed.
const mountedPictures = new WeakMap<HTMLElement, { setWidth(value: number): void; setCaption(value: string): void }>();

/** How wide the text was as the last picture was drawn, in px. */
let pictureColumn = 720;

class PictureWidget extends KeptWidget {
	constructor(
		readonly path: string,
		readonly caption: string,
		readonly width: number,
		/** How deep it is under the items above it. */
		readonly level: number,
		readonly editable: boolean,
		readonly selected: boolean,
		readonly pictures: NotePictures
	) {
		super();
	}
	samePicture(o: PictureWidget) {
		return o.path === this.path && o.pictures === this.pictures && o.editable === this.editable;
	}
	eq(o: PictureWidget) {
		return this.samePicture(o) && this.caption === o.caption && this.width === o.width && this.level === o.level && this.selected === o.selected;
	}
	updateDOM(at: HTMLElement, view: EditorView, previous: this) {
		if (!this.samePicture(previous)) return false;
		at.classList.toggle('selected', this.selected);
		const picture = mountedPictures.get(at);
		if (previous.width !== this.width) picture?.setWidth(this.width);
		if (previous.caption !== this.caption) picture?.setCaption(this.caption);
		this.indent(at);
		remeasure(view);
		return true;
	}
	/** What it will be tall, so that the page is as long as it is before the picture is in sight. */
	get estimatedHeight() {
		const { width, height } = this.pictures.known(pictureName(this.path)).size ?? { width: 4, height: 3 };
		const drawn = Math.min((((pictureColumn * this.width) / 100) * height) / width, 0.8 * window.innerHeight);
		return drawn + (this.caption.trim() ? 40 : 14);
	}
	/** As far in as the words of the item it is under. Padding, never a margin (see the top). */
	private indent(at: HTMLElement) {
		at.style.paddingLeft = this.level > 0 ? `${this.level * LIST_STEP}em` : '';
	}
	protected make(view: EditorView) {
		const at = document.createElement('div');
		at.className = 'cm-live-picture';
		at.contentEditable = 'false';
		at.classList.toggle('selected', this.selected);
		this.indent(at);
		pictureColumn = view.contentDOM.clientWidth || pictureColumn;
		const resize = (width: number) => {
			if (!at.isConnected || !writable(view.state)) return;
			const line = view.state.doc.lineAt(view.posAtDOM(at));
			if (imageLineRe.exec(line.text)?.[2] !== this.path) return;
			const next = resizePicture(line.text, width);
			if (next === line.text) return;
			const end = line.text.lastIndexOf(')') + 1;
			view.dispatch({
				changes: { from: line.from + end, to: line.to, insert: next.slice(end) },
				selection: { anchor: line.from, head: line.from + next.length },
				userEvent: 'input', annotations: isolateHistory.of('full')
			});
		};
		// the caption is in the text as it is written: Markdown's own "![caption](…)"
		const recaption = (caption: string) => {
			if (!at.isConnected || !writable(view.state)) return;
			const line = view.state.doc.lineAt(view.posAtDOM(at));
			const next = captionPicture(line.text, caption);
			if (imageLineRe.exec(line.text)?.[2] !== this.path || next === line.text) return;
			const from = line.text.indexOf('![') + 2;
			const end = line.text.length - from - imageLineRe.exec(line.text)![1].length;
			view.dispatch({ changes: { from: line.from + from, to: line.to - end, insert: next.slice(from, next.length - end) }, userEvent: 'input.type' });
		};
		/** Out of the caption: the picture selected, or writing going on under it. */
		const leaveCaption = (under: boolean) => {
			if (!at.isConnected) return;
			const line = view.state.doc.lineAt(view.posAtDOM(at));
			view.dispatch({ selection: { anchor: line.from, head: line.to } });
			view.focus();
			if (under) pictureKey(view, 'Enter');
		};
		const mounted = mount(NotePicture, {
			target: at,
			props: {
				path: this.path, caption: this.caption, width: this.width,
				...(this.editable ? { resize, recaption, leaveCaption } : {})
			},
			context: picturesContext(this.pictures)
		});
		mountedPictures.set(at, mounted);
		// its height comes with the picture, and changes with its caption
		const unwatch = watchSize(view, at);
		at.addEventListener('mousedown', (e) => {
			if (e.button !== 0 || !writable(view.state)) return;
			// the caption is a field of its own
			if ((e.target as HTMLElement).closest('textarea, button')) return e.stopPropagation();
			// Keep the editor's focus and prevent a double click selecting the hidden path.
			e.preventDefault();
			e.stopPropagation();
			view.focus();
		});
		at.addEventListener('click', (e) => {
			if (!writable(view.state) || (e.target as HTMLElement).closest('[role=slider], textarea, button')) return;
			const line = view.state.doc.lineAt(view.posAtDOM(at));
			const anchor = e.shiftKey ? view.state.selection.main.anchor : line.from;
			view.dispatch({ selection: { anchor, head: anchor > line.to ? line.from : line.to }, userEvent: 'select.pointer' });
			view.focus();
		});
		return {
			dom: at,
			gone: () => {
				unwatch();
				void unmount(mounted);
			}
		};
	}
	ignoreEvent() {
		return true;
	}
}

interface Pictures {
	/** The lines (from 0) that are a picture, with its path and caption, and how deep it is under the items above. */
	lines: { n: number; path: string; caption: string; width: number; level: number; indented: boolean }[];
	deco: DecorationSet;
}

function picturesChanged(tr: Transaction): boolean {
	if (tr.startState.field(blocksField) !== tr.state.field(blocksField)) return true;
	let changed = false;
	tr.changes.iterChangedRanges((from, _to, next) => {
		if (tr.startState.doc.lineAt(from).text.includes('](img/') || tr.newDoc.lineAt(next).text.includes('](img/')) changed = true;
	});
	return changed;
}

function pictureLines(state: EditorState): Pictures['lines'] {
	if (!state.facet(liveHandlers)?.pictures) return [];
	const text = textOf(state.doc);
	const out: Pictures['lines'] = [];
	let last = -1;
	for (let i = text.indexOf('](img/'); i >= 0; i = text.indexOf('](img/', i + 1)) {
		const line = state.doc.lineAt(i);
		if (line.number === last) continue;
		last = line.number;
		if (state.field(blocksField).blocks.some(b => b.from < line.number && line.number <= b.to + 1)) continue;
		const m = imageLineRe.exec(line.text);
		if (!m) continue;
		const far = indentWidth(line.text);
		const level = far > 0 ? pictureLevel(itemsOver((n) => state.doc.line(n + 1).text, line.number - 1).map((x) => x.width), far) : 0;
		out.push({ n: line.number - 1, path: m[2], caption: unescapeCaption(m[1]), width: pictureWidth(Number(m[3])), level, indented: far > 0 });
	}
	return out;
}

function pictureDecorations(state: EditorState, lines: Pictures['lines']): DecorationSet {
	const pictures = state.facet(liveHandlers)?.pictures;
	if (!pictures || lines.length === 0) return Decoration.none;
	const sel = state.selection.main;
	const out: Range<Decoration>[] = [];
	for (const p of lines) {
		const line = state.doc.line(p.n + 1);
		const selected = writable(state) && sel.from < line.to && sel.to > line.from;
		out.push(Decoration.replace({ widget: new PictureWidget(p.path, p.caption, p.width, p.level, writable(state), selected, pictures), block: true }).range(line.from, line.to));
	}
	return Decoration.set(out);
}

export const picturesField = StateField.define<Pictures>({
	create(state) {
		const lines = pictureLines(state);
		return { lines, deco: pictureDecorations(state, lines) };
	},
	update(value, tr) {
		if (!tr.docChanged && !tr.reconfigured && !tr.selection) return value;
		// one under an item moves with the items above it
		const again = tr.reconfigured || (tr.docChanged && (picturesChanged(tr) || value.lines.some((p) => p.indented)));
		const lines = again ? pictureLines(tr.state) : value.lines;
		return { lines, deco: pictureDecorations(tr.state, lines) };
	},
	provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).deco)]
});

/** Picture lines are a single selectable object in Live, including the optional width comment. */
function pictureAt(state: EditorState, number: number) {
	if (number < 1 || number > state.doc.lines) return null;
	const line = state.doc.line(number);
	let found = false;
	state.field(picturesField).deco.between(line.from, line.to, (a, b) => { if (a === line.from && b === line.to) found = true; });
	return found ? line : null;
}

export function isPictureSelection(state: EditorState) {
	const sel = state.selection.main;
	if (sel.empty || !state.field(picturesField, false)?.lines.length) return false;
	const line = state.doc.lineAt(sel.from);
	return line.from === sel.from && line.to === sel.to && pictureAt(state, line.number) != null;
}

export const selectPicture = EditorState.transactionFilter.of((tr) => {
	if (!tr.selection && !tr.reconfigured && !tr.effects.some((e) => e.is(focusEffect))) return tr;
	const state = tr.state;
	const sel = state.selection.main;
	if (state.readOnly || !sel.empty || !state.field(picturesField, false)?.lines.length) return tr;
	const picture = pictureAt(state, state.doc.lineAt(sel.head).number);
	if (!picture) return tr;
	return [tr, { selection: { anchor: picture.from, head: picture.to }, sequential: true }];
});

function pictureKey(view: EditorView, key: string) {
	const { state } = view;
	if (state.readOnly || !state.field(picturesField, false)?.lines.length) return false;
	const sel = state.selection.main;
	const line = state.doc.lineAt(sel.from);
	const backwards = key === 'Backspace' || key === 'ArrowLeft' || key === 'ArrowUp';
	const next = line.number + (backwards ? -1 : 1);
	const adjacent = pictureAt(state, next);
	if (sel.empty) {
		if (!adjacent || key === 'Enter') return false;
		if (key === 'ArrowUp' || key === 'ArrowDown') {
			if (state.doc.lineAt(view.moveVertically(sel, !backwards).head).number === line.number) return false;
		} else if (sel.head !== (backwards ? line.from : line.to)) return false;
		// At a boundary the first Backspace or Delete only selects the picture.
		view.dispatch({ selection: { anchor: adjacent.from, head: adjacent.to }, scrollIntoView: true });
		return true;
	}
	if (!isPictureSelection(state)) return false;
	if (key === 'Delete' || key === 'Backspace') {
		const to = Math.min(line.to + 1, state.doc.length);
		view.dispatch({
			changes: { from: line.from, to }, selection: { anchor: line.from },
			userEvent: 'delete', annotations: isolateHistory.of('full'), scrollIntoView: true
		});
	} else if (key === 'Enter' && indentWidth(line.text) > 0 && overPicture(state, line.number - 1)) {
		// under an item: the next one, as from the end of its words
		const insert = `\n${nextItem(overPicture(state, line.number - 1)!)}`;
		view.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, userEvent: 'input', scrollIntoView: true });
	} else if (key === 'Enter') {
		const blank = line.number < state.doc.lines && !state.doc.line(line.number + 1).length;
		view.dispatch({
			changes: blank ? undefined : { from: line.to, insert: '\n' },
			selection: { anchor: line.to + 1 }, userEvent: 'input', scrollIntoView: true
		});
	} else if (next >= 1 && next <= state.doc.lines) {
		const other = state.doc.line(next);
		view.dispatch({ selection: { anchor: backwards ? other.to : other.from }, scrollIntoView: true });
	}
	return true;
}

/** The line of the item picture line [at] (from 0) is under, if any. */
function overPicture(state: EditorState, at: number): string | null {
	const line = (n: number) => state.doc.line(n + 1).text;
	const items = itemsOver(line, at);
	const level = pictureLevel(items.map((i) => i.width), indentWidth(line(at)));
	return items.length > 0 && level > 0 ? line(items[level - 1].line) : null;
}

/** The picture selected goes under the item above it, a level at a time ([more]), or back out. Always true on a picture. */
export function indentPicture(view: EditorView, more: boolean): boolean {
	const { state } = view;
	if (state.readOnly || !isPictureSelection(state)) return false;
	const line = state.doc.lineAt(state.selection.main.from);
	const indent = pictureStep((n) => state.doc.line(n + 1).text, line.number - 1, more);
	if (indent == null) return true;
	const own = /^[ \t]*/.exec(line.text)![0].length;
	view.dispatch({
		changes: { from: line.from, to: line.from + own, insert: indent },
		selection: { anchor: line.from, head: line.to - own + indent.length },
		userEvent: 'input', annotations: isolateHistory.of('full'), scrollIntoView: true
	});
	return true;
}

export const pictureKeys = keymap.of([
	...['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Backspace', 'Delete', 'Enter'].map((key) => ({
		key, run: (view: EditorView) => pictureKey(view, key)
	})),
	{ key: 'Tab', run: (view) => indentPicture(view, true), shift: (view) => indentPicture(view, false) }
]);
