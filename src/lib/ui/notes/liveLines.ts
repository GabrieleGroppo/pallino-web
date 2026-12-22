import type { Line, Range, Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { liveLine, type LiveBlock, type LiveLine } from '$lib/logic/notes/liveMarkdown';
import { bulletLineRe, headingLineRe, numberedLineRe } from '$lib/logic/notes/markdownBlocks';
import { imageLineRe } from '$lib/logic/notes/noteImages';
import { isLettered, letterLineRe } from '$lib/logic/notes/letteredLists';
import { indentWidth } from '$lib/logic/notes/pictureIndent';
import { isDoneLast, noteLists, tickedTodo } from '$lib/logic/notes/noteLists';
import { inlinePlainText } from '$lib/logic/notes/markdownInline';
import { colourCode, languageCame } from './codeLook';
import { hasLanguage } from './codeLanguages';
import { drawFormula } from './math';
import { textOf } from './docText';
import { hidden, lineOf, LIST_STEP, blocksField, focusEffect, reveal, revealChanged, writable } from './liveState';
import { activeCallout, blockInside, calloutAt, calloutLine, foldEffect, quoteMarkRe } from './liveCallouts';
import { codeCopy, codeWords, drawnAt } from './liveBlocks';
import { listPlugin } from './liveLists';

/* What is drawn in a line: its marks, a bullet, a box to tick, a quote's bar, a formula among words. */

class BulletWidget extends WidgetType {
	constructor(
		readonly dot: boolean = false,
		readonly hollow: boolean = false
	) {
		super();
	}
	eq(o: BulletWidget) {
		return o.dot === this.dot && o.hollow === this.hollow;
	}
	toDOM() {
		const s = document.createElement('span');
		if (this.dot) s.className = 'cm-live-dot' + (this.hollow ? ' hollow' : '');
		else {
			s.className = 'cm-live-bullet';
			s.textContent = '•';
		}
		return s;
	}
	ignoreEvent() {
		return false;
	}
}
const bullet = Decoration.replace({ widget: new BulletWidget() });
const bullets = [false, true].map((hollow) => Decoration.replace({ widget: new BulletWidget(true, hollow) }));

/** A to-do's box, over its "- [ ]", called by its words: a click ticks it. */
class BoxWidget extends WidgetType {
	constructor(
		readonly done: boolean,
		readonly words: string
	) {
		super();
	}
	eq(o: BoxWidget) {
		return o.done === this.done && o.words === this.words;
	}
	toDOM(view: EditorView) {
		const box = document.createElement('span');
		box.className = 'cm-live-box' + (this.done ? ' done' : '');
		box.setAttribute('role', 'checkbox');
		box.setAttribute('aria-checked', String(this.done));
		box.setAttribute('aria-label', this.words || (this.done ? 'Done' : 'To do'));
		// A press that turns into a drag or scroll must not check the item.
		box.addEventListener('mousedown', (e) => { if (e.button === 0) e.preventDefault(); });
		box.addEventListener('click', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const at = view.posAtDOM(box);
			const mark = view.state.sliceDoc(at + 3, at + 4);
			if (mark !== ' ' && mark !== 'x' && mark !== 'X') return;
			const change = { from: at + 3, to: at + 4, insert: mark === ' ' ? 'x' : ' ' };
			// in a list that keeps its ticked at the bottom (done-last), the list written again in its new order
			const doc = view.state.doc;
			const line = doc.lineAt(at);
			const lists = view.plugin(listPlugin)?.lists ?? noteLists(textOf(doc));
			const kept = lists.some((l) => isDoneLast(l) && line.number - 1 >= l.firstLine && line.from <= l.end);
			if (!kept) return view.dispatch({ changes: change, userEvent: 'input' });
			const text = textOf(doc);
			const next = tickedTodo(text, line.number - 1);
			let a = 0;
			while (a < text.length && a < next.length && text[a] === next[a]) a++;
			let z = 0;
			while (z < text.length - a && z < next.length - a && text[text.length - 1 - z] === next[next.length - 1 - z]) z++;
			view.dispatch({ changes: { from: a, to: text.length - z, insert: next.slice(a, next.length - z) }, userEvent: 'input' });
		});
		return box;
	}
	ignoreEvent() {
		return true;
	}
}

