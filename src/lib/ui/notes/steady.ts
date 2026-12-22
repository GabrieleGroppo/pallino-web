import { EditorView } from '@codemirror/view';

/*
 * The words being read stay where they are while what is above them turns out taller or shorter than it was thought (a
 * callout, a picture not drawn before). CodeMirror sees to it, but the page of a note scrolls outside of the editor, and
 * there it does only while the editor has the focus or has just seen a wheel or a finger over its text: in a note only
 * read, moved by its keys, its scroll bar or a wheel beside the text, the page jumped. It is told that it is scrolled.
 */

function scrolled(view: EditorView) {
	view.contentDOM.dispatchEvent(new WheelEvent('wheel'));
}

/** Run by the editor for each scroll of the page, before it measures what came in sight. */
export const steadyScroll = EditorView.domEventObservers({ scroll: (_e, view) => scrolled(view) });

/** Something drawn in the text has another size: it is measured, and what is read stays in its place. */
export function remeasure(view: EditorView) {
	scrolled(view);
	view.requestMeasure();
}

/**
 * Tells the editor when [dom], drawn in its text, changes size: a picture that comes, a caption written. Out of the page,
 * and back in it as tall as it was, it hasn't. Returns what stops it.
 */
export function watchSize(view: EditorView, dom: HTMLElement): () => void {
	let known = -1;
	const watch = new ResizeObserver(() => {
		if (!dom.isConnected) return;
		const { height } = dom.getBoundingClientRect();
		if (Math.abs(height - known) > 0.1) remeasure(view);
		known = height;
	});
	watch.observe(dom);
	return () => watch.disconnect();
}
