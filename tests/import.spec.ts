import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { lockNote, start, TODAY } from './helpers';

const NOTE = { name: 'Recipe.md', mimeType: 'text/markdown', buffer: Buffer.from('# Tiramisù\n\nMascarpone, eggs, coffee. #food\n') };

test.describe('Import from Notes', () => {
	test('a note goes into the space shown', async ({ page }) => {
		await start(page);
		await page.goto(`/notes?today=${TODAY}`);
		await page.locator('[data-folder]').filter({ hasText: 'Rotaract' }).click();
		await expect(page.getByRole('heading', { name: 'Rotaract', level: 1 })).toBeVisible();
		await page.getByRole('button', { name: 'Notes menu' }).click();
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
		await (await chooser).setFiles(NOTE);
		await expect(page.getByText('Imported 1 note into Rotaract')).toBeVisible();
		// the space shows its folders: the note is in its Loose folder
		await page.locator('[data-folder]').filter({ hasText: 'Loose' }).click();
		await expect(page.locator('[data-note]').filter({ hasText: 'Mascarpone, eggs, coffee.' })).toBeVisible();
	});

	test('of all spaces together, into the one Add writes to; a phone has it too, and the archive doesn’t', async ({ page }) => {
		await start(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`/notes?today=${TODAY}`);
		await page.getByRole('button', { name: 'Notes menu' }).click();
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
		await (await chooser).setFiles(NOTE);
		await expect(page.getByText(/^Imported 1 note into /)).toBeVisible();
		await expect(page.locator('[data-note]').filter({ hasText: 'Mascarpone, eggs, coffee.' })).toBeVisible();
		await page.setViewportSize({ width: 1440, height: 960 });
		await page.goto('/notes?archived=1');
		await expect(page.getByRole('heading', { name: 'Archived notes', level: 1 })).toBeVisible();
		await page.getByRole('button', { name: 'Notes menu' }).click();
		await expect(page.getByRole('menuitem', { name: /Show as/ })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: 'Import', exact: true })).toHaveCount(0);
	});

	/** A picture [width] × [height] of one colour, as a PNG. */
	async function png(page: Page, width: number, height: number, colour: string): Promise<Buffer> {
		const said = await page.evaluate(([width, height, colour]) => {
			const c = Object.assign(document.createElement('canvas'), { width, height });
			const ctx = c.getContext('2d')!;
			ctx.fillStyle = colour;
			ctx.fillRect(0, 0, width, height);
			return c.toDataURL('image/png').split(',')[1];
		}, [width, height, colour] as const);
		return Buffer.from(said, 'base64');
	}

	/** A vault as one keeps it: a note that shows its pictures in each way there is, another with one of the same, what isn't a note. */
	async function vault(page: Page): Promise<Record<string, Buffer>> {
		const [red, blue] = [await png(page, 60, 6, 'red'), await png(page, 40, 10, 'blue')];
		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="10"><rect width="50" height="10" fill="green"/></svg>');
		return {
			'vault/Trip.md': Buffer.from(
				['---', 'tags: [travel, "sea"]', '---', '# Trip to Bari', '', 'The port ![The port](images/red%20one.png) at noon.', '', '- by train ![[blue.png|352]]', '', '<img src="images/plan.svg" alt="A plan">', '', '![Gone](images/none.png)', '', '`![](images/blue.png)` is code'].join('\n')
			),
			'vault/more/Other.md': Buffer.from('Another note\n\n![](../images/red%20one.png)\n'),
			'vault/images/red one.png': red,
			'vault/images/blue.png': blue,
			'vault/images/plan.svg': svg,
			'vault/.obsidian/workspace.md': Buffer.from('# Not a note'),
			'vault/data.csv': Buffer.from('a,b')
		};
	}

	/** The notes of the vault are here, with their pictures. */
	async function came(page: Page) {
		await expect(page.getByText('Imported 2 notes and 3 pictures into Personal. 1 picture wasn’t there', { exact: true })).toBeVisible();
		await expect(page.locator('[data-note]').filter({ hasText: 'Not a note' })).toHaveCount(0);
		await page.locator('[data-note][aria-label="Trip to Bari"]').click();
		await lockNote(page);
		const shown = page.locator('.preview .picture img');
		await expect(shown).toHaveCount(3);
		await expect.poll(() => shown.evaluateAll((all) => (all as HTMLImageElement[]).map((i) => [i.naturalWidth, i.naturalHeight]))).toEqual([[60, 6], [40, 10], [100, 20]]);
		await expect(page.locator('.preview')).toContainText('The port at noon.');
		await expect(page.locator('.preview figcaption').first()).toHaveText('The port');
		await expect(page.locator('.preview')).toContainText('![](images/blue.png) is code');
	}

	const intoPersonal = async (page: Page) => {
		await start(page);
		await page.goto(`/notes?today=${TODAY}`);
		await page.locator('[data-folder]').filter({ hasText: 'Personal' }).click();
		await expect(page.getByRole('heading', { name: 'Personal', level: 1 })).toBeVisible();
		await page.getByRole('button', { name: /All notes/ }).or(page.getByRole('link', { name: /All notes/ })).first().click();
	};

	test('a folder of Markdown comes with the pictures it shows, wherever they are in it', async ({ page }, info) => {
		await intoPersonal(page);
		for (const [path, bytes] of Object.entries(await vault(page))) {
			const at = join(info.outputPath('chosen'), path);
			mkdirSync(dirname(at), { recursive: true });
			writeFileSync(at, bytes);
		}
		await page.getByRole('button', { name: 'Notes menu' }).click();
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('menuitem', { name: 'Import a folder' }).click();
		await (await chooser).setFiles(join(info.outputPath('chosen'), 'vault'));
		await came(page);
	});

	test('its zip does too, and goes out again with them, for other apps and back here', async ({ page }) => {
		await intoPersonal(page);
		const zip = Buffer.from(zipSync(Object.fromEntries(Object.entries(await vault(page)).map(([path, bytes]) => [path, new Uint8Array(bytes)]))));
		const choose = async (name: string, buffer: Buffer) => {
			await page.getByRole('button', { name: 'Notes menu' }).click();
			const chooser = page.waitForEvent('filechooser');
			await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
			await (await chooser).setFiles({ name, mimeType: 'application/zip', buffer });
		};
		await choose('vault.zip', zip);
		await came(page);

		await page.getByRole('button', { name: 'More', exact: true }).click();
		const down = page.waitForEvent('download');
		await page.getByRole('menuitem', { name: 'Save as Markdown' }).click();
		const out = readFileSync(await (await down).path());
		await page.goto(`/notes?today=${TODAY}`);
		await choose('again.zip', out);
		await expect(page.getByText(/^Imported 1 note and 3 pictures into /)).toBeVisible();
	});

	test('notes dropped on the page are imported; one alone says what isn’t with it', async ({ page }) => {
		await intoPersonal(page);
		await page.locator('.scroller').evaluate((el) => {
			const data = new DataTransfer();
			data.items.add(new File(['# Dropped\n\n![](pictures/a.png)\n'], 'Dropped.md', { type: 'text/markdown' }));
			for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
		});
		await expect(page.getByText('Imported 1 note into Personal. 1 picture wasn’t there: import the folder they are in, or a zip of it')).toBeVisible();
		await expect(page.locator('[data-note][aria-label="Dropped"]')).toBeVisible();
		await expect(page.locator('.drop')).toHaveCount(0);
	});
});
