import { EditorState, Facet, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { blockEmbed, keepsBlocks, liveBlocks, type Embed, type LiveBlock } from '$lib/logic/notes/liveMarkdown';
import { noteReferences } from '$lib/logic/notes/markdownBlocks';
import { imageLineRe } from '$lib/logic/notes/noteImages';
import type { NoteList } from '$lib/logic/notes/noteLists';
import type { NotePictures } from './pictures';
import type { NoteTaskActions } from './noteTasks.svelte';
import { NO_REFERENCES, type References } from '$lib/logic/notes/markdownInline';
import { pickedBlock } from './blockPick';
import { textOf } from './docText';

/*
 * What the parts of Live share (live.ts): what it asks the page for, whether the editor has the focus, the line
 * whose marks are shown, and the blocks of the whole text.
 */

/** What Live asks the note's page for. */
export interface LiveHandlers {
	/** Opens the list in its panel. */
	list?(list: NoteList): void;
	/** The tasks of the note's blocks ("[[ts:<id>|Title]]"), drawn as the tasks themselves; without, their lines as written. */
	tasks?: NoteTaskActions;
	/** The note's pictures ("![caption](img/….webp)" on a line of its own), drawn as they are; without, as written. */
	pictures?: NotePictures | null;
}

export const liveHandlers = Facet.define<LiveHandlers, LiveHandlers | null>({ combine: (v) => v[0] ?? null });

// ---- whether the editor has the focus: only then has a line the cursor ----

export const focusEffect = StateEffect.define<boolean>();
export const focusField = StateField.define<boolean>({
	create: () => false,
	update(v, tr) {
		for (const e of tr.effects) if (e.is(focusEffect)) v = e.value;
		return v;
	}
});

/** Whether the text can be written in: locked, it is only read. */
export const writable = (state: EditorState) => state.facet(EditorView.editable);

// Keep the layout fixed from mouse down to mouse up, including a drag released outside the editor.
// Revealing Markdown in the middle of a selection moved the words under the pointer.
const pointerEffect = StateEffect.define<boolean>();
// words dragged elsewhere end with a drop or "dragend", and no "mouseup"
const ENDS = ['mouseup', 'dragend', 'drop', 'blur', 'keydown'] as const;
export const selecting = ViewPlugin.fromClass(class {
	private down = false;
	private gone = false;
	constructor(readonly view: EditorView) {
		// Live chosen while writing: the focus was there before it was looked at
		queueMicrotask(() => this.wake());
	}
	start() {
		this.stop();
		this.down = true;
		const win = this.view.dom.ownerDocument.defaultView!;
		for (const type of ENDS) win.addEventListener(type, this.finish, true);
		win.addEventListener('mousemove', this.moved, true);
		this.view.dispatch({ effects: pointerEffect.of(true) });
	}
	finish = (e?: Event) => {
		// the window's own blur: that of what had the focus until this press comes here too, as the drag begins
		if (!this.down || (e?.type === 'blur' && e.target !== this.view.dom.ownerDocument.defaultView)) return;
		this.stop();
		this.view.dispatch({ effects: pointerEffect.of(false) });
	};
	// the button let go where nothing said so
	private moved = (e: MouseEvent) => {
		if (!(e.buttons & 1)) this.finish();
	};
	/**
	 * The marks follow the cursor whenever the editor has the focus, whatever was missed. Never as a key goes down: a line
	 * drawn again while Firefox writes in it loses the space typed at its end.
	 */
	wake() {
		if (!this.gone && this.view.hasFocus && !this.view.state.field(focusField, false)) this.view.dispatch({ effects: focusEffect.of(true) });
	}
	// a focus lost and found again at once (a double click beside the text) may be told as lost only
	update(u: ViewUpdate) {
		if (u.view.hasFocus && !u.state.field(focusField, false)) queueMicrotask(() => this.wake());
	}
	private stop() {
		this.down = false;
		const win = this.view.dom.ownerDocument.defaultView;
		for (const type of ENDS) win?.removeEventListener(type, this.finish, true);
		win?.removeEventListener('mousemove', this.moved, true);
	}
	destroy() {
		this.gone = true;
		this.stop();
	}
}, {
	eventHandlers: {
		mousedown(e, view) {
			if (e.button === 0 && writable(view.state) && view.contentDOM.contains(e.target as Node)) this.start();
		}
	}
});

export const reveal = StateField.define<{ held: boolean; line: number | null }>({
	create: () => ({ held: false, line: null }),
	update(previous, tr) {
		let held = previous.held;
		for (const e of tr.effects) if (e.is(pointerEffect)) held = e.value;
		const state = tr.state;
		const sel = state.selection.main;
		let line = previous.line;
		// a block selected as a whole stays drawn
		if (!writable(state) || !state.field(focusField) || state.field(pickedBlock, false)) line = null;
		else if (tr.docChanged || (!held && sel.empty)) line = state.doc.lineAt(sel.head).number - 1;
		else if (!held) {
			// words selected in one paragraph show its marks; a selection of more leaves the lines as they are, and a
			// picture stays drawn
			const first = state.doc.lineAt(sel.from);
			if (sel.to <= Math.min(first.to + 1, state.doc.length) && !imageLineRe.test(first.text)) line = first.number - 1;
		}
		return held === previous.held && line === previous.line ? previous : { held, line };
	}
});

export function revealChanged(tr: Transaction) {
	return tr.reconfigured || tr.startState.field(reveal).line !== tr.state.field(reveal).line;
}

// ---- the blocks, in the whole text ----

interface Blocks {
	blocks: LiveBlock[];
	refs: References;
}

function readBlocks(state: EditorState): Blocks {
	const text = textOf(state.doc);
	return { blocks: liveBlocks(text.split('\n')), refs: text.includes(']:') ? noteReferences(text) : NO_REFERENCES };
}

/** A line written in: which one (from 0), what it was and what it is. */
interface LineChange {
	n: number;
	before: string;
	after: string;
}

const lineChangesOf = new WeakMap<Transaction, LineChange[] | null>();

/**
 * The lines [tr] writes in, when it leaves every line where it is, as most keys do: what is drawn elsewhere stays, and
 * a long note isn't read again at each key. null when a line comes or goes.
 */
export function lineChanges(tr: Transaction): LineChange[] | null {
	let out = lineChangesOf.get(tr);
	if (out === undefined) {
		const found: LineChange[] = [];
		const { doc } = tr.startState;
		let kept = doc.lines === tr.newDoc.lines;
		if (kept) tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
			if (!kept) return;
			const was = doc.lineAt(fromA);
			if (toA > was.to || inserted.lines > 1) kept = false;
			else found.push({ n: was.number - 1, before: was.text, after: tr.newDoc.lineAt(fromB).text });
		});
		lineChangesOf.set(tr, (out = kept ? found : null));
	}
	return out;
}

