import { unzipSync } from 'fflate';
import { fencedLines } from '$lib/logic/notes/markdownBlocks';
import { imageLine, imageLineRe, pictureWidth, resizePicture } from '$lib/logic/notes/noteImages';
import { isNoteFile } from './NoteFiles';

/*
 * Notes that come from elsewhere with the pictures they show: a folder of Markdown files, or a zip of one, as Obsidian,
 * Notion, Typora and Pallino itself make them. Their text says where each picture is, in its own way; here it becomes a
 * picture of Pallino's, "![caption](img/<hash>.webp)" on a line of its own.
 */

/** A file to import, read only when it is needed: a folder can hold much more than its notes. */
export interface ImportFile {
	/** With its folders: "vault/notes/One.md". */
	path: string;
	size: number;
	read(): Promise<Uint8Array>;
}

const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i;
/** What an app or a system keeps for itself in a folder: its settings, its trash, a program's packages. */
const NOT_ONES_OWN = /(?:^|\/)(?:\.[^/]*|__MACOSX|node_modules)(?:\/|$)/;

/** The notes and the pictures among [files]. */
export function filesOf(files: readonly ImportFile[]): { notes: ImportFile[]; pictures: ImportFile[] } {
	const ours = files.filter((f) => !NOT_ONES_OWN.test(f.path));
	return { notes: ours.filter((f) => isNoteFile(f.path)), pictures: ours.filter((f) => PICTURE.test(f.path)) };
}

/** The most there is in a zip, of notes and pictures: more isn't a folder of notes, and would fill the memory. */
const MOST = { files: 20_000, bytes: 1_000_000_000 };

/** The files of the zip [bytes]. Throws when it isn't one, or holds more than [most]. */
export function openZip(bytes: Uint8Array, most = MOST): ImportFile[] {
	const files: ImportFile[] = [];
	let all = 0;
	// nothing is unpacked: only what is in it is asked, and how much it would be
	unzipSync(bytes, {
		filter: ({ name, originalSize }) => {
			if (name.endsWith('/')) return false;
			files.push({ path: name.replace(/\\/g, '/'), size: originalSize, read: async () => unzipSync(bytes, { filter: (f) => f.name === name })[name] });
			if (isNoteFile(name) || PICTURE.test(name)) all += originalSize;
			if (files.length > most.files || all > most.bytes) throw new Error('the zip holds too much');
			return false;
		}
	});
	return files;
}

/** The bytes of a "data:…;base64,…" address. */
export function dataBytes(address: string): Uint8Array {
	return Uint8Array.from(atob(address.slice(address.indexOf(',') + 1)), (c) => c.charCodeAt(0));
}

// ---- where a picture is ----

const key = (path: string) => path.normalize('NFC').toLowerCase();
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** [files] by their path, and by their name alone: as an app writes them is not always as the disk does. */
export function picturesByPath<T extends { path: string }>(files: readonly T[]) {
	const paths = new Map<string, T>();
	const names = new Map<string, T[]>();
	for (const f of files) {
		paths.set(key(f.path), f);
		const name = key(nameOf(f.path));
		const same = names.get(name);
		if (same) same.push(f);
		else names.set(name, [f]);
	}
	return { paths, names };
}

/**
 * The file a note at [note] means by [ref]: from its folder, or from one over it (the top of the vault), or else the one
 * of that name, wherever it is; of some, the nearest. Null when there is none.
 */
export function fileAt<T extends { path: string }>(files: ReturnType<typeof picturesByPath<T>>, note: string, ref: string): T | null {
	const written = ref.replace(/\\/g, '/').replace(/^\/+/, '');
	const ways = [written];
	try {
		ways.push(decodeURIComponent(written));
	} catch {
		// a "%" that is only a "%"
	}
	const folders = note.split('/').slice(0, -1);
	for (const way of ways) {
		for (let depth = folders.length; depth >= 0; depth--) {
			const at = joined(folders.slice(0, depth), way);
			const found = at == null ? undefined : files.paths.get(key(at));
			if (found) return found;
		}
	}
	for (const way of ways) {
		const same = files.names.get(key(nameOf(way)));
		if (same) return same.reduce((a, b) => (together(b.path, note) > together(a.path, note) ? b : a));
	}
	return null;
}

