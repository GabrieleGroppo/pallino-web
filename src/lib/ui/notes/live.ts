import { Prec, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { languages } from './codeLook';
import { putAway } from './keptDom';
import { tables } from './tables';
import { blocksField, focusEffect, focusField, type LiveHandlers, liveHandlers, reveal, selecting, writable } from './liveState';
import { caretOffTasks, copyTasksAsTodos, taskField, taskKeys } from './liveTasks';
import { calloutDecoField, calloutKeys, calloutsField, foldsField, keepCalloutCursor, pasteInCallout } from './liveCallouts';
import { isPictureSelection, pictureKeys, picturesField, selectPicture } from './livePictures';
import { asMarkdown, drawnField, keepBlocks } from './liveBlocks';
import { hiddenField, listPlugin } from './liveLists';
import { livePlugin } from './liveLines';
import { theme } from './liveTheme';

/*
 * Live (ui/notes/LiveMarkdownLook.kt, LiveEmbeds.kt): the note drawn as it is written, in CodeMirror's decorations.
 * The text stays the one written; what LiveMarkdown says a line holds is drawn over it: its marks out of sight (faint
 * on the lines with the cursor, while the editor has the focus), a bullet's "•", a to-do's box to tick, a quote's bar,
 * a rule's line. Code blocks keep their editor lines and typography even while locked. Diagrams and formulas are
 * drawn whole until the cursor enters them, and a formula of its own lines is also drawn beneath its source.
 * Tables are drawn whole and written in their cells (tables.ts); one written by hand stays as it is written until the
 * cursor leaves it.
 *
 * Each thing drawn has its module, which this one puts together: liveLines.ts what is in a line, liveBlocks.ts the
 * diagrams, formulas and code, liveCallouts.ts, livePictures.ts, liveTasks.ts, liveLists.ts, and liveTheme.ts how they
 * look; liveState.ts has what they share.
 *
 * Locked (EditorView.editable false) it is the note's only view to read: no line shows its marks, whatever the
 * selection; a click opens a link, ticks a to-do, folds a callout, and changes nothing else.
 *
 * Only the lines in sight are decorated, so a note of 150 KB types as a short one; the blocks are found in the whole
 * text, once for each change. What is drawn on lines of its own has no margin, only padding: CodeMirror measures a
 * block by its box, and a margin would put each click under it on a line further down.
 */

// ---- links: a click opens one locked, Ctrl or ⌘ and a click while writing (the preview's, in a new tab) ----

const openLinks = EditorView.domEventHandlers({
	click(e, view) {
		if (e.button !== 0) return false;
		const a = (e.target as HTMLElement | null)?.closest?.('[data-href]');
		if (!a || !view.contentDOM.contains(a)) return false;
		if (writable(view.state) && !(e.ctrlKey || e.metaKey)) {
			// A normal click in the editor places the caret. The anchor otherwise navigates too.
			e.preventDefault();
			return true;
		}
		// words being selected over the link aren't a click on it
		const sel = window.getSelection();
		if (!writable(view.state) && sel && !sel.isCollapsed) return false;
		e.preventDefault();
		window.open(a.getAttribute('data-href')!, '_blank', 'noopener,noreferrer');
		return true;
	}
});

/** Live, with what it asks the page for. */
export function live(handlers: LiveHandlers, menuOpen?: () => boolean): Extension {
	return [
		liveHandlers.of(handlers),
		putAway,
		focusField,
		// The text menu temporarily takes keyboard focus. Keep its selection and Markdown in place.
		EditorView.focusChangeEffect.of((_state, focusing) => focusEffect.of(focusing || !!menuOpen?.())),
		selecting,
		reveal,
		blocksField,
		drawnField,
		tables({
			tables: (state) => state.field(drawnField).tables,
			held: (state) => state.field(reveal).held,
			asText(view, pos) {
				view.focus();
				view.dispatch({ selection: { anchor: pos }, effects: [focusEffect.of(true), asMarkdown.of(null)], scrollIntoView: true });
			}
		}),
		hiddenField,
		...(handlers.tasks ? [taskField, caretOffTasks, Prec.high(taskKeys), copyTasksAsTodos] : []),
		calloutsField,
		foldsField,
		calloutDecoField,
		keepCalloutCursor,
		Prec.high(calloutKeys),
		pasteInCallout,
		picturesField,
		selectPicture,
		EditorView.editorAttributes.compute([picturesField, 'selection'], (state) => ({
			class: isPictureSelection(state) ? 'cm-picture-selected' : ''
		})),
		Prec.high(pictureKeys),
		openLinks,
		livePlugin,
		languages,
		...(handlers.list ? [listPlugin] : []),
		keepBlocks,
		theme
	];
}
