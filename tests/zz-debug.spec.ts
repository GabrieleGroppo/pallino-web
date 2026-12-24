import { test } from '@playwright/test';
import { openNewNote } from './helpers';
test('leave', async ({ page }) => {
	await openNewNote(page, 'Alpha\n\nBravo\n\nCharlie');
	await page.evaluate(() => {
		const log: string[] = ((window as any).__log = []);
		const t0 = performance.now();
		const say = ((window as any).__say = (s: string) => log.push(`${Math.round(performance.now() - t0)} ${s}`));
		const name = (e: any) => (e?.tagName ? `${e.tagName}.${String(e.className?.baseVal ?? e.className)}`.slice(0, 50) : String(e));
		for (const type of ['pointerover', 'pointerout', 'pointermove', 'mouseover', 'mouseout', 'mousemove', 'mouseenter', 'resize', 'blur', 'focus', 'visibilitychange'])
			window.addEventListener(type, (e: any) => say(`${type} ${name(e.target)} rel=${name(e.relatedTarget)} ${e.clientX},${e.clientY} s${e.screenX},${e.screenY} id=${e.pointerId} ${e.pointerType} trusted=${e.isTrusted} b=${e.buttons}`), true);
		const scroller = document.querySelector('.cm-content')!.closest('[data-scroller]')!;
		scroller.addEventListener('pointerleave', (e: any) => say(`LEAVE rel=${name(e.relatedTarget)} ${e.clientX},${e.clientY} s${e.screenX},${e.screenY} id=${e.pointerId} ${e.pointerType} under=${name(document.elementFromPoint(e.clientX, e.clientY))} at657=${name(document.elementFromPoint(657, 142))} hover=${[...document.querySelectorAll(':hover')].map(name).join(' > ')} focus=${document.hasFocus()} anim=${document.getAnimations().map((a: any) => a.animationName ?? a.transitionProperty + ' ' + name(a.effect.target)).join()}`));
	});
	await page.evaluate(async () => (window as any).__say('persisted ' + (await navigator.storage.persisted())));
	const say = (s: string) => page.evaluate((s) => (window as any).__say(s), s);
	const handle = page.locator('.cm-moveHandle');
	for (const [word, how] of [['Alpha', 'title'], ['Bravo', 'title'], ['Charlie', 'title'], ['Alpha', 'no title'], ['Alpha', 'slow'], ['Alpha', 'title']]) {
		await say(`--- ${word} ${how}`);
		await handle.evaluate((el, how) => (how === 'no title' ? el.removeAttribute('title') : el.setAttribute('title', 'Drag to move')), how);
		await page.locator('.cm-line').filter({ hasText: word }).first().hover();
		if (how === 'slow') {
			const b = (await handle.boundingBox())!;
			await page.mouse.move(b.x + 12, b.y + 13, { steps: 12 });
		} else await handle.hover({ timeout: 3000 }).catch(() => say('no handle'));
		await page.waitForTimeout(700);
		await say('shown=' + (await handle.isVisible()));
	}
	console.log(await page.evaluate(() => (window as any).__log.join('\n')));
});