/** The room of a quote's ">", where a line has others before it that show. */
class QuoteRoomWidget extends WidgetType {
	eq() {
		return true;
	}
	toDOM() {
		const s = document.createElement('span');
		s.className = 'cm-live-quote-room';
		return s;
	}
	ignoreEvent() {
		return false;
	}
}
const quoteRoom = Decoration.replace({ widget: new QuoteRoomWidget() });

/** How far in a quote's words are, from its line (3px) or from the words of the quote it is in. */
const QUOTE = 18;
/** Where the ">" being written starts, just past the line. */
const QUOTE_EDGE = 4;
/** The room beside a callout's words. */
const CALLOUT_ROOM = 16;
const quoteLines = new Map<string, Decoration>();
/** A line of [depth] quotes, from [from] px: all its rows start [hang] px before its words but the ones it wraps on. */
function quoteLine(depth: number, from: number, hang: number): Decoration {
	const key = `${depth} ${from} ${hang}`;
	let d = quoteLines.get(key);
	if (!d) {
		quoteLines.set(key, (d = Decoration.line({
			class: 'cm-live-quoted',
			attributes: { style: `--quote-from: ${from}px; --quote-room: ${depth * QUOTE}px; text-indent: ${-hang}px` }
		})));
	}
	return d;
}
const quoteMarksShown = new Map<string, Decoration>();
/** A ">" being written, with its space, [width] px wide whatever the font: its [chars] in the typewriter one. */
function quoteMark(width: number, chars: number, faint = true): Decoration {
	const key = `${width} ${chars} ${faint}`;
	let d = quoteMarksShown.get(key);
	if (!d) quoteMarksShown.set(key, (d = Decoration.mark({ class: (faint ? 'cm-live-mark ' : '') + 'cm-live-quote-mark', attributes: { style: `letter-spacing: calc(${width / chars}px - 1ch)` } })));
	return d;
}

/**
 * The quotes line [text] at [at] is in, by their ">" ([marks]): one line down all its rows, and its words, wrapped ones
 * too, beside it. The ">" are out of sight, or between the line and the words when [open]; nothing moves as they come.
 * [written]: in a callout being written, whose own ">" shows before them.
 */
function decorateQuote(out: Range<Decoration>[], text: string, at: number, marks: number[], open: boolean, callout: boolean, written: boolean) {
	if (marks.length === 0) return;
	const from = callout ? CALLOUT_ROOM + (written ? QUOTE : 0) : 0;
	const room = marks.length * QUOTE;
	out.push(quoteLine(marks.length, from, written ? QUOTE + room : open ? room - QUOTE_EDGE : 0).range(at));
	const last = marks.length - 1;
	const end = marks[last] + (text[marks[last] + 1] === ' ' ? 2 : 1);
	// the callout's own, already drawn, and whatever is before the first one of a quote alone
	const start = callout ? quoteMarkRe.exec(text)![0].length : 0;
	// (faint already, as those of the callout's other lines)
	if (written) out.push(quoteMark(QUOTE + (open ? QUOTE_EDGE : 0), start, false).range(at, at + start));
	if (!open && !written) {
		out.push(hidden.range(at + start, at + end));
		return;
	}
	if (marks[0] > start) out.push(hidden.range(at + start, at + marks[0]));
	marks.forEach((m, i) => {
		const next = i === last ? end : marks[i + 1];
		out.push((open ? quoteMark(QUOTE - (i === last ? QUOTE_EDGE : 0), next - m) : quoteRoom).range(at + m, at + next));
	});
}

