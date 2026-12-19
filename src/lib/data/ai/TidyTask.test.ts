import { afterEach, expect, it, vi } from 'vitest';
import { StateFlow } from '../Flow';
import type { SpaceId } from '../ids';
import { DEFAULT_SETTINGS, type AiMode } from '../settings/AppSettings';
import { dayClock } from '../time/Clock';
import { dateOf } from '$lib/logic/time';
import { activeCore } from '$lib/logic/add/activeCore.svelte';
import { webCore } from '$lib/logic/add/TaskCore';
import { kotlinCore } from '$lib/logic/add/kotlinCore';
import { TidyTask } from './TidyTask';

const clock = dayClock(dateOf(2026, 12, 10));
const written = '📚 rivedere il capitolo #tesi @anna ~15m ;30m';
const rules = webCore.parse(written, [], clock.now()).toTask('p' as SpaceId);

function provider(aiMode: AiMode) {
	return new TidyTask(
		{ load: () => 'test-only' },
		{ observeSettings: () => new StateFlow({ ...DEFAULT_SETTINGS, aiMode, tidyOnSave: true }) },
		{ observeSpaces: () => new StateFlow([{ id: 'p' as SpaceId, name: 'Personal', palette: 0, prompt: '', people: [] }]) },
		{ observeProjects: () => new StateFlow([]) },
		clock
	);
}

afterEach(() => {
	activeCore.use(webCore);
	vi.unstubAllGlobals();
});

it.each(['Off', 'OnDevice'] as const)('never sends a draft with a saved key in %s mode', async mode => {
	const fetch = vi.fn();
	vi.stubGlobal('fetch', fetch);
	const tidy = provider(mode);
	expect((await tidy.onSave()).on).toBe(false);
	expect(await tidy.run(written, rules, [], null)).toEqual({ kind: 'problem', reason: 'disabled' });
	expect(fetch).not.toHaveBeenCalled();
});

it('reuses one Cloud response if the selected engine fails during review', async () => {
	const text = JSON.stringify({ version: 2, title: 'Rivedi il capitolo', day: null, time: null, deadline: null,
		deadlineTime: null, priority: null, location: null, space: 'Personal', project: null });
	const fetch = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));
	vi.stubGlobal('fetch', fetch);
	activeCore.use({ ...kotlinCore, tidy: { ...kotlinCore.tidy!, review: () => { throw Error('test'); } } });
	const tidy = provider('Cloud');
	expect((await tidy.onSave()).on).toBe(true);
	const result = await tidy.run(written, rules, [], null);
	if (result.kind !== 'done') throw Error(result.reason);
	expect(result.tidied.textOnAdd([], clock.now())).toBe('Rivedi il capitolo #tesi @anna ~15m ;30m');
	expect(result.tidied.applyTo(rules, true).source).toBe(written);
	expect(activeCore.current).toBe(webCore);
	expect(fetch).toHaveBeenCalledTimes(1);
});
