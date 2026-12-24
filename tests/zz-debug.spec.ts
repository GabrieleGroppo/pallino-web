import { test, type Page } from '@playwright/test';
import { noteText, openNewNote } from './helpers-debug';

async function watch(page: Page) {
	await page.evaluate(() => {
		const log: string[] = ((window as any).__log = []);
		const t0 = performance.now();
		const say = (s: string) => log.push(`${Math.round(performance.now() - t0)} ${s}`);
		(window as any).__say = say;
		const handle = document.querySelector<HTMLElement>('.cm-moveHandle')!;
		const content = document.querySelector<HTMLElement>('.cm-content')!;
		const doc = () => JSON.stringify((content as any).cmTile.root.view.state.doc.toString());
		const view = (content as any).cmTile.root.view;
		const update = view.update.bind(view);
		view.update = (trs: any[]) => {
			for (const t of trs) say(`TR user=${t.annotation(t.constructor.userEvent)} hist=${t.annotation(t.constructor.addToHistory)} doc=${t.docChanged} sel=${!!t.selection} rec=${t.reconfigured} eff=${t.effects.length} ${t.docChanged ? JSON.stringify(t.changes.toJSON()).slice(0, 160) : ''}`);
			const before = handle.hidden;
			const out = update(trs);
			if (handle.hidden !== before) say(`hidden ${before} -> ${handle.hidden} by an update of ${trs.length}`);
			return out;
		};
		const plugin = view.plugins.find((p: any) => p.value?.handle === handle)?.value;
		const told = plugin.update.bind(plugin);
		plugin.update = (u: any) => {
			if (!u.transactions.length) say(`measured flags=${u.flags} geometry=${u.geometryChanged} height=${u.heightChanged} viewport=${u.viewportChanged} docHeight=${view.contentHeight} lines=${JSON.stringify(view.viewportLineBlocks.map((b: any) => b.height))}`);
			told(u);
		};
		const scroller = content.closest('[data-scroller]')!;
		for (const type of ['pointerleave', 'scroll']) scroller.addEventListener(type, () => say(`scroller ${type}`));
		new ResizeObserver(() => say('scrollDOM resized')).observe(view.scrollDOM);
		new MutationObserver(() => say(`handle hidden=${handle.hidden} top=${handle.style.top} class=${handle.className}`)).observe(handle, { attributes: true });
		new ResizeObserver(() => say(`content ${Math.round(content.getBoundingClientRect().width)}x${Math.round(content.getBoundingClientRect().height)}`)).observe(content);
		document.fonts.addEventListener('loadingdone', (e) => say(`fonts ${[...(e as any).fontfaces].map((f: any) => f.family + f.weight).join(',')}`));
		for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'gotpointercapture', 'dragstart', 'pointermove', 'scroll', 'blur'])
			window.addEventListener(type, (e) => say(`${type} on ${(e.target as HTMLElement).className ?? 'window'} ${(e as any).buttons ?? ''} ${(e as any).clientX ?? ''},${(e as any).clientY ?? ''}`), true);
		for (const type of ['beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend', 'keydown'])
			window.addEventListener(type, (e) => say(`${type} ${(e as any).inputType ?? ''} ${(e as any).data ?? (e as any).key ?? ''} before ${doc()}`), true);
	});
}
const dump = async (page: Page, name: string) => console.log(`#### ${name}\n` + (await page.evaluate(() => (window as any).__log.join('\n'))));
const say = (page: Page, s: string) => page.evaluate((s) => (window as any).__say(s), s);

test('drag', async ({ page }) => {
	await openNewNote(page, 'Alpha\n\nBravo\n\nCharlie');
	await watch(page);
	page.setDefaultTimeout(4000);
	const shown = page.locator('.cm-line');
	try {
	for (let turn = 0; turn < 3; turn++) {
		await say(page, `--- turn ${turn}`);
		await shown.filter({ hasText: 'Alpha' }).first().hover();
		await say(page, 'line hovered');
		const grip = page.locator('.cm-moveHandle');
		await grip.hover({ timeout: 5000 }).catch((e) => say(page, 'no grip ' + e.message.slice(0, 80)));
		await say(page, 'grip hovered ' + JSON.stringify(await grip.boundingBox()));
		const target = (await shown.filter({ hasText: 'Charlie' }).first().boundingBox())!;
		await say(page, 'target ' + JSON.stringify(target));
		await page.mouse.down();
		await page.mouse.move(target.x + 40, target.y + target.height * 0.8, { steps: 6 });
		await page.waitForTimeout(300);
		await say(page, 'line hidden=' + (await page.locator('.cm-moveLine').evaluate((e) => (e as HTMLElement).hidden)));
				await page.mouse.up();
		await say(page, 'after ' + JSON.stringify(await noteText(page)) + ' lines ' + JSON.stringify(await shown.allTextContents()));
		await page.waitForTimeout(turn * 500);
	}
	} finally {
	await dump(page, 'drag');
	}
});

for (const [how, wait] of [['insertText', false], ['insertText', true]] as const)
	test(`undo ${how} ${wait}`, async ({ page }) => {
		await openNewNote(page, '> Reminder\n> Some **important** words\n> Another line\n\nAfter');
		await watch(page);
		const at = (word: string, offset: number) => page.locator('.cm-content').evaluate((el, [word, offset]) => {
			const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
			while (walk.nextNode()) {
				const n = walk.currentNode;
				if (!n.textContent?.includes(word)) continue;
				const r = document.createRange();
				r.setStart(n, n.textContent.indexOf(word) + offset);
				r.collapse(true);
				const b = r.getBoundingClientRect();
				return { x: b.x, y: b.y + b.height / 2 };
			}
			throw new Error('Missing');
		}, [word, offset] as const);
		const [a, b] = [await at('Some', 0), await at('Another', 7)];
		await page.mouse.move(a.x + 1, a.y);
		await page.mouse.down();
		await page.mouse.move(b.x, b.y, { steps: 8 });
		await page.mouse.up();
		await page.waitForTimeout(200);
		await page.keyboard[how]('New');
		await say(page, 'written ' + JSON.stringify(await noteText(page)));
		if (wait) await page.waitForTimeout(200);
		for (let i = 1; i < 4; i++) {
			await page.keyboard.press('Control+z');
			await say(page, `undo ${i} ` + JSON.stringify(await noteText(page)));
		}
		await dump(page, `undo ${how} ${wait}`);
	});