/** A formula in a line, drawn whole: a click puts the cursor at the end of its LaTeX, and its line is written out. */
class FormulaWidget extends WidgetType {
	constructor(readonly latex: string) {
		super();
	}
	eq(o: FormulaWidget) {
		return o.latex === this.latex;
	}
	toDOM(view: EditorView) {
		const s = document.createElement('span');
		s.className = 'cm-live-formula';
		s.textContent = '$' + this.latex + '$';
		s.setAttribute('role', 'button');
		s.setAttribute('aria-label', 'Formula: edit');
		drawFormula(this.latex, false, (f) => {
			s.replaceChildren(f);
			s.classList.add('drawn');
		});
		s.addEventListener('mousedown', (e) => {
			if (e.button !== 0 || !writable(view.state)) return;
			e.preventDefault();
			const at = view.posAtDOM(s);
			const marks = view.state.sliceDoc(at, at + 2) === '$$' ? 2 : 1;
			view.dispatch({ selection: { anchor: at + marks + this.latex.length } });
			view.focus();
		});
		return s;
	}
	ignoreEvent() {
		return true;
	}
}

const marks = new Map<string, Decoration>();
const markOf = (cls: string) => {
	let d = marks.get(cls);
	if (!d) marks.set(cls, (d = Decoration.mark({ class: cls })));
	return d;
};

const headingLines = [0, 1, 2, 3, 4].map((level) => Decoration.line({ attributes: { role: 'heading', 'aria-level': String(level) } }));

/** A link's words, with the address a click opens (openLinks). */
const linkMarks = new Map<string, Decoration>();
function linkOf(href: string): Decoration {
	let d = linkMarks.get(href);
	if (!d) {
		if (linkMarks.size > 500) linkMarks.clear();
		linkMarks.set(href, (d = Decoration.mark({ tagName: 'a', class: 'cm-live-link', attributes: { href, 'data-href': href, target: '_blank', rel: 'noopener noreferrer nofollow' } })));
	}
	return d;
}

/**
 * A list item [level] in: its words a step further in for each level, and the lines it wraps on under its words, after
 * its bullet, box or number (the room LIST_MARK keeps).
 */
const LIST_MARK = 1.5;
const itemLines: Decoration[] = [];
const calloutItemLines: Decoration[] = [];
function itemLine(level: number, callout: boolean): Decoration {
	const room = `${level * LIST_STEP + LIST_MARK}em`;
	return ((callout ? calloutItemLines : itemLines)[level] ??= Decoration.line({
		class: 'cm-live-li',
		// a callout's own edge is on top of the item's room
		attributes: { style: `padding-left: ${callout ? `calc(16px + ${room})` : room}; text-indent: -${LIST_MARK}em` }
	}));
}

/** What a line is among the others, for how it is drawn: its list level, if it is an item; in a callout; a heading's room above. */
interface LineContext {
	level: number;
	callout: boolean;
	/** In the callout being written, whose ">" show. */
	written: boolean;
	/** Where its own words start: after the ">" of the callout it is in. */
	start: number;
	/** A heading at the top of the note ('top') or just under another ('tight'): less room above it. */
	heading: 'top' | 'tight' | null;
}

/**
 * [l]'s decorations, line [text] from [at]: its marks faint when [open] (the cursor on it), else out of sight or drawn
 * as what they mean.
 */
