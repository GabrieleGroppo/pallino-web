import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { letterLineRe } from '$lib/logic/notes/letteredLists';
import { hasListTools, isDoneLastLine, isItemLine, noteLists, type NoteList } from '$lib/logic/notes/noteLists';
import { textOf } from './docText';
import { blocksField, focusEffect, liveHandlers, reveal, revealChanged, writable } from './liveState';

/* The lists of the note: those in sight, for their panel, and the line that keeps the ticked last, out of sight. */

/**
 * The line that keeps a list's ticked at the bottom (DONE_LAST) is out of sight, with its line break: the list's
 * button says it (LiveMarkdown.kt). On the cursor's line, it is as written. The cursor goes over it in one step, and
 * Backspace or Delete beside it takes it with the line break, the two lines seen joining.
 */
function hiddenLines(state: EditorState): DecorationSet {
	const text = textOf(state.doc);
	if (!/done-last/i.test(text)) return Decoration.none;
	const open = state.field(reveal).line;
	const { blocks } = state.field(blocksField);
	const out: Range<Decoration>[] = [];
	const doc = state.doc;
	for (let n = 1; n < doc.lines; n++) {
		const line = doc.line(n);
		if (!line.text.includes('<!--') || !isDoneLastLine(line.text)) continue;
		const i = n - 1;
		if (i === open) continue;
		if (blocks.some((b) => b.from <= i && b.to >= i)) continue;
		if (!isItemLine(doc.line(n + 1).text)) continue;
		out.push(Decoration.replace({}).range(line.from, line.to + 1));
	}
	return Decoration.set(out);
}

export const hiddenField = StateField.define<DecorationSet>({
	create: hiddenLines,
	update(value, tr) {
		const focus = tr.reconfigured || tr.effects.some((e) => e.is(focusEffect));
		if (!tr.docChanged && !focus && !revealChanged(tr)) return value;
		return hiddenLines(tr.state);
	},
	provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))]
});

const LONG_NOTE = 16_000;

/** A blank line ends a list. Read the visible paragraphs in full so a list crossing the viewport
 * keeps its original offsets in the note, even when it has a done-last marker. */
function listsInView(view: EditorView): NoteList[] {
	const { state, viewport } = view;
	const doc = state.doc;
	if (doc.length < LONG_NOTE) return noteLists(textOf(doc));
	let first = doc.lineAt(viewport.from).number;
	let last = doc.lineAt(viewport.to).number;
	if (!doc.sliceString(doc.line(first).from, doc.line(last).to).split('\n').some((l) => isItemLine(l) || letterLineRe.test(l))) return [];
	while (first > 1 && doc.line(first - 1).text.trim()) first--;
	while (last < doc.lines && doc.line(last + 1).text.trim()) last++;
	// A blank line in a code example isn't a boundary. Include its opening and closing fences.
	for (const b of state.field(blocksField).blocks) {
		if (b.from + 1 > last) break;
		if (b.to + 1 < first) continue;
		first = Math.min(first, b.from + 1);
		last = Math.max(last, b.to + 1);
	}
	const offset = doc.line(first).from;
	return noteLists(doc.sliceString(offset, doc.line(last).to)).map((list) => ({
		start: offset + list.start,
		end: offset + list.end,
		firstLine: first - 1 + list.firstLine,
		markStart: list.markStart == null ? null : offset + list.markStart,
		items: list.items.map((item) => ({ ...item, line: first - 1 + item.line }))
	}));
}

export const listPlugin = ViewPlugin.fromClass(class {
	lists: NoteList[];

	constructor(view: EditorView) {
		this.lists = listsInView(view);
	}

	update(u: ViewUpdate) {
		if (u.docChanged || (u.viewportChanged && u.state.doc.length >= LONG_NOTE)) this.lists = listsInView(u.view);
	}
});

/** The list at the start of the selection, when the note can open its list panel. */
export function editableList(view: EditorView): NoteList | undefined {
	if (!writable(view.state) || !view.state.facet(liveHandlers)?.list) return;
	const line = view.state.doc.lineAt(view.state.selection.main.from).number - 1;
	return view.plugin(listPlugin)?.lists.find((list) => hasListTools(list) && list.items.some((item) => item.line === line));
}
