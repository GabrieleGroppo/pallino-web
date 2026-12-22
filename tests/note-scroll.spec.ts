import { expect, test, type Page } from '@playwright/test';
import { lockNote, openNewNote, pasteIn, setNote } from './helpers';

/*
 * A note that scrolls: what comes in sight is there already, and nothing that was drawn is drawn again. The browser
 * moves a page on its own, before the editor hears of it: what isn't drawn by then is seen empty for a moment, and the
 * ground of a code block that stops half way is what is noticed.
 */

const words = 'Some words that make a paragraph long enough to wrap over a few rows of the note, whatever the window, as a real note does. ';
const code = (n: number, k: number) => `\`\`\`js\n${Array.from({ length: n }, (_, i) => `const value${i} = compute(${k}, "words ${i}");`).join('\n')}\n\`\`\``;
const note = Array.from({ length: 16 }, (_, i) => `## Section ${i}\n\n${words.repeat(1 + (i % 3))}\n\n- **Item** ${i}\n- another\n\n${code(12 + i * 3, i)}`).join('\n\n');

/** Scrolls the note by [by] pixels a frame to its end: how much of what came in sight was not drawn yet, each time. */
async function emptyEdges(page: Page, by: number): Promise<{ turns: number; empty: number[] }> {
	return page.evaluate(async (by) => {
		const box = document.querySelector<HTMLElement>('[data-scroller]')!;
		const content = document.querySelector<HTMLElement>('.cm-content')!;
		const empty: number[] = [];
		// the page moved, and the editor hasn't heard of it yet: what this frame shows
		const look = () => {
			const sight = box.getBoundingClientRect();
			const text = content.getBoundingClientRect();
			const drawn = [...content.children].filter((e) => !e.classList.contains('cm-gap')).map((e) => e.getBoundingClientRect()).filter((r) => r.bottom > sight.top - 4000 && r.top < sight.bottom + 4000);
			const top = Math.min(...drawn.map((r) => r.top));
			const bottom = Math.max(...drawn.map((r) => r.bottom));
			const end = text.bottom - parseFloat(getComputedStyle(content).paddingBottom);
			const px = Math.max(0, Math.min(sight.bottom, end) - bottom) + Math.max(0, top - Math.max(sight.top, text.top));
			if (px > 1) empty.push(Math.round(px));
		};
		let turns = 0;
		for (; turns < 600; turns++) {
			const from = box.scrollTop;
			box.scrollTop += by;
			if (box.scrollTop === from) break;
			look();
			await new Promise((done) => requestAnimationFrame(done));
		}
		return { turns, empty };
	}, by);
}