function decorate(out: Range<Decoration>[], l: LiveLine, text: string, at: number, open: boolean, ctx: LineContext) {
	if (l.look && !(l.look === 'rule' && open)) out.push(lineOf(`cm-live-${l.look}`).range(at));
	if (l.look === 'h1' || l.look === 'h2' || l.look === 'h3' || l.look === 'h4') {
		// a heading to a screen reader too, as the preview's were
		out.push(headingLines[Number(l.look[1])].range(at));
		if (ctx.heading) out.push(lineOf(`cm-live-${ctx.heading}`).range(at));
	}
	if (l.heading) out.push(markOf(`cm-live-in-h${Math.min(l.heading, 4)}`).range(at, at + text.length));
	for (const [a, b] of l.marks) out.push((open ? markOf('cm-live-mark') : hidden).range(at + a, at + b));
	for (const s of l.spans) out.push((s.href ? linkOf(s.href) : markOf(`cm-live-${s.look}`)).range(at + s.from, at + s.to));
	// an item of a list, not in a quote: as far in as its level, its bullet, box or number in the room before its words
	const item = !open && ctx.level >= 0 && (ctx.callout || l.look !== 'quote');
	const words = text.slice(ctx.start);
	const indent = item ? /^[ \t]*/.exec(words)![0].length : 0;
	if (item) {
		out.push(itemLine(ctx.level, ctx.callout).range(at));
		if (indent > 0) out.push(hidden.range(at + ctx.start, at + ctx.start + indent));
	}
	if (l.bullet != null) {
		if (open) out.push(markOf('cm-live-mark').range(at + l.bullet, at + l.bullet + 1));
		else if (item && !l.todo) {
			let end = l.bullet + 1;
			while (end < text.length && (text[end] === ' ' || text[end] === '\t')) end++;
			out.push(bullets[ctx.level % 2].range(at + l.bullet, at + end));
		} else if (!l.todo) out.push(bullet.range(at + l.bullet, at + l.bullet + 1));
	}
	if (l.todo) {
		// the space after the box is in its room, as a bullet's
		const end = l.todo.at + 5 + (item && text[l.todo.at + 5] === ' ' ? 1 : 0);
		const box = open ? markOf('cm-live-mark') : Decoration.replace({ widget: new BoxWidget(l.todo.done, inlinePlainText(text.slice(l.todo.at + 5)).trim()) });
		out.push(box.range(at + l.todo.at, at + (open ? l.todo.at + 5 : end)));
	}
	if (item && l.bullet == null && !l.todo) {
		const num = numberedLineRe.exec(words) ?? /^([ \t]*[a-z]+)([.)][ \t]+)(.*)$/.exec(words);
		if (num) out.push(markOf('cm-live-num').range(at + ctx.start + indent, at + text.length - num[3].length));
	}
	// The callout owns the first marker. Nested quotes still draw their own lines.
	decorateQuote(out, text, at, ctx.callout ? l.quotes.slice(1) : l.quotes, open, ctx.callout, ctx.written);
	for (const f of l.formulas) {
		const from = at + f.from;
		const to = at + f.to;
		if (!open) {
			out.push(Decoration.replace({ widget: new FormulaWidget(f.latex) }).range(from, to));
			continue;
		}
		// written out on the cursor's line: its "$" faint, its LaTeX in the typewriter font
		const marks = (to - from - f.latex.length) / 2;
		out.push(markOf('cm-live-mark').range(from, from + marks), markOf('cm-live-mark').range(to - marks, to));
		if (f.latex !== '') out.push(markOf('cm-live-tex').range(from + marks, to - marks));
	}
}

const isListText = (t: string) => bulletLineRe.test(t) || numberedLineRe.test(t);

/**
 * The level of each list item, as the preview reads it (markdownBlocks, nested): an item further in than the one above
 * is under it, up to 3; -1 for a line that isn't an item. Asked line after line, each answer is a step; asked out of
 * order, the list is read again from its start above (at most 300 lines up). [wordsOf] a line are what is read of it:
 * in a callout, what is after its ">".
 */
function listLevels(doc: Text, wordsOf: (line: string) => string = (t) => t): (n: number, text: string) => number {
	let stack: number[] = [];
	let next = -1;
	const isItem = (t: string, i: number) => isListText(t) || (letterLineRe.exec(t)?.[4] != null && isLettered((k) => wordsOf(doc.line(k + 1).text), i));
	const feed = (t: string, i: number): number => {
		if (t.trim() === '') return -1;
		const w = indentWidth(t);
		if (!isItem(t, i)) {
			// a picture under an item leaves the list open
			if (w === 0 || !imageLineRe.test(t)) stack = [];
			return -1;
		}
		while (stack.length > 0 && stack[stack.length - 1] > w) stack.pop();
		if (stack.length === 0 || stack[stack.length - 1] < w) stack.push(w);
		return Math.min(stack.length - 1, 3);
	};
	return (n, text) => {
		if (n !== next) {
			stack = [];
			let start = n;
			while (start > 0 && n - start < 300) {
				const above = wordsOf(doc.line(start).text);
				if (above.trim() !== '' && !isItem(above, start - 1) && !(indentWidth(above) > 0 && imageLineRe.test(above))) break;
				start--;
			}
			for (let i = start; i < n; i++) feed(wordsOf(doc.line(i + 1).text), i);
		}
		next = n + 1;
		return feed(text, n);
	};
}

