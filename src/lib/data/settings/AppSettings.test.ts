import { describe, expect, it } from 'vitest';
import { browserAiMode, canRestoreCloudFromKey, DEFAULT_SETTINGS, settingsFromRows, settingsToRows } from './AppSettings';

describe('settings', () => {
	it('keeps the theme under the keys Android saves it with, so a backup moves it (AppTheme.read)', () => {
		expect(settingsFromRows({}).appTheme).toBe('pallino');
		expect(settingsFromRows({ appTheme: 'dracula' }).appTheme).toBe('dracula');
		// one from a newer version: Pallino
		expect(settingsFromRows({ appTheme: 'neon' }).appTheme).toBe('pallino');
		// before themes: Material You's switch, and extra high colour, Fireworks; high colour is low now
		expect(settingsFromRows({ materialYou: 'true' }).appTheme).toBe('you');
		expect(settingsFromRows({ colour: 'extra', lowColour: 'false' }).appTheme).toBe('fireworks');
		expect(settingsFromRows({ colour: 'high', lowColour: 'false' }).appTheme).toBe('pallino');
		expect(settingsFromRows({ lowColour: 'false' }).appTheme).toBe('pallino');
		// what the versions before read is written with it
		expect(settingsToRows({ ...DEFAULT_SETTINGS, appTheme: 'fireworks' })).toMatchObject({ appTheme: 'fireworks', colour: 'extra', lowColour: 'false', materialYou: 'false' });
		expect(settingsToRows({ ...DEFAULT_SETTINGS, appTheme: 'you' })).toMatchObject({ appTheme: 'you', colour: 'low', lowColour: 'true', materialYou: 'true' });
		expect(settingsFromRows(settingsToRows({ ...DEFAULT_SETTINGS, appTheme: 'typewriter' })).appTheme).toBe('typewriter');
	});

	it("keeps the notes' typeface, the theme's unless another is chosen (NoteFont.read)", () => {
		expect(settingsFromRows({}).noteFont).toBe('theme');
		expect(settingsFromRows({ noteFont: 'literata' }).noteFont).toBe('literata');
		expect(settingsFromRows({ noteFont: 'comic' }).noteFont).toBe('theme');
		expect(settingsToRows({ ...DEFAULT_SETTINGS, noteFont: 'quattro' }).noteFont).toBe('quattro');
	});
});

it('keeps the Android local preference through a backup but presents it as Off on the web', () => {
	const legacy: Record<string, string>[] = [{ aiMode: 'OnDevice' }, { extractionMode: 'LocalAi' }, { extractionMode: 'Ai' }];
	for (const rows of legacy) {
		const settings = settingsFromRows({ ...rows, tidyOnSave: 'true' });
		expect(canRestoreCloudFromKey(rows)).toBe(false);
		expect(browserAiMode(settings.aiMode)).toBe('Off');
		expect(settingsToRows(settings).aiMode).toBe('OnDevice');
	}
	expect(browserAiMode(settingsFromRows({ aiMode: 'Cloud' }).aiMode)).toBe('Cloud');
});

it('restores a pre-mode web key only where there is no explicit choice', () => {
	expect(canRestoreCloudFromKey({})).toBe(true);
	expect(canRestoreCloudFromKey({ tidyOnSave: 'true' })).toBe(true);
	expect(canRestoreCloudFromKey({ aiMode: 'Off' })).toBe(false);
	expect(canRestoreCloudFromKey({ aiMode: 'Cloud' })).toBe(false);
	expect(canRestoreCloudFromKey({ extractionMode: 'Rules', tidyOnSave: 'true' })).toBe(false);
	expect(canRestoreCloudFromKey({ aiCloudSteps: '' })).toBe(false);
	expect(canRestoreCloudFromKey({ extractionMode: 'Ai', aiCloudSteps: 'TaskTidy' })).toBe(false);
});
