import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { filesOf, fileAt, openZip, pictureRefs, picturesByPath, withPictures } from './NoteImport';

const A = `${'a'.repeat(64)}.webp`;
const B = `${'b'.repeat(64)}.webp`;
/** [text] with its pictures "a.png" and "b b.png" kept as A and B. */
const kept = (text: string) => withPictures(text, new Map([['a.png', A], ['b b.png', B]]));

describe('the pictures a Markdown file shows', () => {
	it('are found however they are written', () => {
		expect(pictureRefs('![one](a.png) and ![](<b b.png>)')).toEqual(['a.png', 'b b.png']);
		expect(pictureRefs('![x](images/foto%201.png "A title")')).toEqual(['images/foto%201.png']);
		expect(pictureRefs('![x](my photo (1).jpg)')).toEqual(['my photo (1).jpg']);
		expect(pictureRefs('![[Pasted image 2026.png]] ![[x/y.webp|300]] ![[z.png#right|words|40x20]]')).toEqual(['Pasted image 2026.png', 'x/y.webp', 'z.png']);
		expect(pictureRefs('<img src="a.png" width="50%"/> <IMG alt=\'x\' src=\'b.gif\'>')).toEqual(['a.png', 'b.gif']);
		expect(pictureRefs('![x](a.png =300x200)')).toEqual(['a.png']);
		expect(pictureRefs('![](data:image/png;base64,iVBORw0KGgo=)')).toEqual(['data:image/png;base64,iVBORw0KGgo=']);
	});

	it('aren’t in code, on the web, nor other files', () => {
		expect(pictureRefs('`![](a.png)`\n```\n![](a.png)\n```\n![](https://x.y/a.png) ![](//x.y/a.png) ![[A note]] ![[doc.pdf]] [a](a.png) ![](a.pdf)')).toEqual([]);
	});

	it('are each said once', () => {
		expect(pictureRefs('![](a.png)\n![[a.png]]')).toEqual(['a.png']);
	});

	it('take no time to look for, whatever is written', () => {
		const from = performance.now();
		for (const s of ['![', '![](', '![[', '<img ', '![](a (', '![a](b ', '[![](']) pictureRefs(s.repeat(20_000));
		expect(performance.now() - from).toBeLessThan(1500);
	});
});

describe('withPictures', () => {
	it('gives each a line of its own, with its words under it', () => {
		expect(kept('![One](a.png)')).toBe(`![One](img/${A})`);
		expect(kept('Look: ![One](a.png) here')).toBe(`Look: here\n![One](img/${A})`);
		expect(kept('![](a.png) ![x](<b b.png>)')).toBe(`![](img/${A})\n![x](img/${B})`);
		expect(kept('# ![](a.png) Title')).toBe(`# Title\n![](img/${A})`);
	});

	it('keeps them where they are: under an item, in a quote, in a cell', () => {
		expect(kept('- one ![](a.png)\n- two')).toBe(`- one\n  ![](img/${A})\n- two`);
		expect(kept('  1. one ![](a.png)')).toBe(`  1. one\n     ![](img/${A})`);
		expect(kept('- ![](a.png)')).toBe(`![](img/${A})`);
		expect(kept('> [!NOTE] T\n> ![](a.png) words')).toBe(`> [!NOTE] T\n> words\n> ![](img/${A})`);
		expect(kept('| x | y |\n|---|---|\n| ![](a.png) | b |')).toBe(`| x | y |\n|---|---|\n| ![](img/${A}) | b |`);
	});

	it('leaves a file’s name out of the words, and keeps how wide it is', () => {
		expect(kept('![a.png](a.png)\n![A](a.png)\n![image](a.png)')).toBe(`![](img/${A})\n![](img/${A})\n![](img/${A})`);
		expect(kept('![[a.png|352]]')).toBe(`![](img/${A}) <!-- pallino: width=50% -->`);
		expect(kept('![A walk|352x100](a.png)')).toBe(`![A walk](img/${A}) <!-- pallino: width=50% -->`);
		expect(kept('<img src="a.png" alt="A walk" width="30%">')).toBe(`![A walk](img/${A}) <!-- pallino: width=30% -->`);
		expect(kept('![[a.png|2000]]')).toBe(`![](img/${A})`);
	});

	it('keeps the link a picture is in', () => {
		expect(kept('[![Shop](a.png)](https://x.y)')).toBe(`[Shop](https://x.y)\n![Shop](img/${A})`);
	});

	it('changes nothing else: what isn’t there, code, one of Pallino’s own', () => {
		for (const s of ['![x](c.png) words', '`![](a.png)`', '```\n![](a.png)\n```', 'No pictures\n\n  at all  ']) expect(kept(s)).toBe(s);
		const own = `  ![w](img/${A}) <!-- pallino: width=40% -->  `;
		expect(withPictures(own, new Map([[`img/${A}`, A]]))).toBe(own);
	});
});