/** The room above heading [n] (from 0): none at the top of the note, a little under another heading. */
function headingRoom(doc: Text, n: number): 'top' | 'tight' | null {
	for (let i = n - 1; i >= 0 && n - i <= 50; i--) {
		const t = doc.line(i + 1).text;
		if (t.trim() === '') continue;
		return headingLineRe.test(t) ? 'tight' : null;
	}
	return n > 50 ? null : 'top';
}

/**
 * The lines of the cursor out of sight: CodeMirror draws them too, wherever the page is. Undecorated, a heading's or a
 * code's line had another height as soon as it was scrolled away, and the whole text moved by the difference.
 */
function drawnAlone(view: EditorView): { from: number; to: number }[] {
	const { anchor, head } = view.state.selection.main;
	const out: { from: number; to: number }[] = [];
	for (const at of anchor === head ? [head] : [anchor, head]) {
		if (at >= view.viewport.from && at <= view.viewport.to) continue;
		const { doc } = view.state;
		let { from, to } = doc.lineAt(at);
		// an empty line between it and what is in sight has nothing CodeMirror can leave out: it is drawn as well
		if (from - 1 > view.viewport.to && doc.lineAt(from - 1).length === 0) from--;
		else if (to + 1 < view.viewport.from && doc.lineAt(to + 1).length === 0) to++;
		if (!out.some((o) => o.from === from)) out.push({ from, to });
	}
	return out;
}

class LiveLines {
	decorations: DecorationSet;

	constructor(view: EditorView) {
		this.decorations = this.build(view);
	}

	update(u: ViewUpdate) {
		if (u.docChanged || u.viewportChanged || (u.selectionSet && drawnAlone(u.view).length > 0) || u.transactions.some((t) => revealChanged(t) || t.effects.some((e) => e.is(focusEffect) || e.is(foldEffect) || e.is(languageCame)))) {
			this.decorations = this.build(u.view);
		}
	}

