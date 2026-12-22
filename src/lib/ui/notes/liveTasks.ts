import { EditorState, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { TASK_REF_OPEN, caretOffTaskLines, refsAsTodosIn, taskRefs } from '$lib/logic/notes/noteTaskRefs';
import type { TaskId } from '$lib/data/ids';
import { mount, unmount } from 'svelte';
import NoteTaskBlock from './NoteTaskBlock.svelte';
import type { NoteTaskActions } from './noteTasks.svelte';
import { KeptWidget } from './keptDom';
import { textOf } from './docText';
import { blocksField, lineChanges, liveHandlers } from './liveState';

/* The tasks in the note, as blocks (NoteTaskRefs.kt, LiveEmbeds.kt). */

/** A task's line, drawn as the task (NoteTaskBlock). */
class TaskBlockWidget extends KeptWidget {
	constructor(
		readonly id: TaskId,
		readonly kept: string,
		readonly actions: NoteTaskActions
	) {
		super();
	}
	eq(o: TaskBlockWidget) {
		return o.id === this.id && o.kept === this.kept && o.actions === this.actions;
	}
	protected make() {
		const dom = document.createElement('div');
		dom.className = 'cm-live-task';
		const mounted = mount(NoteTaskBlock, { target: dom, props: { id: this.id, kept: this.kept, actions: this.actions } });
		return { dom, gone: () => void unmount(mounted) };
	}
	ignoreEvent() {
		return true;
	}
}

/** The task lines of the text, out of code and tables: drawn whole, whatever the cursor does (it never stops on one). */
function taskBlocks(state: EditorState): DecorationSet {
	const actions = state.facet(liveHandlers)?.tasks;
	const text = textOf(state.doc);
	if (!actions || !text.includes(TASK_REF_OPEN)) return Decoration.none;
	const doc = state.doc;
	return Decoration.set(
		taskRefs(text).map((r) => {
			const line = doc.line(r.line + 1);
			return Decoration.replace({ widget: new TaskBlockWidget(r.id, r.title, actions), block: true }).range(line.from, line.to);
		})
	);
}

export const taskField = StateField.define<DecorationSet>({
	create: taskBlocks,
	update(value, tr) {
		if (!tr.docChanged) return value;
		const same = tr.startState.field(blocksField) === tr.state.field(blocksField)
			&& lineChanges(tr)?.every(({ before, after }) => !before.includes(TASK_REF_OPEN) && !after.includes(TASK_REF_OPEN));
		return same ? value.map(tr.changes) : taskBlocks(tr.state);
	},
	provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))]
});

/** Whether line [n] (from 1) of [state] is a task's, drawn whole. */
function taskLineAt(state: EditorState, n: number): boolean {
	if (n < 1 || n > state.doc.lines) return false;
	const line = state.doc.line(n);
	let found = false;
	state.field(taskField).between(line.from, line.to, (f, t) => {
		if (f === line.from && t === line.to) found = true;
	});
	return found;
}

/**
 * The cursor never stops on a task's line, which has nothing written in it (caretOffTaskLines): it goes to the end of
 * the line over it or to the start of the line under it, a new one when the text ends there.
 */
export const caretOffTasks = EditorState.transactionFilter.of((tr) => {
	if (tr.startState.readOnly || (!tr.selection && !tr.docChanged)) return tr;
	const state = tr.state;
	const sel = state.selection.main;
	if (!sel.empty || state.field(taskField, false) == null) return tr;
	const line = state.doc.lineAt(sel.head);
	if (!taskLineAt(state, line.number)) return tr;
	const off = caretOffTaskLines(textOf(state.doc), sel.head);
	if (!off) return tr;
	const [text, at] = off;
	const grown = text.length > state.doc.length;
	return [tr, { changes: grown ? { from: state.doc.length, insert: '\n' } : undefined, selection: { anchor: at }, sequential: true }];
});

/** Backspace at the start of the line under a task, or Delete at the end of the one over it: the block goes, the task staying. */
export const taskKeys = keymap.of([
	{
		key: 'Backspace',
		run(view) {
			const { state } = view;
			const sel = state.selection.main;
			if (state.readOnly || !sel.empty) return false;
			const line = state.doc.lineAt(sel.head);
			if (sel.head !== line.from || !taskLineAt(state, line.number - 1)) return false;
			const above = state.doc.line(line.number - 1);
			view.dispatch({ changes: { from: above.from, to: line.from }, selection: { anchor: above.from }, userEvent: 'delete' });
			return true;
		}
	},
	{
		key: 'Delete',
		run(view) {
			const { state } = view;
			const sel = state.selection.main;
			if (state.readOnly || !sel.empty) return false;
			const line = state.doc.lineAt(sel.head);
			if (sel.head !== line.to || !taskLineAt(state, line.number + 1)) return false;
			const below = state.doc.line(line.number + 1);
			view.dispatch({ changes: { from: line.to, to: below.to }, userEvent: 'delete' });
			return true;
		}
	}
]);

/** What is copied of a note is the to-do its tasks stand for, "- [ ] Title": for other apps (refsAsTodosIn). */
export const copyTasksAsTodos = EditorView.clipboardOutputFilter.of((text, state) => {
	const actions = state.facet(liveHandlers)?.tasks;
	return refsAsTodosIn(text, (id) => actions?.task(id)?.done);
});
