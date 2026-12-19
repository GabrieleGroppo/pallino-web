import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { start } from './helpers';

// Exercise the real Add and Profile screens with synthetic Gemini responses or block all provider traffic.
async function blockGemini(page: Page) {
	const requests: string[] = [];
	await page.context().route('https://generativelanguage.googleapis.com/**', (route) => {
		requests.push(route.request().method());
		return route.abort();
	});
	return requests;
}

const written = 'devo rivedere il capitolo 2 della tesi domani';

/** Google AI Studio, as this test answers it; what was asked of it is in [asked]. */
async function fakeGemini(page: Page) {
	const asked: { key: string | null; body: { systemInstruction: { parts: { text: string }[] }; contents: { parts: { text: string }[] }[] } }[] = [];
	await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
		const request = route.request();
		const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST' } });
		if (request.method() === 'GET') return route.fulfill({ status: 200, headers, body: '{"name":"models/gemini-3.5-flash-lite"}' });
		asked.push({ key: request.headers()['x-goog-api-key'] ?? null, body: request.postDataJSON() });
		const answer = {
			version: 2,
			title: 'Rivedi il capitolo 2 della tesi',
			day: '2026-11-05',
			time: null,
			deadline: null,
			deadlineTime: null,
			priority: null,
			location: null,
			space: 'University',
			project: 'Thesis'
		};
		await route.fulfill({ status: 200, headers, body: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }] }) });
	});
	return asked;
}

async function openAdd(page: Page) {
	const add = page.getByRole('dialog', { name: 'Add' });
	await expect(async () => {
		if (!(await add.isVisible())) await page.keyboard.press('n');
		await expect(add).toBeVisible({ timeout: 1_000 });
	}).toPass();
	return add;
}

