import { EditorView, ViewPlugin } from '@codemirror/view';

/*
 * The lines about to come in sight are drawn before they do. The browser moves the page on its own and tells the editor
 * after: what isn't drawn by then is seen empty for a frame or two, a code block with its ground cut half way. CodeMirror
 * draws 500 px past each edge, and means to draw again when 250 are left on the side the page goes to; but over text it
 * has measured already it takes the page as still, and waits until 10 are left (6.44, `measure`: the direction is only
 * looked at when the text's height changed). Here the direction is always known, and the faster the page goes, the
 * further ahead it is drawn.
 *
 * It asks for this by the only way there is, two methods of the editor's `viewState`. They aren't part of what
 * CodeMirror promises: without them nothing changes, and tests/note-scroll.spec.ts says so.
 */

/** From where to where the text is drawn. */
interface Drawn {
	from: number;
	to: number;
}

interface Sight {
	viewportIsAppropriate(drawn: Drawn, bias?: number): boolean;
	getViewport(bias: number, target: unknown): Drawn;
	lineBlockAtHeight(height: number): { from: number; to: number; top: number; bottom: number };
	lineBlockAt(pos: number): { top: number; bottom: number };
	readonly visibleTop: number;
	readonly visibleBottom: number;
	readonly inView: boolean;
	readonly state: { doc: { length: number } };
}

/** What is left drawn past the edge the page goes to, at least: less, and more is drawn. */
const LEFT = 250;
/** And at most, however fast. */
const MOST = 1200;
/** What is drawn beyond that each time: the page goes this far before more is. */
const MORE = 500;
/** The most drawn at once, in px: a page that starts fast is drawn further ahead in a few frames, none of them long. */
const STEP = 600;
/** What stays drawn on either side while the page goes, as long as it was: one that turns back finds it. */
const KEPT = 1000;
/** When more than this is drawn past an edge, what is over [KEPT] goes. */
const OVER = 2 * KEPT;
/** What is drawn past an edge the page doesn't go to, at least. */
const ALWAYS = 10;
/** How long the page may go on before the editor hears of it, in ms: a slow computer, a busy moment. */
const LATE = 130;
/** Sooner than this after it moved, in ms, it is the editor that keeps what is read in its place, not the page that goes. */
const SAME = 4;
/** Further than this at once, in px, nobody scrolls. */
const JUMP = 3000;
/** After this long without moving, in ms, it is still. */
const STILL = 200;

/** How far ahead it is drawn: [LEFT], or as much as is gone through in [LATE] at [speed] (px a ms). */
export const aheadOf = (speed: number): number => Math.min(MOST, Math.max(LEFT, speed * LATE));

function drawAhead(sight: Sight) {
	const near = sight.viewportIsAppropriate.bind(sight);
	const draw = sight.getViewport.bind(sight);
	let top = sight.visibleTop;
	let at = 0;
	/** Down is above 0, up is below: px a ms. */
	let speed = 0;
	const moved = () => {
		const by = sight.visibleTop - top;
		if (Math.abs(by) < 0.5) return;
		const now = performance.now();
		const gone = now - at;
		if (sent || Math.abs(by) > JUMP) {
			// gone to a heading, or somewhere else at once: it doesn't go on from there. Only what is needed is drawn, for the
			// editor to put it in its place in the few turns it gives itself (6, then the page stays where it came)
			sent = false;
			speed = 0;
			top = sight.visibleTop;
			at = now;
			return;
		}
		if (gone < SAME) {
			top = sight.visibleTop;
			return;
		}
		const last = by / Math.max(8, Math.min(gone, STILL));
		// even from one frame to the next, and not that of a scroll that is over or went the other way
		speed = gone < STILL && last * speed > 0 ? (speed + last) / 2 : last;
		top = sight.visibleTop;
		at = now;
	};
	/** The editor is taking the page to a place of the text. */
	let sent = false;
	/** Whether the page is being measured (it asks with a direction). While the text changes, the lines known are the old ones. */
	let measuring = false;
	/** What is drawn now, when it was found that it isn't what should be. */
	let now: Drawn | null = null;
	/** Where the page was when more was drawn: until it goes on, that will do, and the next [STEP] is for the next frame. */
	let drewAt: number | null = null;
	const enough = (drawn: Drawn) => {
		const first = sight.lineBlockAt(drawn.from);
		const last = sight.lineBlockAt(drawn.to);
		const ahead = drewAt === sight.visibleTop ? ALWAYS : aheadOf(Math.abs(speed));
		const above = speed < 0 ? ahead : ALWAYS;
		const below = speed > 0 ? ahead : ALWAYS;
		return (
			(drawn.from <= 0 || first.top <= sight.visibleTop - above) &&
			(drawn.to >= sight.state.doc.length || last.bottom >= sight.visibleBottom + below) &&
			// by the inner edge of what is drawn last, however tall it is: without it there would still be more than is kept
			(first.bottom >= sight.visibleTop - OVER && last.top <= sight.visibleBottom + OVER)
		);
	};
	sight.viewportIsAppropriate = (drawn, bias) => {
		measuring = bias !== undefined;
		now = null;
		if (!measuring || !sight.inView) return near(drawn, bias);
		moved();
		if (enough(drawn)) return true;
		now = drawn;
		return false;
	};
	sight.getViewport = (bias, target) => {
		sent ||= target != null;
		if (!measuring || target || !sight.inView) return draw(bias, target);
		moved();
		const ahead = aheadOf(Math.abs(speed)) + MORE;
		const { visibleTop, visibleBottom } = sight;
		drewAt = visibleTop;
		let up = visibleTop - (speed < 0 ? ahead : MORE);
		let down = visibleBottom + (speed > 0 ? ahead : MORE);
		if (now && speed < 0) up = Math.max(up, Math.min(visibleTop - LEFT, sight.lineBlockAt(now.from).top - STEP));
		if (now && speed > 0) down = Math.min(down, Math.max(visibleBottom + LEFT, sight.lineBlockAt(now.to).bottom + STEP));
		let { from } = sight.lineBlockAtHeight(up);
		let { to } = sight.lineBlockAtHeight(down);
		// with what is drawn already, if it is still near: only what comes is made. Not in a page that is still: each line
		// drawn is one more to look at for each key
		if (speed !== 0 && now && now.from <= to && now.to >= from) {
			from = Math.min(from, Math.max(now.from, sight.lineBlockAtHeight(visibleTop - KEPT).from));
			to = Math.max(to, Math.min(now.to, sight.lineBlockAtHeight(visibleBottom + KEPT).to));
		}
		return { from, to };
	};
}

export const drawnAhead = ViewPlugin.define((view: EditorView) => {
	const sight = (view as unknown as { viewState?: Partial<Sight> }).viewState;
	if (sight && [sight.viewportIsAppropriate, sight.getViewport, sight.lineBlockAtHeight, sight.lineBlockAt].every((f) => typeof f === 'function')) drawAhead(sight as Sight);
	return {};
});
