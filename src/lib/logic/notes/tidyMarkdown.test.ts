import { describe, expect, it } from 'vitest';
import { sameNote, tidiedNote } from './tidyMarkdown';

const answer = (markdown: string) => JSON.stringify({ version: 1, markdown });

// a note of one's own, its words on lines of their own under the items
const MESSY = `Algoritmo $O\\log n$
1. Si inizializza un intervallo $[L, R]$ uguale a $[1, n]$

  - **(a)** $P < S'$ con $S'$ prefisso di $S[p]$-suffisso  
     si ripete **2)** ponendo $[L, R] = [L, p - 1]$
    - **(c)** $P$ è prefisso di $S[p]$-suffisso  
       $\\Rightarrow P$ occorre in posizione $S[p]$`;
const TIDY = `Algoritmo $O\\log n$

1. Si inizializza un intervallo $[L, R]$ uguale a $[1, n]$
  - **(a)** $P < S'$ con $S'$ prefisso di $S[p]$-suffisso si ripete **2)** ponendo $[L, R] = [L, p - 1]$
  - **(c)** $P$ è prefisso di $S[p]$-suffisso $\\Rightarrow P$ occorre in posizione $S[p]$`;

describe('Tidy Markdown', () => {
	it('takes a note laid out another way', () => {
		expect(tidiedNote(answer(TIDY), MESSY)).toBe(TIDY);
		expect(sameNote('#Title\n* one\n• two\n-[X] done\n1) a', '# Title\n\n- one\n- two\n- [x] done\n\n1. a')).toBe(true);
		expect(sameNote('a **b', 'a **b**')).toBe(true);
		expect(tidiedNote(answer('a\n\n'), 'a')).toBe('a');
	});

	it('takes code laid out another way: its spaces, its fence, its language said', () => {
		for (const [from, to] of [
			['```py\nif a:\nb = 1\n```', '```py\nif a:\n    b = 1\n```'],
			['1. Run\n```sh\n  ls -l\n  cd ..\n```\n2. Done', '1. Run\n   ```sh\n   ls -l\n   cd ..\n   ```\n2. Done'],
			['```\nint a=1;\n\n\nint b;\n```', '```java\nint a = 1;\n\nint b;\n```'],
			['~~~js\na - b\n~~~', '```js\na - b\n```'],
			// lines of code that had no fence
			['Run:\n\n    ls -l | wc\n\nand go on', 'Run:\n\n```sh\nls -l | wc\n```\n\nand go on'],
			['Run:\nls -l\n```\na - b\n```', 'Run:\n```\nls -l\n```\n```\na - b\n```']
		]) expect(sameNote(from, to), `${from} → ${to}`).toBe(true);
	});

	it('takes the same signs written another way', () => {
		expect(sameNote('l’area “A” … 1–2\u00a0m, perché', "l'area \"A\" ... 1-2 m, perche\u0301")).toBe(true);
	});

	it('refuses other words, formulas, code, links and order', () => {
		for (const [from, to] of [
			['teh cat', 'the cat'],
			['one two', 'one'],
			['one', 'one two'],
			['- a\n- b', '- b\n- a'],
			['in 2026', 'in 2027'],
			['$a < b$', '$a > b$'],
			['$a - b$', '$a b$'],
			['$x_1$', '$x1$'],
			['```py\na - b\n```', '```py\na + b\n```'],
			['```py\na - b\n```', '```py\na b\n```'],
			['```py\na - b\n```', 'a - b'],
			['```py\na\n```', '```js\na\n```'],
			['```\na\n```\nw\n```\nb\n```', '```\nb\n```\nw\n```\na\n```'],
			['[a](https://x.y/z)', '[a](https://x.y/w)'],
			['![](img/ab.webp)\nw', 'w'],
			['a (b)?', 'a b']
		]) expect(sameNote(from, to), `${from} → ${to}`).toBe(false);
	});

	it('refuses what is no answer', () => {
		for (const s of ['', 'a', '{}', '{"version":2,"markdown":"a"}', '{"version":1,"markdown":3}', 'null']) expect(tidiedNote(s, 'a')).toBeNull();
	});
});
