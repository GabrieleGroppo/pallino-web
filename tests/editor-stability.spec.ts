import { expect, test, type Page } from '@playwright/test';
import { lockNote, markdownMode, start, unlockNote } from './helpers';

async function openNote(page: Page, body: string) {
	await start(page, false);
	await page.keyboard.press('n');
	const add = page.getByRole('dialog', { name: 'Add' });
	await add.getByRole('radio', { name: 'Note' }).click();
	await add.getByRole('textbox', { name: 'Note text' }).fill('Field notes\n\n' + body);
	await add.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('article', { name: 'Field notes' })).toBeVisible();
	await unlockNote(page);
}

test('Live edits a callout at the clicked word without shifting its lines or revealing the header', async ({ page }) => {
	await openNote(page, '> [!TIP] Supplies\n> First line\n> Green apples\n\nAfter');
	const body = page.locator('.cm-live-callout-last');
	const before = (await body.boundingBox())!;
	// Click between two words on the last line, with the caret initially outside the box.
	const place = await body.evaluate((el) => {
		const text = el.querySelector('.cm-live-quote')!.firstChild!;
		const range = document.createRange();
		range.setStart(text, 6);
		range.collapse(true);
		const { x, y, height } = range.getBoundingClientRect();
		return { x, y: y + height / 2 };
	});
	await page.mouse.click(place.x, place.y);
	await page.keyboard.type('fresh ');
	await expect(body).toHaveText('Green fresh apples');
	expect((await body.boundingBox())!.y).toBeCloseTo(before.y);
	const title = page.locator('.cm-live-callout-first');
	await expect(title).toHaveText('Supplies');
	await title.click();
	await page.keyboard.press('End');
	await page.keyboard.type(' for two');
	await body.click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Tea');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Outside');
	await expect(page.locator('.cm-live-callout-last')).toHaveText('Tea');
	await lockNote(page);
	const box = page.locator('[data-callout="tip"]');
	await expect(box).toContainText('Supplies for two');
	await expect(box).not.toContainText('Outside');
	await page.reload();
	await expect(box).toContainText('Green fresh apples');
	await markdownMode(page);
	await expect(page.locator('.cm-line')).toHaveText([
		'Field notes', '', '> [!TIP] Supplies for two', '> First line', '> Green fresh apples', '> Tea', 'Outside', '', 'After'
	]);
});

test('Home, Backspace and undo keep the callout prefix, folding follows edits above it', async ({ page }) => {
	await openNote(page, '> [!NOTE]- Plan\n> First\n> Second\n\nAfter');
	await page.getByRole('button', { name: 'Expand callout' }).click();
	const last = page.locator('.cm-live-callout-last');
	await expect(last).toHaveText('Second');
	await last.click();
	await page.keyboard.press('Home');
	await page.keyboard.type('New ');
	await expect(last).toHaveText('New Second');
	await page.keyboard.press('Home');
	await page.keyboard.press('Backspace');
	await expect(last).toHaveText('FirstNew Second');
	await page.keyboard.press('Control+z');
	await expect(last).toHaveText('New Second');
	await page.keyboard.press('Control+Home');
	await page.keyboard.press('Enter');
	await expect(last).toHaveText('New Second');
	await page.getByRole('button', { name: 'Collapse callout' }).click();
	await expect(page.locator('.cm-content')).not.toContainText('New Second');
	await page.getByRole('button', { name: 'Expand callout' }).click();
	await expect(last).toHaveText('New Second');
});