/** [path] from [folder]; null when it goes out of what is imported. */
function joined(folder: readonly string[], path: string): string | null {
	const out = [...folder];
	for (const part of path.split('/')) {
		if (part === '..') {
			if (out.pop() == null) return null;
		} else if (part !== '.' && part !== '') out.push(part);
	}
	return out.join('/');
}

/** How many folders [a] and [b] have in common, from the top. */
function together(a: string, b: string): number {
	const x = a.split('/');
	const y = b.split('/');
	let n = 0;
	while (n < Math.min(x.length, y.length) - 1 && x[n] === y[n]) n++;
	return n;
}

// ---- what the text says ----

/** A picture in a line, from [start] to [end], the link it is in too. */
interface Shown {
	start: number;
	end: number;
	/** Its file as the text says it, or a "data:" address. */
	ref: string;
	words: string;
	/** In percent of the page; null, as it comes. */
	width: number | null;
	link: string | null;
}

/** "![words](path "title")", the path in <> or with spaces in it, and "![[path|words|300]]". Bounded: a line can be anything. */
const markdownRe =
	/!\[((?:\\.|[^\]\\]){0,1000})\]\([ \t]*(?:<([^>]{1,1000})>|(data:image\/[\w.+-]{1,20};base64,[\w+/=]+)|((?:[^<>()"\\]|\\.|\([^()]{0,200}\)){1,1000}?))(?:[ \t]+(?:"[^"]{0,1000}"|'[^']{0,1000}'|=(\d{1,5})?(?:x\d{0,5})?))?[ \t]*\)|!\[\[([^\]|#]{1,1000})(?:#[^\]|]{0,200})?((?:\|[^\]|]{0,1000}){0,4})\]\]/g;
const linkEndRe = /\]\(([^()\s]{1,2000})\)/y;
const attributeRe = /\b(src|alt|width)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/** As wide as [px] is of a note's page. */
const ofPage = (px: number) => pictureWidth((px / 704) * 100);

const isPicture = (ref: string) => ref.startsWith('data:image/') || (!/^(?:[a-z][\w+.-]*:|\/\/)/i.test(ref) && PICTURE.test(ref.replace(/[?#].*$/, '')));

/** From where to where [line] is `code`. */
function codeIn(line: string): [number, number][] {
	const runs = [...line.matchAll(/`+/g)];
	const next = new Map<number, number>();
	/** For each run, the next as long: what closes it. */
	const closes: (number | undefined)[] = [];
	for (let i = runs.length - 1; i >= 0; i--) {
		closes[i] = next.get(runs[i][0].length);
		next.set(runs[i][0].length, i);
	}
	const out: [number, number][] = [];
	for (let i = 0; i < runs.length; ) {
		const close = closes[i];
		if (close == null) {
			i++;
			continue;
		}
		out.push([runs[i].index, runs[close].index + runs[close][0].length]);
		i = close + 1;
	}
	return out;
}

/** The pictures from a file in [line], in order. */
function shownIn(line: string): Shown[] {
	if (!line.includes('![') && !/<img\b/i.test(line)) return [];
	const found: Shown[] = [];
	for (const m of line.matchAll(markdownRe)) {
		const wiki = m[6] != null;
		const parts = (wiki ? m[7] : m[1]).split('|');
		// "words|300", "300x200": the last is how wide it is
		const size = parts.length > 1 ? /^\s*(\d{1,5})(?:x\d{1,5})?\s*$/.exec(parts.at(-1)!) : null;
		if (size) parts.pop();
		const px = Number(size?.[1] ?? m[5] ?? 0);
		const path = wiki ? m[6].trim() : m[2] ?? m[3] ?? m[4].trim().replace(/\\([\\()[\]<> _*])/g, '$1');
		found.push({ start: m.index, end: m.index + m[0].length, ref: path, words: parts.join(wiki ? ' ' : '|').replace(/\\([\\[\]])/g, '$1').trim(), width: px > 0 ? ofPage(px) : null, link: null });
	}
	for (let at = line.search(/<img\b/i); at >= 0; ) {
		const end = line.indexOf('>', at);
		if (end < 0) break;
		const said: Record<string, string> = {};
		for (const a of line.slice(at + 4, end).matchAll(attributeRe)) said[a[1].toLowerCase()] ??= (a[2] ?? a[3] ?? a[4]).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
		const wide = /^(\d{1,5})(%?)/.exec(said.width ?? '');
		if (said.src) found.push({ start: at, end: end + 1, ref: said.src.trim(), words: (said.alt ?? '').trim(), width: wide ? (wide[2] ? pictureWidth(Number(wide[1])) : ofPage(Number(wide[1]))) : null, link: null });
		const next = line.slice(end).search(/<img\b/i);
		at = next < 0 ? -1 : end + next;
	}
	const code = codeIn(line);
	let last = 0;
	return found
		.filter((f) => isPicture(f.ref) && !code.some(([a, b]) => f.start < b && f.end > a))
		.sort((a, b) => a.start - b.start)
		.filter((f) => {
			if (f.start < last) return false;
			linkEndRe.lastIndex = f.end;
			const link = line[f.start - 1] === '[' ? linkEndRe.exec(line) : null;
			if (link) Object.assign(f, { start: f.start - 1, end: linkEndRe.lastIndex, link: link[1] });
			last = f.end;
			return true;
		});
}

/** The pictures from a file that [text] shows, as it says them, each once: a path, or the picture itself ("data:…"). */
export function pictureRefs(text: string): string[] {
	const fenced = fencedLines(text);
	return [...new Set(text.split('\n').flatMap((l, i) => (fenced.has(i) ? [] : shownIn(l).map((s) => s.ref))))];
}

/** ">", spaces and the mark of an item, at the start of a line. */
const startRe = /^((?:[ \t]{0,3}>[ \t]?)*)([ \t]*)((?:[-*+]|\d{1,9}[.)]|[a-zA-Z][.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/;

/**
 * [text] with its pictures as Pallino has them: [kept] says the file in img/ of each one, by what the text says of it.
 * Each goes on a line of its own, under the words it was among and as far in as they are; in a cell of a table, where
 * there are no lines, it stays. One that isn't in [kept] is left as it is written.
 */
export function withPictures(text: string, kept: ReadonlyMap<string, string>): string {
	if (kept.size === 0) return text;
	const fenced = fencedLines(text);
	return text
		.split('\n')
		.map((line, i) => {
			if (fenced.has(i)) return line;
			const own = imageLineRe.exec(line)?.[2];
			if (own && kept.get(own) === nameOf(own)) return line;
			const shown = shownIn(line).filter((s) => kept.has(s.ref));
			return shown.length === 0 ? line : withPicturesOf(line, shown, kept);
		})
		.join('\n');
}

function withPicturesOf(line: string, shown: Shown[], kept: ReadonlyMap<string, string>): string {
	const [start, quote, space, mark = ''] = startRe.exec(line)!;
	const cell = line.slice(quote.length).trimStart().startsWith('|');
	const pictures: string[] = [];
	let words = '';
	let at = 0;
	for (const s of shown) {
		const picture = imageLine(kept.get(s.ref)!, caption(s));
		words += line.slice(at, s.start);
		if (cell) words += picture;
		else {
			if (s.link) words += `[${s.words || s.link}](${s.link})`;
			// one space where it was
			else if (/\s$/.test(words)) words = words.trimEnd() + ' ';
			pictures.push(s.width == null ? picture : resizePicture(picture, s.width));
		}
		at = s.end;
		if (!cell && !s.link) while (line[at] === ' ' && /\s$/.test(words)) at++;
	}
	words += line.slice(at);
	if (cell) return words;
	const alone = words.slice(Math.min(words.length, start.length)).trim() === '' && words.trim().length <= start.trim().length;
	if (alone) return pictures.map((p) => quote + space + p).join('\n');
	const under = quote + space + ' '.repeat(mark.replace(/\[[ xX]\][ \t]+$/, '').length);
	return [words.trimEnd(), ...pictures.map((p) => under + p)].join('\n');
}

/** The words of a picture that say something: not its file's name, that some apps write there. */
function caption({ words, ref }: Shown): string {
	const name = key(nameOf(ref.replace(/\\/g, '/')));
	const said = key(words);
	return said === name || said === name.replace(PICTURE, '') || said === 'image' || said === 'img' ? '' : words;
}