describe('the files next to a note', () => {
	const files = picturesByPath(['notes/a/n.md', 'notes/a/img/One.PNG', 'notes/pics/two.png', 'notes/pics/tre è.png', 'notes/x/same.png', 'notes/y/same.png', 'notes/four%20.png'].map((path) => ({ path })));
	const at = (ref: string, note = 'notes/a/n.md') => fileAt(files, note, ref)?.path ?? null;

	it('are found from the note, from the folder, and by their name alone', () => {
		expect(at('img/One.PNG')).toBe('notes/a/img/One.PNG');
		expect(at('./img/one.png')).toBe('notes/a/img/One.PNG');
		expect(at('../pics/two.png')).toBe('notes/pics/two.png');
		expect(at('/pics/two.png')).toBe('notes/pics/two.png');
		expect(at('pics/two.png')).toBe('notes/pics/two.png');
		expect(at('two.png')).toBe('notes/pics/two.png');
		expect(at('..\\pics\\two.png')).toBe('notes/pics/two.png');
		// é, as a Mac writes it, and in an address
		expect(at('../pics/tre%20%C3%A8.png')).toBe('notes/pics/tre è.png');
		expect(at('../pics/tre e\u0300.png')).toBe('notes/pics/tre è.png');
		expect(at('../four%20.png')).toBe('notes/four%20.png');
	});

	it('of the same name: the nearest', () => {
		expect(at('same.png', 'notes/y/n.md')).toBe('notes/y/same.png');
		expect(at('same.png', 'notes/x/deep/n.md')).toBe('notes/x/same.png');
	});

	it('aren’t others, nor out of the folder', () => {
		expect(at('three.png')).toBeNull();
		expect(at('../../../../etc/a.png')).toBeNull();
		expect(at('%E0%A4%A.png')).toBeNull();
		expect(at('__proto__')).toBeNull();
	});
});

describe('what is imported', () => {
	it('is the notes and the pictures, not what an app keeps for itself', async () => {
		const all = filesOf(['v/One.md', 'v/two.txt', 'v/img/a.png', 'v/.obsidian/x.md', 'v/.trash/b.md', '__MACOSX/v/._One.md', 'v/node_modules/p/README.md', 'v/data.csv'].map((path) => ({ path, size: 1, read: async () => new Uint8Array() })));
		expect(all.notes.map((f) => f.path)).toEqual(['v/One.md', 'v/two.txt']);
		expect(all.pictures.map((f) => f.path)).toEqual(['v/img/a.png']);
	});

	it('comes out of a zip as it is asked for', async () => {
		const zip = zipSync({ 'v/One.md': strToU8('# One'), 'v/a.png': new Uint8Array([1, 2, 3]), 'v/x.exe': strToU8('no') });
		const files = openZip(zip);
		expect(files.map((f) => f.path)).toEqual(['v/One.md', 'v/a.png', 'v/x.exe']);
		expect([...(await files[1].read())]).toEqual([1, 2, 3]);
	});

	it('is refused when there is far more in it than a folder of notes has', () => {
		const zip = zipSync({ 'a.md': new Uint8Array(3000) });
		expect(() => openZip(zip, { files: 10, bytes: 2000 })).toThrow(/too/i);
		expect(() => openZip(zipSync(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.md`, strToU8('x')]))), { files: 10, bytes: 2000 })).toThrow(/too/i);
		expect(() => openZip(strToU8('not a zip'))).toThrow();
	});
});