test('locking a note keeps its undo history and the search panel follows the lock', async ({ page }) => {
	await openNote(page, 'Before');
	const editor = page.locator('.cm-content');
	await editor.click();
	await page.keyboard.press('Control+End');
	await page.keyboard.insertText(' 🚀 after');
	await page.keyboard.press('Control+f');
	const replace = page.locator('.cm-search button[name=replaceAll]');
	await expect(replace).toBeVisible();
	await lockNote(page);
	await page.keyboard.press('Control+f');
	const search = page.locator('.cm-search input').first();
	await expect(search).toBeFocused();
	await expect(replace).toHaveCount(0);
	await search.pressSequentially('after');
	await search.press('Enter');
	await expect(editor).toContainText('Before 🚀 after');
	await search.press('Escape');
	await unlockNote(page);
	await expect(editor).toBeFocused();
	await page.keyboard.press('Control+z');
	await expect(editor).not.toContainText('after');
	await page.keyboard.press('Control+Shift+z');
	await expect(editor).toContainText('Before 🚀 after');
	await lockNote(page);
	await page.reload();
	await expect(page.locator('.preview')).toContainText('Before 🚀 after');
});

test('a drag over a checkbox leaves it alone, a click changes just that item, including after reload', async ({ page }) => {
	await openNote(page, '- [ ] Apples\n- [ ] Bread\n- [x] Tea');
	await lockNote(page);
	const boxes = page.locator('.preview .cm-live-box');
	await expect(boxes).toHaveCount(3);
	const bounds = (await boxes.first().boundingBox())!;
	await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
	await page.mouse.down();
	await page.mouse.move(bounds.x + 120, bounds.y + 20, { steps: 6 });
	await page.mouse.up();
	await expect(boxes.first()).toHaveAttribute('aria-checked', 'false');
	await boxes.nth(1).click();
	await expect(boxes.nth(1)).toHaveAttribute('aria-checked', 'true');
	await page.reload();
	await expect(boxes.nth(1)).toHaveAttribute('aria-checked', 'true');
	await markdownMode(page);
	await expect(page.locator('.cm-line')).toHaveText(['Field notes', '', '- [ ] Apples', '- [x] Bread', '- [x] Tea']);
});

test('code samples stay literal when read, unlocked, and read again', async ({ page }) => {
	const errors: Error[] = [];
	page.on('pageerror', (e) => errors.push(e));
	const sample = ['> [!NOTE] A sample', '> Just code', '![Sample](img/sample.webp)', '- [ ] Example'];
	await openNote(page, ['~~~md', ...sample, '~~~', '', '> [!NOTE] Actual note', '> Words'].join('\n'));
	for (let i = 0; i < 3; i++) {
		await lockNote(page);
		await expect(page.locator('.preview .cm-live-callout-box')).toHaveCount(1);
		await expect(page.locator('.preview .cm-live-code-body')).toHaveText(sample);
		await expect(page.locator('.preview .cm-live-box')).toHaveCount(0);
		await unlockNote(page);
	}
	expect(errors).toEqual([]);
});

test('searching past the viewport while locked and unlocking keeps the match in sight', async ({ page }) => {
	const body = Array.from({ length: 950 }, (_, i) => 'Observation ' + i).join('\n');
	await openNote(page, body);
	await lockNote(page);
	await page.keyboard.press('Control+f');
	const find = page.locator('.cm-search input').first();
	await find.pressSequentially('Observation 912');
	await find.press('Enter');
	const match = page.locator('.cm-line').filter({ hasText: 'Observation 912' });
	await expect(match).toBeInViewport();
	await find.press('Escape');
	await unlockNote(page);
	await expect(match).toBeInViewport();
	await page.keyboard.press('End');
	await page.keyboard.insertText(' confirmed');
	await lockNote(page);
	await expect(match).toContainText('confirmed');
	await page.reload();
	await expect(page.locator('.cm-line').filter({ hasText: 'Observation 912 confirmed' })).toBeInViewport();
});