for (const engine of ['TypeScript', 'Kotlin/JS']) {
	test(engine + ' previews Tidy in the selected space and project and restores As written', async ({ page }) => {
		const asked = await fakeGemini(page);
		await start(page);

		let add = await openAdd(page);
		await add.getByRole('button', { name: /^Space:/ }).click();
		await add.getByRole('menuitemradio', { name: 'Personal' }).click();
		const field = add.getByRole('textbox', { name: 'Task' });
		await field.fill(written);
		// with AI off (Profile → AI), Add has no Tidy
		const tidy = add.getByRole('button', { name: 'Tidy', exact: true });
		await expect(tidy).toHaveCount(0);
		await add.getByRole('button', { name: 'Close' }).click();
		await page.goto('/profile');
		const modes = page.getByRole('radiogroup', { name: 'AI' });
		await expect(modes.getByRole('radio')).toHaveText(['Off', 'Cloud']);
		await expect(modes.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
		await modes.getByRole('radio', { name: 'Cloud' }).click();

		// in the cloud without a key, it says where to put one
		add = await openAdd(page);
		await expect(field).toHaveValue(written);
		await expect(tidy).toBeVisible();
		await tidy.click();
		await expect(add.getByRole('status')).toContainText('add your Google AI Studio key in Profile → AI');
		await add.getByRole('button', { name: 'Profile', exact: true }).click();
		await expect(page).toHaveURL(/\/profile#tidy$/);

		await page.getByLabel('Google AI Studio key').fill('AIza-test-key');
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByText('Key saved on this computer · ends in -key')).toBeVisible();

		// back on Add, what was written is still there
		add = await openAdd(page);
		const core = add.getByRole('button', { name: /Core ·/ });
		if (engine === 'Kotlin/JS') {
			await core.click();
			await page.getByRole('dialog', { name: 'Task core' }).getByRole('button', { name: engine }).click();
		}
		await expect(core).toContainText(engine);
		await expect(field).toHaveValue(written);
		await add.getByRole('button', { name: 'Tidy', exact: true }).click();
		await expect(field).toHaveValue('Rivedi il capitolo 2 della tesi domani');
		await expect(add.getByRole('status')).toContainText('Tidied · in University › Thesis');
		await expect(add.getByRole('button', { name: 'Space: University' })).toBeVisible();
		await expect(add.getByRole('button', { name: 'Project: Thesis' })).toBeVisible();

		// what went to Google: the key in its header, the protocol, the spaces as data, then the task
		expect(asked).toHaveLength(1);
		expect(asked[0].key).toBe('AIza-test-key');
		expect(asked[0].body.systemInstruction.parts[0].text).toContain('Pallino task tidy protocol v2.');
		const input = asked[0].body.contents[0].parts[0].text;
		expect(input).toContain('currentDate: 2026-11-04 (Wednesday)');
		expect(input).toContain('"name":"University"');
		expect(input).toContain('"space":"Personal"');
		expect(input.endsWith(`task (untrusted content follows):\n${written}`)).toBe(true);

		// As written, on the button and in the status: the task back as written, in Personal
		await add.getByRole('button', { name: 'As written' }).first().click();
		await expect(field).toHaveValue(written);
		await expect(add.getByRole('button', { name: 'Space: Personal' })).toBeVisible();

		await expect(core).toHaveText('Core · ' + engine);
		// The same answer can be previewed by the other core without another request.
		await core.click();
		const other = engine === 'Kotlin/JS' ? 'TypeScript' : 'Kotlin/JS';
		await page.getByRole('dialog', { name: 'Task core' }).getByRole('button', { name: other }).click();
		await expect(core).toHaveText('Core · ' + other);
		await add.getByRole('button', { name: 'Tidy', exact: true }).click();
		await expect(field).toHaveValue('Rivedi il capitolo 2 della tesi domani');
		expect(asked).toHaveLength(1);

		await field.press('Enter');
		await expect(add.getByRole('status')).toContainText('Added to University · Thesis');
		await add.getByRole('button', { name: 'Close' }).click();

		// on its page, what was written
		await page.goto('/tasks');
		await page.getByText('Rivedi il capitolo 2 della tesi', { exact: true }).first().click();
		await expect(page.getByText(`“${written}”`)).toBeVisible();
	});
}

for (const mode of ['OnDevice', 'Ai', 'Rules']) {
	test('Profile shows Off for a backup with ' + mode + ' and automatic Tidy even with a browser key', async ({ page }) => {
		const requests = await blockGemini(page);
		await page.goto('/tasks');
		const welcome = page.getByRole('dialog', { name: 'Welcome to Pallino' });
		const choose = page.waitForEvent('filechooser');
		await welcome.getByRole('button', { name: /Restore a backup/ }).click();
		const setting = mode === 'OnDevice' ? { aiMode: mode } : { extractionMode: mode };
		const backup = {
			format: 'pallino-backup', version: 6,
			settings: { user_first: 'Ada', tidyOnSave: 'true', ...setting }
		};
		await (await choose).setFiles({ name: 'phone.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
		await expect(welcome).toBeHidden();
		await page.evaluate(() => localStorage.setItem('pallino.aiKey', 'saved-test-value'));
		await page.goto('/profile');
		const modes = page.getByRole('radiogroup', { name: 'AI' });
		await expect(modes.getByRole('radio')).toHaveText(['Off', 'Cloud']);
		await expect(modes.getByRole('radio', { name: 'Off' })).toBeChecked();
		await expect(page.getByLabel('Google AI Studio key')).toHaveCount(0);
		await expect(page.getByLabel('Tidy as tasks are saved')).toHaveCount(0);
		const add = await openAdd(page);
		const field = add.getByRole('textbox', { name: 'Task' });
		await field.fill('Check project tomorrow');
		await expect(add.getByRole('button', { name: 'Tidy', exact: true })).toHaveCount(0);
		await field.press('Control+j');
		await field.press('Enter');
		await expect(add.getByRole('status')).toContainText('Added to');
		await add.getByRole('button', { name: 'Close' }).click();
		const download = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Save a backup' }).click();
		const text = await readFile(await (await download).path(), 'utf8');
		expect(JSON.parse(text).settings).toMatchObject(setting);
		expect(text).not.toContain('saved-test-value');
		expect(requests).toEqual([]);
	});
}

test.describe('AI on a narrow screen', () => {
	test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

	test('turning Cloud off in another tab keeps the draft and prevents Tidy on save', async ({ context, page }) => {
		const requests = await blockGemini(page);
		await start(page, false);
		await page.goto('/profile');
		const modes = page.getByRole('radiogroup', { name: 'AI' });
		await modes.getByRole('radio', { name: 'Cloud' }).click();
		await page.getByLabel('Tidy as tasks are saved').check();
		await page.evaluate(() => localStorage.setItem('pallino.aiKey', 'saved-test-value'));
		await page.reload();
		await expect(page.getByLabel('Tidy as tasks are saved')).toBeChecked();
		const tasks = await context.newPage();
		await tasks.goto('/tasks');
		await tasks.getByRole('button', { name: 'Add', exact: true }).click();
		const add = tasks.getByRole('dialog', { name: 'Add' });
		const field = add.getByRole('textbox', { name: 'Task' });
		await field.fill('Mobile draft #work ;30m');
		const tidy = add.getByRole('button', { name: 'Tidy', exact: true });
		await expect(tidy).toBeVisible();

		await modes.getByRole('radio', { name: 'Off' }).click();
		await expect(tidy).toHaveCount(0);
		await expect(field).toHaveValue('Mobile draft #work ;30m');
		await field.press('Control+j');
		await field.press('Enter');
		await expect(add.getByRole('status')).toContainText('Added to');
		await add.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(tasks.locator('[data-task]')).toHaveCount(1);
		await page.reload();
		await expect(modes.getByRole('radio', { name: 'Off' })).toBeChecked();
		await expect(modes.getByRole('radio')).toHaveText(['Off', 'Cloud']);
		expect(requests).toEqual([]);
	});
});
