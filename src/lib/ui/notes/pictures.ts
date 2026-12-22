import { getContext, setContext } from 'svelte';
import type { AppContainer } from '$lib/app/AppContainer';
import { first } from '$lib/data/Flow';
import { cachedPicture, keepPicture, sha256Hex } from '$lib/data/blobs/PictureCache';
import { imageHash, pictureType } from '$lib/logic/notes/noteImages';

/*
 * The pictures a note's page shows (ui/notes/NotePictures.kt): from this browser if it has them, else from Pallino
 * Cloud, in the note's space there, and kept. A picture whose bytes aren't the ones its name says is never shown nor
 * kept. One the account hasn't yet (on its way from the phone) is its room and its caption, asked again later.
 */

export type PictureState = { kind: 'here'; url: string } | { kind: 'waiting' } | { kind: 'none' };

/** In pixels. */
export interface PictureSize {
	width: number;
	height: number;
}

export interface NotePictures {
	/** Picture [file] ("<sha256>.webp") of the note. */
	load(file: string): Promise<PictureState>;
	/** What this page knows of it already: it is drawn in its place from the start, and nothing moves as it comes. */
	known(file: string): { shown: PictureState; size: PictureSize | null };
	/** Learns the sizes of [files], when the account or this browser said them. */
	ready(files: string[]): Promise<void>;
}

const KEY = Symbol('pallino-note-pictures');

/** The pictures of the note of [space] for what is drawn under this component. */
export function providePictures(app: AppContainer, space: () => string | null): NotePictures {
	return setContext<NotePictures>(KEY, {
		load: (file) => loadPicture(app, space(), file),
		known(file) {
			const url = urls.get(file);
			return { shown: url ? { kind: 'here', url } : { kind: 'waiting' }, size: sizes.get(imageHash(file)) ?? null };
		},
		// only a help: without them a picture takes its room as it comes
		ready: (files) => learnSizes(app, files).catch(() => {})
	});
}

export function notePictures(): NotePictures | null {
	return getContext<NotePictures | undefined>(KEY) ?? null;
}

/** What a picture drawn out of the page's components needs (one in the note's editor, live.ts): [pictures], as context. */
export function picturesContext(pictures: NotePictures): Map<symbol, NotePictures> {
	return new Map([[KEY, pictures]]);
}

/** The sizes known, by hash: a file's name is its bytes, and its size never changes. */
const sizes = new Map<string, PictureSize>();

async function learnSizes(app: AppContainer, files: string[]): Promise<void> {
	const unknown = [...new Set(files.map(imageHash))].filter((h) => !sizes.has(h));
	// what a query takes, and what a note shows at most in one go: the others are asked as they are drawn
	const asked = unknown.slice(0, 400);
	if (asked.length === 0) return;
	const marks = asked.map(() => '?').join(', ');
	const { rows } = await app.db.query(
		`SELECT hash, width, height FROM attachments WHERE hash IN (${marks}) AND width > 0 AND height > 0
		 UNION ALL SELECT hash, width, height FROM blob_sync WHERE hash IN (${marks}) AND width > 0 AND height > 0`,
		[...asked, ...asked]
	);
	for (const [hash, width, height] of rows) sizes.set(String(hash), { width: Number(width), height: Number(height) });
}

/** Object URLs of the pictures shown in this page, and the loads on their way: one each, for the page's life. */
const urls = new Map<string, string>();
const loading = new Map<string, Promise<PictureState>>();

function loadPicture(app: AppContainer, space: string | null, file: string): Promise<PictureState> {
	const url = urls.get(file);
	if (url) return Promise.resolve({ kind: 'here', url });
	let p = loading.get(file);
	if (!p) {
		p = fetchPicture(app, space, file).finally(() => loading.delete(file));
		loading.set(file, p);
	}
	return p;
}

async function fetchPicture(app: AppContainer, space: string | null, file: string): Promise<PictureState> {
	const picture = await readPicture(app, space, file);
	return picture instanceof Blob ? shown(file, picture) : { kind: picture };
}

/** Picture [file] from this browser, or from the account's [space] and kept; 'waiting' when it can come later. */
async function readPicture(app: AppContainer, space: string | null, file: string): Promise<Blob | 'waiting' | 'none'> {
	const here = await cachedPicture(file);
	if (here) return here;
	const account = await first(app.cloud.observeAccount());
	if (account.kind !== 'signedIn' || !space) return 'none';
	const r = await app.cloud.picture(space, file);
	if (!r.ok) return r.error.kind === 'unreachable' || r.error.kind === 'tooManyAttempts' ? 'waiting' : 'none';
	if (!r.value) return 'waiting';
	const bytes = await r.value.arrayBuffer();
	if ((await sha256Hex(bytes)) !== imageHash(file)) return 'none';
	const type = pictureType(file);
	const picture = new Blob([bytes], { type });
	await keepPicture(file, picture, type);
	return picture;
}

/** The bytes of picture [file] of a note of [space], for an export; null when it can't be had. */
export async function pictureBytes(app: AppContainer, space: string | null, file: string): Promise<Uint8Array | null> {
	const picture = await readPicture(app, space, file);
	return picture instanceof Blob ? new Uint8Array(await picture.arrayBuffer()) : null;
}

function shown(file: string, picture: Blob): PictureState {
	const url = urls.get(file) ?? URL.createObjectURL(picture);
	urls.set(file, url);
	return { kind: 'here', url };
}

/** The address of picture [file] if this page has shown it: what printing a note puts in its page. */
export function shownPicture(file: string): string | null {
	return urls.get(file) ?? null;
}
