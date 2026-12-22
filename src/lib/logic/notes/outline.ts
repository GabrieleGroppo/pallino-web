import { headingLineRe, headingWords } from './markdownBlocks';

/** A point of a note's timeline: a heading, or in a long note without any, the start of one of its lines. */
export interface OutlinePoint {
	/** The line of the text, from 0, as the preview's blocks have it. */
	line: number;
	/** 1 for the biggest headings the note has, 2 for the next it uses, and so on; the smallest are all 4. */
	level: number;
	text: string;
}

const fence = /^[ \t]*(`{3,}|~{3,}|\$\$[ \t]*$)/;

/** A line's words without their Markdown: what a heading says, in a list of headings. */
export function plainWords(line: string): string {
	return line
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\*\*|__|~~|==|`+/g, '')
		// one mark on its own only at a word's edge: snake_case stays
		.replace(/(^|[\s(])[*_](?=\S)/g, '$1')
		.replace(/(\S)[*_](?=[\s).,;:!?]|$)/g, '$1')
		.replace(/\$([^$]+)\$/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * The points a note is moved through by: its headings, outside code and formulas. A long note with none (or one) has a
 * line every so often instead, so that it can be moved through too; a short one has no points. [skip]: the line of the
 * heading that is the note's title.
 */
export function outline(body: string, skip: number | null = null): OutlinePoint[] {
	const lines = body.split('\n');
	const points: OutlinePoint[] = [];
	let inside: string | null = null;
	const prose: number[] = [];
	for (let i = 0; i < lines.length; i++) {
		const f = fence.exec(lines[i]);
		if (f) {
			const open = f[1].trim();
			if (inside == null) inside = open;
			else if (open[0] === inside[0] && open.length >= inside.length) inside = null;
			continue;
		}
		if (inside != null || lines[i].trim() === '') continue;
		const h = headingLineRe.exec(lines[i]);
		if (!h) {
			prose.push(i);
			continue;
		}
		const text = plainWords(headingWords(h[2]));
		if (i !== skip && text !== '') points.push({ line: i, level: h[1].length, text });
	}
	if (points.length >= 2) {
		const used = [...new Set(points.map((p) => p.level))].sort((a, b) => a - b);
		return points.map((p) => ({ ...p, level: Math.min(4, used.indexOf(p.level) + 1) }));
	}
	// no headings to go by: a line here and there, of a note of some screens
	if (prose.length < 50) return [];
	return every(prose, 12).map((line) => ({ line, level: 1, text: start(lines[line]) }));
}

/**
 * Which of [points] are in a list with room for [room] of them, while the one at [current] is read: all, if they fit;
 * else the bigger ones, and of the smaller only those of the part being read, as far down as it goes. How much is left
 * out depends on the note alone, not on the part, or the whole list would change as one reads. What still doesn't fit
 * is for the list to scroll.
 */
export function inRoom(points: OutlinePoint[], current: number, room: number): boolean[] {
	if (points.length <= room) return points.map(() => true);
	const upTo = (level: number) => points.filter((p) => p.level <= level).length;
	let always = 1;
	// a title alone says nothing
	while (always < 4 && upTo(always) < 2) always++;
	// some rows are left to the part that is read
	while (always < 4 && upTo(always + 1) <= room * 0.6) always++;
	/** The point each one is under; -1, none. */
	const over: number[] = [];
	const open: number[] = [];
	points.forEach((p, i) => {
		while (open.length > 0 && points[open.at(-1)!].level >= p.level) open.pop();
		over.push(open.at(-1) ?? -1);
		open.push(i);
	});
	const read = new Set<number>();
	for (let i = current; i >= 0; i = over[i]) read.add(i);
	return points.map((p, i) => p.level <= always || read.has(over[i]));
}

/** [count] of [list], as far from one another as they can be, the first among them. */
function every<T>(list: T[], count: number): T[] {
	if (list.length <= count) return list;
	return Array.from({ length: count }, (_, i) => list[Math.floor((i * list.length) / count)]);
}

/** How a line starts: its first words, without its list mark. */
function start(line: string): string {
	const words = plainWords(line.replace(/^[ \t]*(?:[-*+]|\d+[.)]|>+)[ \t]+(?:\[[ xX]\][ \t]+)?/, ''));
	return words.length > 60 ? `${words.slice(0, 58).replace(/\s+\S*$/, '')}…` : words;
}