/** The block line [n] (from 0) is in, if any. */
export function blockAt(blocks: LiveBlock[], n: number): LiveBlock | undefined {
	let lo = 0, hi = blocks.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (blocks[mid].to < n) lo = mid + 1;
		else hi = mid;
	}
	return blocks[lo]?.from <= n ? blocks[lo] : undefined;
}

/** Whether [tr] can have changed the blocks, or the links the note defines. */
function structural(tr: Transaction, { blocks }: Blocks): boolean {
	const lines = lineChanges(tr);
	return !lines || lines.some(({ n, before, after }) => {
		const b = blockAt(blocks, n);
		return !keepsBlocks(before, after, b?.kind === 'table' && n > b.from + 1);
	});
}

export const blocksField = StateField.define<Blocks>({
	create: readBlocks,
	update: (v, tr) => (tr.docChanged && structural(tr, v) ? readBlocks(tr.state) : v)
});

/**
 * Block [b] as an embed. Only its own lines are read (blockEmbed reads nothing else), their places moved back to the
 * whole text's: reading the text from its start for each block made a note of many blocks quadratic (900 ms to open
 * a note of 150 KB with the CPU 4× slower).
 */
export function embedOf(state: EditorState, b: LiveBlock): Embed {
	const doc = state.doc;
	const base = doc.line(b.from + 1).from;
	const e = blockEmbed(
		doc.sliceString(base, doc.line(b.to + 1).to),
		b,
		(n) => doc.line(n + 1).from - base,
		(n) => doc.line(n + 1).to - base
	);
	return { ...e, start: e.start + base, end: e.end + base, innerStart: e.innerStart + base, innerEnd: e.innerEnd + base };
}

/** Whether [tr] changed the text between [from] and [to] (places after it). */
export function changedIn(tr: Transaction, from: number, to: number): boolean {
	let hit = false;
	tr.changes.iterChangedRanges((_fa, _ta, fb, tb) => {
		if (fb <= to && tb >= from) hit = true;
	});
	return hit;
}

/** Whether [tr] pasted all that is between [from] and [to] (places after it): a table copied from elsewhere, say. */
export function pastedWhole(tr: Transaction | null, from: number, to: number): boolean {
	if (!tr?.isUserEvent('input.paste')) return false;
	let whole = false;
	tr.changes.iterChangedRanges((_fa, _ta, fb, tb) => {
		if (fb <= from && tb >= to) whole = true;
	});
	return whole;
}

/** How far in a level of a list is, in em: the picture under an item too. */
export const LIST_STEP = 1.5;

const lines = new Map<string, Decoration>();
export const lineOf = (cls: string) => {
	let d = lines.get(cls);
	if (!d) lines.set(cls, (d = Decoration.line({ class: cls })));
	return d;
};
export const hidden = Decoration.replace({});