test('a checklist far down a long note keeps its offsets and checked-to-bottom order', async ({ page }) => {
	const prefix = Array.from({ length: 330 }, (_, i) => 'Section ' + i + '\n\n- [ ] Keep this line\n- [x] Already done\n').join('\n');
	await openNote(page, prefix + '\n- [ ] Blue\n- [ ] Green\n- [ ] Red');
	await lockNote(page);
	const scroller = page.locator('.preview');
	await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
	await page.getByRole('button', { name: 'List, 0 of 3 done' }).click();
	const list = page.getByRole('dialog', { name: 'List' });
	await list.getByRole('switch', { name: 'Checked to the bottom' }).click();
	await list.getByRole('button', { name: 'Done' }).click();
	await scroller.getByRole('checkbox', { name: 'Blue' }).click();
	await expect(scroller.getByRole('checkbox', { name: 'Blue' })).toBeChecked();
	await page.reload();
	await expect(scroller.getByRole('checkbox', { name: 'Blue' })).toBeChecked();
	await markdownMode(page);
	await expect(page.locator('.cm-line').last()).toHaveText('- [x] Blue');
	await expect(page.locator('.cm-line').filter({ hasText: '- [ ] Green' })).toHaveCount(1);
});

test('in Add a new callout keeps text, including a multiline paste replacing a selection', async ({ page }) => {
	await start(page, false);
	await page.keyboard.press('n');
	const add = page.getByRole('dialog', { name: 'Add' });
	await add.getByRole('radio', { name: 'Note' }).click();
	const text = add.getByRole('textbox', { name: 'Note text' });
	await text.fill('Field notes');
	await page.keyboard.press('Control+End');
	await page.keyboard.press('Enter');
	await add.getByRole('button', { name: 'More formatting' }).click();
	await add.getByRole('menuitemcheckbox', { name: /^Callout/ }).click();
	await expect(text).toBeFocused();
	await page.keyboard.type('Keep old');
	await page.keyboard.press('Control+Shift+ArrowLeft');
	await text.evaluate((el) => {
		const clipboardData = new DataTransfer();
		clipboardData.setData('text/plain', 'this\nnext\nlast');
		const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
		// Firefox supplies an empty DataTransfer for synthetic clipboard events.
		Object.defineProperty(paste, 'clipboardData', { value: clipboardData });
		el.dispatchEvent(paste);
	});
	await expect(add.locator('.cm-live-callout-last')).toHaveText('last');
	await page.keyboard.press('Control+z');
	await expect(add.locator('.cm-live-callout-last')).toHaveText('Keep old');
	await page.keyboard.press('Control+Shift+z');
	await add.getByRole('button', { name: 'Save' }).click();
	await markdownMode(page);
	await expect(page.locator('.cm-content')).toContainText('> [!NOTE]> Keep this> next> last');
});

test('a backward selection in a callout keeps its direction across bold and Shift+ArrowRight', async ({ page }) => {
	await openNote(page, '> [!NOTE] Plan\n> Blue lake');
	const last = page.locator('.cm-live-callout-last');
	await last.click();
	await page.keyboard.press('End');
	await page.keyboard.press('Control+Shift+ArrowLeft');
	await page.keyboard.press('Control+b');
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.insertText('ime');
	await markdownMode(page);
	await expect(page.locator('.cm-line').last()).toHaveText('> Blue **lime**');
});

test('dragging over styled text keeps the layout and the selection visible inside a callout', async ({ page }) => {
	await openNote(page, '> [!NOTE] Reminder\n> Some **important** words\n> Another line\n\nAfter');
	const position = (word: string, offset: number) => page.locator('.cm-content').evaluate((el, [word, offset]) => {
		const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const node = walk.currentNode;
			if (!node.textContent?.includes(word)) continue;
			const range = document.createRange();
			range.setStart(node, node.textContent.indexOf(word) + offset);
			range.collapse(true);
			const box = range.getBoundingClientRect();
			return { x: box.x, y: box.y + box.height / 2 };
		}
		throw new Error('Missing word');
	}, [word, offset] as const);
	const start = await position('Some', 0);
	const end = await position('Another', 7);
	await page.mouse.move(start.x + 1, start.y);
	await page.mouse.down();
	await page.mouse.move(end.x, end.y, { steps: 8 });
	await page.mouse.up();
	await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toMatch(/Some important words\s+Another/);
	expect(await position('Another', 7)).toEqual(end);
	await expect(page.locator('.cm-selectionLayer')).toHaveCSS('z-index', '1');
	await expect(page.locator('.cm-selectionBackground').first()).toBeVisible();
	await page.keyboard.insertText('New');
	await expect(page.locator('.cm-live-callout-last')).toHaveText('New line');
	await page.keyboard.press('Control+z');
	await expect(page.locator('.cm-live-callout-last')).toHaveText('Another line');
	await expect(page.locator('.cm-live-bold')).toHaveText('important');
});

