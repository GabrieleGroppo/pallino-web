import { afterEach, describe, expect, it, vi } from 'vitest';
import contract from '../../../../core/contracts/tidy.json';
import type { ProjectId, SpaceId } from '$lib/data/ids';
import { DEFAULT_DAY_PARTS } from '$lib/data/settings/AppSettings';
import { activeCore } from '../add/activeCore.svelte';
import { kotlinCore } from '../add/kotlinCore';
import { webCore } from '../add/TaskCore';
import { dayOfMoment, parseIsoDateTime } from '../time';
import { parseTidy } from './TaskTidyProtocol';
import { Tidied, readingOf, tidyDay } from './Tidied';

const now = parseIsoDateTime(contract.now)!;
const space = 'Personal' as SpaceId;
const spaces = contract.spaces.map(s => ({ ...s, prompt: '' }));
afterEach(() => activeCore.use(webCore));

describe.each([webCore, kotlinCore])('$name Tidy', core => {
	it.each(contract.cases)('$name', ({ written, answer, fields, preview }) => {
		activeCore.use(core);
		const parse = core.parse(written, contract.places, now);
		const task = parse.toTask(space);
		const rules = { ...readingOf(task), space, project: parse.projectToken };
		const request = { written, rules, now, zone: 'Europe/Rome', spaces, places: contract.places, ...DEFAULT_DAY_PARTS };
		const receive = () => parseTidy(JSON.stringify(answer), request);
		if (preview == null) {
			expect(receive).toThrow();
			return;
		}
		const response = receive();
		const day = tidyDay(response, task.recurrence ? task.day : null, dayOfMoment(now));
		const ai = { ...response, day };
		const done = new Tidied(written, rules, ai, ai.space as SpaceId, ai.project as ProjectId | null);
		expect(done.disagreements).toEqual(fields);
		expect(done.textOnAdd(contract.places, now)).toBe(preview);
		if (fields.length) expect(done.applyTo(task, false)).toBe(task);
		const saved = done.applyTo(task, true);
		expect(saved).toMatchObject({ title: ai.title, day: ai.day, deadline: ai.deadline });
		if (done.changes(true)) expect(saved.source).toBe(written);
		const reread = core.parse(preview, contract.places, now).toTask(space);
		expect(readingOf(reread)).toEqual(readingOf(saved));
		expect(reread).toMatchObject({ tags: task.tags, who: task.who, reminders: task.reminders,
			durationMinutes: task.durationMinutes, recurrence: task.recurrence });
		expect(activeCore.current).toBe(core);
	});

	it('keeps every minute when a time is inserted before an existing deadline', () => {
		activeCore.use(core);
		const written = 'Call Bob today by tomorrow #work ;30m';
		const task = core.parse(written, [], now).toTask(space);
		const rules = readingOf(task);
		for (let time = 0; time < 1440; time++) {
			const ai = { ...rules, time };
			const text = new Tidied(written, rules, ai).textOnAdd([], now);
			const after = core.parse(text, [], now).toTask(space);
			expect(readingOf(after)).toEqual(ai);
			expect(after.reminders).toEqual(task.reminders);
			expect(after.tags).toEqual(task.tags);
		}
		expect(activeCore.current).toBe(core);
	}, 30_000);
});

it('falls back to the original input when Kotlin preview fails without repeating the request', async () => {
	const review = vi.fn((...args: Parameters<NonNullable<typeof kotlinCore.tidy>['review']>) => ({
		...kotlinCore.tidy!.review(...args), textOnAdd: () => { throw Error('test'); }
	}));
	activeCore.use({ ...kotlinCore, tidy: { ...kotlinCore.tidy!, review } });
	const written = '📚 rivedere il capitolo #tesi @anna ~15m ;30m';
	const rules = readingOf(webCore.parse(written, [], now).toTask(space));
	const result = new Tidied(written, rules, { ...rules, title: 'Rivedi il capitolo' });
	expect(result.textOnAdd([], now)).toBe('Rivedi il capitolo #tesi @anna ~15m ;30m');
	await Promise.resolve();
	expect(activeCore.current).toBe(webCore);
	expect(activeCore.failed).toBe('Kotlin/JS');
	expect(result.written).toBe(written);
});
