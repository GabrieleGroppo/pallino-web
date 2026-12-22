import { describe, expect, it } from 'vitest';
import { inRoom, outline, plainWords } from './outline';

describe('a note’s timeline', () => {
	it('has its headings, with their lines and levels', () => {
		expect(outline('# One\n\ntext\n## Two ##\n#### Deep\n# Three')).toEqual([
			{ line: 0, level: 1, text: 'One' },
			{ line: 3, level: 2, text: 'Two' },
			{ line: 4, level: 3, text: 'Deep' },
			{ line: 5, level: 1, text: 'Three' }
		]);
	});

	it('leaves out the title’s heading, a heading in code or a formula, and what is no heading', () => {
		const body = '# Title\n```\n# not this\n```\n$$\n# nor this\n$$\n#tag\n## A\n~~~~\n## no\n~~~\n## still code\n~~~~\n## B';
		expect(outline(body, 0).map((p) => p.text)).toEqual(['A', 'B']);
	});

	it('says the words without their marks', () => {
		expect(plainWords('**Bold** and ==high== `code` [a link](https://x.y)')).toBe('Bold and high code a link');
		expect(plainWords('snake_case stays, _so_ does *this*')).toBe('snake_case stays, so does this');
	});

	it('goes in by the levels it uses, whatever they are', () => {
		expect(outline('### A\n##### B\n### C\n###### D').map((p) => p.level)).toEqual([1, 2, 1, 3]);
		expect(outline('# a\n## b\n### c\n#### d\n##### e\n###### f').map((p) => p.level)).toEqual([1, 2, 3, 4, 4, 4]);
	});

	it('goes by lines in a long note without headings, and is nothing in a short one', () => {
		const long = Array.from({ length: 120 }, (_, i) => `- [ ] item number ${i}`).join('\n');
		const points = outline(long);
		expect(points.length).toBe(12);
		expect(points[0]).toEqual({ line: 0, level: 1, text: 'item number 0' });
		expect(outline('one\ntwo\n# Only one heading')).toEqual([]);
	});

	describe('with less room than headings', () => {
		/** A title, [parts] parts of [each] headings, the first with two more under it. */
		const book = (parts: number, each: number) =>
			outline(['# Book', ...Array.from({ length: parts }, (_, i) => [`## P${i}`, ...Array.from({ length: each }, (_, k) => [`### ${i}.${k}`, ...(k === 0 ? ['#### x', '#### y'] : [])]).flat()]).flat()].join('\n'));
		const words = (points: ReturnType<typeof outline>, current: number, room: number) => {
			const shown = inRoom(points, current, room);
			return points.filter((_, i) => shown[i]).map((p) => p.text);
		};

		it('has them all while they fit', () => {
			const points = book(3, 2);
			expect(words(points, 0, points.length)).toEqual(points.map((p) => p.text));
		});

		it('has the smaller ones only of the part that is read', () => {
			const points = book(4, 3);
			const at = (text: string) => points.findIndex((p) => p.text === text);
			expect(words(points, 0, 12)).toEqual(['Book', 'P0', 'P1', 'P2', 'P3']);
			expect(words(points, at('P1'), 12)).toEqual(['Book', 'P0', 'P1', '1.0', '1.1', '1.2', 'P2', 'P3']);
			expect(words(points, at('1.1'), 12)).toEqual(['Book', 'P0', 'P1', '1.0', '1.1', '1.2', 'P2', 'P3']);
			expect(words(points, at('1.0'), 12)).toEqual(['Book', 'P0', 'P1', '1.0', 'x', 'y', '1.1', '1.2', 'P2', 'P3']);
			// before the first
			expect(words(points, -1, 12)).toEqual(['Book', 'P0', 'P1', 'P2', 'P3']);
		});

		it('never comes down to its title alone, nor leaves out one of the biggest, however many', () => {
			const points = book(40, 1);
			expect(words(points, 0, 12)).toEqual(['Book', ...Array.from({ length: 40 }, (_, i) => `P${i}`)]);
			expect(inRoom(outline(Array.from({ length: 200 }, (_, i) => `# H${i}`).join('\n')), 3, 20).every(Boolean)).toBe(true);
			expect(inRoom([], -1, 5)).toEqual([]);
		});
	});

	it('takes a long text in no time', () => {
		const body = Array.from({ length: 6000 }, (_, i) => (i % 40 === 0 ? `## Part ${i}` : `A line of **words** number ${i}, long enough to be read.`)).join('\n');
		const from = performance.now();
		outline(body);
		expect(performance.now() - from).toBeLessThan(60);
	});
});