test('Enter exits an empty bullet, checkbox or number on the same line and keeps the previous item', async ({ page }) => {
	await openNote(page, '- Bread');
	const text = page.locator('.cm-content');
	await text.click();
	await page.keyboard.press('Control+End');
	await page.keyboard.press('Enter');
	await expect(page.locator('.cm-line').last()).toHaveText('- ');
	await page.keyboard.press('Enter');
	await expect(page.locator('.cm-line')).toHaveCount(4);
	await expect(page.locator('.cm-line').last()).toHaveText('');
	await page.keyboard.press('Control+z');
	await expect(page.locator('.cm-line').last()).toHaveText('- ');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Outside');
	await markdownMode(page);
	await expect(page.locator('.cm-line')).toHaveText(['Field notes', '', '- Bread', 'Outside']);
	for (const marker of ['1. ', '- [ ] ', '+ ', '* ']) {
		await page.keyboard.press('Control+End');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		await page.keyboard.type(marker + 'Milk');
		await page.keyboard.press('Enter');
		await page.keyboard.type('   ');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Free text');
		const lines = await page.locator('.cm-line').allTextContents();
		expect(lines.slice(-2)).toEqual([marker + 'Milk', 'Free text']);
	}
});

test('exiting an empty list in a callout keeps the box, and Enter leaves literal code intact', async ({ page }) => {
	await openNote(page, '> [!NOTE] Plan\n> - [ ] One\n> - [ ]');
	const last = page.locator('.cm-live-callout-last');
	await last.click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Still inside');
	await expect(last).toHaveText('Still inside');
	await markdownMode(page);
	await expect(page.locator('.cm-line').last()).toHaveText('> Still inside');
	await page.keyboard.press('Control+End');
	await page.keyboard.insertText('\n\n~~~text\n- ');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Example');
	expect((await page.locator('.cm-line').allTextContents()).slice(-2)).toEqual(['- ', 'Example']);
});

test('a code block keeps its wrapping, typography and text position as the caret enters and leaves', async ({ page }) => {
	await page.setViewportSize({ width: 640, height: 900 });
	const wide = '    const source = "' + 'a long line of code '.repeat(8) + '";';
	await openNote(page, ['```js', wide, '    return 12345;', '```', '', 'After the block'].join('\n'));
	const editor = page.locator('.cm-content');
	const code = page.locator('.cm-live-code-body');
	const after = page.getByText('After the block', { exact: true });
	await after.click();
	const measure = () => code.first().evaluate((line) => {
		const { x, y, width, height } = line.getBoundingClientRect();
		const style = getComputedStyle(line);
		return { x, y, width, height, font: style.fontFamily, size: style.fontSize, background: style.backgroundColor, lineHeight: style.lineHeight };
	});
	const resting = await measure();
	const point = await code.last().evaluate((line) => {
		const text = line.firstChild!;
		const at = text.textContent!.indexOf('3');
		const range = document.createRange();
		range.setStart(text, at);
		range.collapse(true);
		const { x, y, height } = range.getBoundingClientRect();
		return { x, y: y + height / 2 };
	});
	await page.mouse.click(point.x + 0.1, point.y);
	await expect(editor).toBeFocused();
	await page.keyboard.insertText('0');
	await expect(code.last()).toHaveText('return 120345;');
	await expect.poll(measure).toEqual(resting);
	await after.click();
	await expect.poll(measure).toEqual(resting);
	await lockNote(page);
	await expect.poll(measure).toEqual(resting);
	await expect(page.getByRole('button', { name: 'Copy code' })).toHaveCount(1);
});