	build(view: EditorView): DecorationSet {
		const { state } = view;
		const doc = state.doc;
		const { blocks, refs } = state.field(blocksField);
		const open = state.field(reveal).line;
		const active = activeCallout(state);
		const out: Range<Decoration>[] = [];
		const levels = listLevels(doc);
		const calloutLevels = listLevels(doc, calloutLine);
		let k = 0;
		let seen = { from: 0, to: 0 };
		let coloured: LiveBlock | null = null;
		/** A line of formula or diagram [b] being edited, which shows its source; its words from [at] of the line. */
		const sourceLine = (line: Line, b: LiveBlock, at: number) => {
			const n = line.number - 1;
			const single = b.kind === 'math' && b.from === b.to;
			const fence = !single && (n === b.from || (b.closed && n === b.to));
			let cls = 'cm-live-code';
			if (n === b.from) cls += ' cm-live-code-first';
			if (n === b.to) cls += ' cm-live-code-last';
			out.push(lineOf(cls).range(line.from));
			// a fence faint in its words, not in its line: the box's ground is of the text's colour
			const start = Math.min(line.from + at, line.to);
			if (start < line.to) out.push((fence ? markOf('cm-live-mark') : codeWords).range(start, line.to));
			if (!single) return;
			// "$$ x $$" on one line: its marks faint
			const a = line.text.indexOf('$$');
			const z = line.text.lastIndexOf('$$');
			if (a >= 0) out.push(markOf('cm-live-mark').range(line.from + a, line.from + a + 2));
			if (z >= a + 2) out.push(markOf('cm-live-mark').range(line.from + z, line.from + z + 2));
		};
		/** A line of code block [b], its words from [at] of the line (after a callout's ">"). */
		const codeLine = (line: Line, b: LiveBlock, at: number) => {
			const n = line.number - 1;
			const first = n === b.from;
			const last = n === b.to;
			const fence = first || (last && b.closed);
			const quiet = fence && b.closed && open !== n;
			let cls = 'cm-live-code';
			if (first) cls += ' cm-live-code-first';
			if (last) cls += ' cm-live-code-last';
			if (!fence) cls += ' cm-live-code-body';
			const style = first && quiet
				? Decoration.line({ class: cls, attributes: { 'data-code-language': b.info || 'Code' } })
				: lineOf(cls);
			out.push(style.range(line.from));
			const start = Math.min(line.from + at, line.to);
			if (start < line.to) out.push((fence ? markOf(quiet ? 'cm-live-code-fence-hidden' : 'cm-live-mark') : codeWords).range(start, line.to));
			if (first && b.closed) out.push(codeCopy.range(start));
			// its colours, once for each part of the note in sight
			if (coloured === b || !hasLanguage(b.info)) return;
			coloured = b;
			const parts: { from: number; to: number }[] = [];
			const end = b.closed ? b.to - 1 : b.to;
			if (at === 0) {
				if (b.from < end) parts.push({ from: doc.line(b.from + 2).from, to: doc.line(end + 1).to });
			} else for (let i = b.from + 1; i <= end; i++) {
				const l = doc.line(i + 1);
				parts.push({ from: l.to - calloutLine(l.text).length, to: l.to });
			}
			colourCode(out, doc, parts, '\n', b.info, seen.from, seen.to);
		};
		for (const { from, to } of [...view.visibleRanges, ...drawnAlone(view)].sort((a, b) => a.from - b.from)) {
			let pos = from;
			seen = { from, to };
			coloured = null;
			while (pos <= to) {
				const line = doc.lineAt(pos);
				const n = line.number - 1;
				pos = line.to + 1;
				while (k < blocks.length && blocks[k].to < n) k++;
				const b = k < blocks.length && blocks[k].from <= n ? blocks[k] : null;
				if (b?.kind === 'code') {
					codeLine(line, b, 0);
					continue;
				}
				if (b && b.closed && drawnAt(state, doc.line(b.from + 1).from)) continue;
				if (b && b.kind !== 'table') {
					sourceLine(line, b, 0);
					continue;
				}
				const here = n === open;
				if (line.length === 0 || (line.length < 200 && line.text.trim() === '')) {
					out.push(lineOf('cm-live-blank').range(line.from));
					continue;
				}
				const box = calloutAt(state, n);
				// locked it is drawn whole, and so are its formulas, tables and pictures until it is written in
				if (box && (!writable(state) || (box !== active && box.parts.some((p) => p.from <= n && n <= p.to)))) continue;
				const inside = box && blockInside(box, n);
				if (box && box === active) {
					const prefix = box.from === n ? box.titleAt : quoteMarkRe.exec(line.text)![0].length;
					// every ">" at the edge, whatever is before it or after it
					const before = /^ */.exec(line.text)![0].length;
					if (before > 0) out.push(hidden.range(line.from, line.from + before));
					const edge = !inside || inside.kind === 'table' ? '' : line.text[prefix - 1] === '>' ? ' cm-live-callout-edge cm-live-callout-tight' : ' cm-live-callout-edge';
					out.push(markOf('cm-live-mark' + edge).range(line.from + before, line.from + prefix));
				}
				if (inside && inside.kind !== 'table') {
					(inside.kind === 'code' ? codeLine : sourceLine)(line, inside, line.length - calloutLine(line.text).length);
					continue;
				}
				// a table being written in the callout: its cells one under the other
				if (inside) out.push(lineOf('cm-live-table').range(line.from));
				if (line.length > 4000) {
					// only that it is a quote
					if (!box) decorateQuote(out, line.text, line.from, liveLine(line.text.slice(0, 200)).quotes, here, false, false);
					continue;
				}
				const l = liveLine(line.text, refs, box?.from === n ? box.titleAt : 0, !!box);
				const heading = l.look === 'h1' || l.look === 'h2' || l.look === 'h3' || l.look === 'h4' ? headingRoom(doc, n) : null;
				// in the callout being written every ">" shows: its items stay where they are written
				const words = box && box !== active && box.from !== n ? calloutLine(line.text) : null;
				const level = words != null ? calloutLevels(n, words) : levels(n, line.text);
				decorate(out, l, line.text, line.from, here, { level, callout: !!box, written: !!box && box === active, start: words != null ? line.length - words.length : 0, heading });
			}
		}
		return Decoration.set(out, true);
	}
}

export const livePlugin = ViewPlugin.fromClass(LiveLines, { decorations: (v) => v.decorations });