test.describe('A note that scrolls', () => {
	test('has drawn what comes in sight, down and up, slow and fast', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await openNewNote(page, note);
		await page.waitForTimeout(300);
		for (const by of [25, -60, 150, -150]) {
			const { turns, empty } = await emptyEdges(page, by);
			expect(turns, `${by} px`).toBeGreaterThan(30);
			expect(empty, `${by} px`).toEqual([]);
		}
		await lockNote(page);
		expect((await emptyEdges(page, 150)).empty).toEqual([]);
		// the text put away with its editor (Add, once saved) while the page is where it was, too
		expect(errors).toEqual([]);
	});

	/** One of each block that is drawn whole, then a long way to go. */
	const blocks = [
		'```mermaid\nflowchart TD\n  A[Start] --> B{Choice}\n  B -->|yes| C[One]\n```',
		'$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$',
		'| A | B |\n| --- | --- |\n| one | two |',
		'> [!TIP] Tip\n> Words.\n>\n> | A | B |\n> | --- | --- |\n> | 1 | 2 |'
	].join('\n\n');
	const far = Array.from({ length: 40 }, () => words.repeat(3)).join('\n\n');
	/** 40 × 10: nothing like the 4:3 a picture has the room of until its size is known. */
	const PNG = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAKCAIAAABJ+IsHAAAAfUlEQVR42u3NIQHCUBRA0S8QCCQCQYAJxAIgEASYQCzAxMQCXIFYAMTEAiAQC4BAEOAKBAEQCAJMICbpgH6nwEkJl5jhFgusEDzhGa8ovnDEGa5wgzs8YI1H7PCCN3zgG784xzXmuMcSG2yxxwHv+MQPTrjAFHHEEUf8b/wDenKxf8b1zKIAAAAASUVORK5CYII=';
	const drawnWhole = '.cm-content > .cm-live-embed, .cm-content > .cm-live-callout-wrap, .cm-content > .cm-live-callout-part, .cm-content > .cm-live-picture';

	/** To the end of the note and back to its top, [by] pixels a frame; what was drawn whole again, how tall as it came and in the end. */
	const awayAndBack = (page: Page, by: number) =>
		page.evaluate(async ([drawnWhole, by]) => {
			const box = document.querySelector<HTMLElement>('[data-scroller]')!;
			const content = document.querySelector('.cm-content')!;
			const frame = () => new Promise((done) => requestAnimationFrame(done));
			const go = async (step: number) => {
				for (let at = -1; at !== box.scrollTop; ) {
					at = box.scrollTop;
					box.scrollTop += step;
					await frame();
				}
			};
			const before = [...document.querySelectorAll(drawnWhole)];
			const tall = before.map((e) => e.getBoundingClientRect().height);
			await go(by);
			const gone = before.every((e) => !e.isConnected);
			const made: string[] = [];
			const heights: { came: number; stayed: Element }[] = [];
			const watch = new MutationObserver((list) => {
				for (const n of list.flatMap((m) => [...m.addedNodes])) {
					if (!(n instanceof HTMLElement) || !n.matches(drawnWhole)) continue;
					if (!before.includes(n)) made.push(n.className);
					heights.push({ came: n.getBoundingClientRect().height, stayed: n });
				}
			});
			watch.observe(content, { childList: true });
			await go(-by);
			for (let i = 0; i < 20; i++) await frame();
			watch.disconnect();
			return { blocks: before.length, gone, made, back: heights.length, moved: heights.filter((h) => h.stayed.isConnected && h.stayed.getBoundingClientRect().height !== h.came).length, same: before.every((e, i) => e.isConnected && e.getBoundingClientRect().height === tall[i]) };
		}, [drawnWhole, by] as const);

	test('keeps what it has drawn: a diagram, a formula, a table, a callout and a picture come back as they were', async ({ page }) => {
		await openNewNote(page, 'x');
		await setNote(page, `¦\n\n${blocks}\n\n${far}`);
		await pasteIn(page, {}, [...Buffer.from(PNG, 'base64')]);
		await expect(page.locator('.cm-live-picture img')).toBeVisible();
		await expect(page.locator('[data-diagram="drawn"] img')).toBeVisible();
		await expect(page.locator('.cm-live-math .katex')).toBeVisible();
		await page.locator('.cm-line', { hasText: 'Some words' }).first().click();
		await page.waitForTimeout(300);
		for (const by of [90, 400]) expect(await awayAndBack(page, by), `written, ${by} px`).toEqual({ blocks: 5, gone: true, made: [], back: 5, moved: 0, same: true });
		await lockNote(page);
		await page.waitForTimeout(300);
		expect(await awayAndBack(page, 200), 'locked').toEqual({ blocks: 5, gone: true, made: [], back: 5, moved: 0, same: true });
	});

	test('draws a block written in since as it is now, and one kept in the colours of the theme now', async ({ page }) => {
		await openNewNote(page, 'x');
		await setNote(page, `${blocks}\n\n${far}¦`);
		await expect(page.locator('[data-diagram="drawn"] img')).toBeVisible();
		const drawing = () => page.locator('[data-diagram="drawn"] img').getAttribute('src');
		const before = await drawing();
		const end = () => page.locator('[data-scroller]').evaluate(async (box) => {
			box.scrollTop = box.scrollHeight;
			await new Promise((done) => setTimeout(done, 200));
		});
		const top = () => page.locator('[data-scroller]').evaluate((box) => (box.scrollTop = 0));
		await end();
		await expect(page.locator(drawnWhole)).toHaveCount(0);
		// the theme changes, and a cell, while they are out of sight
		await page.evaluate(() => document.documentElement.setAttribute('data-theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
		await page.locator('.cm-content').evaluate((el) => {
			const { view } = (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } }; dispatch(spec: object): void } } } }).cmTile.root;
			const at = view.state.doc.toString().indexOf('one | two');
			view.dispatch({ changes: { from: at, to: at + 3, insert: 'new' } });
		});
		await top();
		await expect(page.locator('.cm-live-table td').first()).toHaveText('new');
		await expect(page.locator('[data-diagram="drawn"] img')).toBeVisible();
		await expect.poll(drawing).not.toBe(before);
	});

	test('gives a picture its room from the start, as the note is opened again', async ({ page }) => {
		await openNewNote(page, 'x');
		await setNote(page, `¦\n\nUnder it\n\n${far}`);
		await pasteIn(page, {}, [...Buffer.from(PNG, 'base64')]);
		await expect(page.locator('.cm-live-picture img')).toBeVisible();
		await page.waitForTimeout(800);
		// from the first frame there is a picture in: its height, whenever it changes
		await page.addInitScript(() => {
			const seen: number[] = ((window as unknown as { heights: number[] }).heights = []);
			const look = () => {
				const h = document.querySelector('.cm-live-picture')?.getBoundingClientRect().height;
				if (h && seen.at(-1) !== h) seen.push(h);
				requestAnimationFrame(look);
			};
			requestAnimationFrame(look);
		});
		await page.reload();
		await expect(page.locator('.cm-live-picture img')).toBeVisible();
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => (window as unknown as { heights: number[] }).heights)).toHaveLength(1);
	});
});
