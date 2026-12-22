import { EditorView } from '@codemirror/view';

/* How Live looks. */

export const theme = EditorView.baseTheme({
	// a heading stands apart by its size and the room above it, more than under it; at the top of the note none, and
	// little under another heading. Padding only, never a margin (live.ts)
	'.cm-line.cm-live-h1': { fontSize: '1.75em', fontWeight: '700', lineHeight: '1.25', letterSpacing: '-0.015em', paddingTop: '26px', paddingBottom: '4px' },
	'.cm-line.cm-live-h2': { fontSize: '1.4em', fontWeight: '700', lineHeight: '1.3', letterSpacing: '-0.01em', paddingTop: '20px', paddingBottom: '4px' },
	'.cm-line.cm-live-h3': { fontSize: '1.18em', fontWeight: '600', lineHeight: '1.35', paddingTop: '14px', paddingBottom: '3px' },
	'.cm-line.cm-live-h4': { fontWeight: '600', opacity: '0.78', paddingTop: '10px', paddingBottom: '3px' },
	'.cm-line.cm-live-tight': { paddingTop: '6px' },
	'.cm-line.cm-live-top': { paddingTop: '0' },
	// Keep blank rows compact and tall enough for CodeMirror's vertical selection.
	'.cm-line.cm-live-blank': { lineHeight: '1.15', padding: '0' },
	// an item's room before its words: its bullet, box or number (the line's padding and text-indent, itemLine)
	'.cm-live-dot': { display: 'inline-block', width: '1.5em', textIndent: '0', textAlign: 'center' },
	'.cm-live-dot::before': {
		content: '""',
		display: 'inline-block',
		width: '0.36em',
		height: '0.36em',
		borderRadius: '50%',
		background: 'currentColor',
		verticalAlign: '0.2em'
	},
	'.cm-live-dot.hollow::before': { background: 'transparent', boxShadow: 'inset 0 0 0 1.5px currentColor' },
	'.cm-live-num': { display: 'inline-block', minWidth: '1.5em', textIndent: '0', fontVariantNumeric: 'tabular-nums' },
	'.cm-line.cm-live-li .cm-live-box': { textIndent: '0' },
	// a callout: a pale box in its kind's colour (the tones are in app.css), an edge on the left, its icon and title
	'.cm-line.cm-live-callout, .cm-live-callout-part': {
		background: 'color-mix(in srgb, var(--c-bg) 80%, var(--ground))',
		color: 'var(--callout-text, #1b1b21)',
		boxShadow: 'inset 3px 0 0 var(--c-accent)',
		padding: '0 16px',
		opacity: '1'
	},
	'.cm-line.cm-live-callout-first': {
		borderRadius: '9px 9px 0 0', paddingTop: '12px', paddingBottom: '4px',
		fontWeight: '650', fontSize: '0.92em', color: 'var(--c-accent)', lineHeight: '1.4'
	},
	// code in it: a box of its own in the callout's, behind the words
	'.cm-line.cm-live-callout.cm-live-code': {
		position: 'relative', isolation: 'isolate', padding: '0 28px',
		background: 'color-mix(in srgb, var(--c-bg) 80%, var(--ground))'
	},
	'.cm-line.cm-live-callout.cm-live-code::after': {
		content: '""', position: 'absolute', zIndex: '-1', inset: '0 16px', background: 'color-mix(in srgb, currentColor 7%, transparent)'
	},
	'.cm-line.cm-live-callout.cm-live-code-first': { borderRadius: '0', paddingTop: '7px', paddingRight: '60px' },
	'.cm-line.cm-live-callout.cm-live-code-first::after': { borderRadius: '10px 10px 0 0' },
	'.cm-line.cm-live-callout.cm-live-code-last': { borderRadius: '0', paddingBottom: '6px' },
	'.cm-line.cm-live-callout.cm-live-code-last::after': { borderRadius: '0 0 10px 10px' },
	'.cm-line.cm-live-callout.cm-live-code-last.cm-live-callout-last': { borderRadius: '0 0 9px 9px', paddingBottom: '18px' },
	'.cm-line.cm-live-callout.cm-live-code-last.cm-live-callout-last::after': { bottom: '12px' },
	'.cm-live-callout.cm-live-code-first[data-code-language]::before': { left: '28px', right: '60px' },
	// in the one being written its ">" show, at the edge as on the other lines, and the code's box is after them: "> " is
	// 2.5ch + 8px wide (two letters a quarter larger than the code's, 4px apart), and the rows a long line wraps in stay in
	'.cm-line.cm-live-callout-written.cm-live-code': { paddingLeft: 'calc(24px + 2.5ch)', textIndent: 'calc(-8px - 2.5ch)' },
	'.cm-line.cm-live-callout-written.cm-live-code::after': { left: 'calc(12px + 2.5ch)' },
	'.cm-live-callout-edge': { fontSize: '1.25em', lineHeight: '1', letterSpacing: '4px' },
	// without its space, as wide
	'.cm-live-callout-tight': { letterSpacing: 'calc(8px + 1ch)' },
	'.cm-live-callout-written.cm-live-code-first[data-code-language]::before': { left: 'calc(24px + 2.5ch)', textIndent: '0' },
	'.cm-live-callout.cm-live-code-first .cm-live-copy': { right: '21px' },
	'.cm-live-callout-part': { paddingTop: '4px', paddingBottom: '4px', cursor: 'text' },
	// a heading in a quote or a callout
	'.cm-live-in-h1': { fontSize: '1.4em', fontWeight: '700', lineHeight: '1.5' },
	'.cm-live-in-h2': { fontSize: '1.25em', fontWeight: '700', lineHeight: '1.5' },
	'.cm-live-in-h3': { fontSize: '1.1em', fontWeight: '600' },
	'.cm-live-in-h4': { fontWeight: '600' },
	'.cm-line.cm-live-callout-last, .cm-live-callout-part.cm-live-callout-last': { borderBottomLeftRadius: '9px', borderBottomRightRadius: '9px', paddingBottom: '12px' },
	'.cm-callout-marker': { position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '6px', marginRight: '8px', verticalAlign: '-3px' },
	'.cm-callout-marker[data-placeholder]::after': {
		content: 'attr(data-placeholder)', position: 'absolute', left: 'calc(100% + 8px)', whiteSpace: 'nowrap', cursor: 'text'
	},
	'.cm-callout-marker button': {
		display: 'grid', placeItems: 'center', height: '24px', width: '26px', padding: '0',
		background: 'transparent', border: '0', borderRadius: '6px', color: 'inherit', margin: '-3px 0 -3px -6px'
	},
	'.cm-callout-fold': { display: 'inline-flex', verticalAlign: '-5px', marginLeft: '8px' },
	'.cm-callout-fold button': {
		display: 'grid', placeItems: 'center', height: '24px', width: '26px', padding: '0',
		background: 'transparent', border: '0', borderRadius: '6px', color: 'inherit', opacity: '0.7', cursor: 'pointer'
	},
	'.cm-callout-marker button:hover, .cm-callout-fold button:hover': { background: 'color-mix(in srgb, currentColor 12%, transparent)', opacity: '1' },
	'.cm-callout-marker button[aria-expanded=false] svg, .cm-callout-fold button[aria-expanded=false] svg': { transform: 'rotate(-90deg)' },
	'.cm-live-callout .cm-live-quote': { opacity: '1' },
	'.cm-live-callout .hl, .cm-live-callout .cm-live-highlight': { color: '#1b1b21' },
	// drawn whole: MarkdownBlock's callout
	'.cm-live-callout-wrap': { padding: '0' },
	'.cm-live-callout-box': {
		borderRadius: '9px',
		background: 'color-mix(in srgb, var(--c-bg) 80%, var(--ground))',
		color: 'var(--callout-text, #1b1b21)',
		boxShadow: 'inset 3px 0 0 var(--c-accent)',
		padding: '12px 16px',
		display: 'flex',
		flexDirection: 'column',
		gap: '4px',
		cursor: 'text'
	},
	'.cm-live-callout-head': {
		display: 'flex',
		alignItems: 'center',
		gap: '8px',
		color: 'var(--c-accent)',
		fontWeight: '650',
		fontSize: '0.92em',
		lineHeight: '1.4',
		border: '0',
		background: 'none',
		padding: '0',
		textAlign: 'left',
		width: '100%',
		fontFamily: 'inherit'
	},
	'button.cm-live-callout-head': { cursor: 'pointer' },
	'.cm-live-callout-head svg, .cm-callout-marker svg': { fill: 'none', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' },
	'.cm-live-callout-title': { minWidth: '0' },
	'.cm-live-callout-chevron': { display: 'flex', transition: 'transform 0.15s ease' },
	'.cm-live-callout-chevron.open': { transform: 'rotate(180deg)' },
	// its blocks are MarkdownBlock's: the headings as big as while they are written, the lists as close
	'.cm-live-callout-text h2, .cm-live-callout-text h3, .cm-live-callout-text h4': { padding: '0', lineHeight: '1.5' },
	'.cm-live-callout-text h2': { fontSize: '1.4em' },
	'.cm-live-callout-text h3': { fontSize: '1.25em' },
	'.cm-live-callout-text h4': { fontSize: '1.1em' },
	'.cm-live-callout-text pre': { margin: '4px 0' },
	'.cm-live-callout-box .hl': { background: 'var(--highlight, #ffe07a)', color: '#1b1b21' },
	'.cm-live-callout-box .b': { fontWeight: '700' },
	'.cm-live-callout-box .i': { fontStyle: 'italic' },
	'.cm-live-callout-box .u': { textDecoration: 'underline' },
	'.cm-live-callout-box .s': { textDecoration: 'line-through' },
	'.cm-live-callout-box .code': { fontFamily: 'var(--code-font)', fontSize: '0.9em' },
	'.cm-live-callout-box a': { color: 'inherit' },
	'a.cm-live-link': { color: 'inherit' },
	'.cm-live-picture': { padding: '4px 0', userSelect: 'none' },
	'.cm-content[contenteditable=true] .cm-live-picture': { cursor: 'default' },
	'.cm-live-picture.selected': { position: 'relative', zIndex: '2' },
	'&.cm-picture-selected .cm-selectionLayer': { display: 'none' },
	'&.cm-picture-selected .cm-content': { caretColor: 'transparent' },
	// locked, a link is a link
	'.cm-content[contenteditable=false] [data-href]': { cursor: 'pointer' },
	'.cm-live-mark': { opacity: '0.38' },
	'.cm-live-faint': { opacity: '0.55' },
	'.cm-live-bold': { fontWeight: '700' },
	'.cm-live-italic': { fontStyle: 'italic' },
	'.cm-live-underline, .cm-live-link': { textDecoration: 'underline', textUnderlineOffset: '2px' },
	'.cm-live-strike': { textDecoration: 'line-through' },
	'.cm-live-highlight': { background: 'var(--highlight, #ffe07a)', color: '#1b1b21', borderRadius: '2px' },
	'span.cm-live-code': {
		fontFamily: 'var(--code-font)', fontVariantLigatures: 'none',
		fontSize: '0.9em',
		background: 'color-mix(in srgb, currentColor 12%, transparent)',
		borderRadius: '6px',
		padding: '1px 3px'
	},
	'.cm-live-tag': { fontWeight: '700', background: 'color-mix(in srgb, currentColor 12%, transparent)', borderRadius: '6px', padding: '0 3px' },
	'.cm-live-quote': { opacity: '0.9' },
	'.cm-live-done': { opacity: '0.6', textDecoration: 'line-through' },
	'.cm-line.cm-live-code': {
		fontFamily: 'var(--code-font)', fontVariantLigatures: 'none',
		fontSize: '0.8em',
		lineHeight: '1.6',
		background: 'color-mix(in srgb, currentColor 7%, transparent)',
		padding: '0 12px'
	},
	'.cm-line.cm-live-code-first': {
		position: 'relative', borderTopLeftRadius: '10px', borderTopRightRadius: '10px',
		paddingTop: '7px', paddingRight: '44px'
	},
	'.cm-live-code-first[data-code-language]::before': {
		content: 'attr(data-code-language)', position: 'absolute', top: '7px', left: '12px', right: '44px',
		overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: '0.55', pointerEvents: 'none'
	},
	'.cm-live-code-fence-hidden': { opacity: '0' },
	'.cm-line.cm-live-code-last': { borderBottomLeftRadius: '10px', borderBottomRightRadius: '10px', paddingBottom: '6px' },
	'.cm-line.cm-live-table': { fontFamily: 'var(--code-font)', fontVariantLigatures: 'none', fontSize: '0.85em' },
	'.cm-line.cm-live-rule': {
		backgroundImage: 'linear-gradient(color-mix(in srgb, currentColor 28%, transparent), color-mix(in srgb, currentColor 28%, transparent))',
		backgroundSize: '100% 1.5px',
		backgroundPosition: '0 50%',
		backgroundRepeat: 'no-repeat'
	},
	'.cm-live-bullet': { display: 'inline-block', width: '0.9em' },
	// one line for each quote, down every row, those of one line of text and those of the next
	'.cm-line.cm-live-quoted': {
		paddingLeft: 'calc(var(--quote-from) + var(--quote-room))',
		backgroundImage: 'repeating-linear-gradient(to right, color-mix(in srgb, currentColor 45%, transparent) 0 3px, transparent 3px 18px)',
		backgroundSize: 'var(--quote-room) 100%',
		backgroundPosition: 'var(--quote-from) 0',
		backgroundRepeat: 'no-repeat'
	},
	'.cm-live-quote-mark': { fontFamily: 'var(--code-font)', fontVariantLigatures: 'none', lineHeight: '1' },
	'.cm-live-quote-room': { display: 'inline-block', width: '18px' },
	'.cm-live-box': {
		display: 'inline-block',
		boxSizing: 'border-box',
		width: '0.95em',
		height: '0.95em',
		verticalAlign: '-0.12em',
		margin: '0 0.45em 0 0.1em',
		border: '2px solid currentColor',
		borderRadius: '0.27em',
		cursor: 'pointer'
	},
	'.cm-live-box.done': {
		background:
			"currentColor url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 12.5l4 4 8-9' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center / 100% no-repeat"
	},
	'.cm-live-formula': { cursor: 'text' },
	'.cm-live-formula:not(.drawn), .cm-live-tex': { fontFamily: 'var(--code-font)', fontVariantLigatures: 'none', fontSize: '0.88em' },
	// padding, never a margin: CodeMirror measures what is drawn by its box (see the top)
	'.cm-live-embed': { position: 'relative', padding: '6px 0', cursor: 'text' },
	// Block formulas sit outside .cm-line, where CodeMirror normally hides the browser's second highlight.
	'&:has(.cm-selectionBackground) .katex ::selection': { backgroundColor: 'transparent', color: 'inherit' },
	'.cm-live-embed pre': {
		margin: '0',
		padding: '12px 44px 12px 14px',
		borderRadius: '12px',
		background: 'color-mix(in srgb, currentColor 10%, transparent)',
		overflowX: 'auto',
		fontFamily: 'var(--code-font)', fontVariantLigatures: 'none',
		fontSize: '0.75em',
		lineHeight: '1.5',
		whiteSpace: 'pre'
	},
	'.cm-live-copy': {
		position: 'absolute',
		top: '3px',
		right: '5px',
		width: '30px',
		height: '26px',
		display: 'grid',
		placeItems: 'center',
		border: '0',
		borderRadius: '9px',
		background: 'none',
		color: 'inherit',
		opacity: '0.6',
		cursor: 'pointer'
	},
	'.cm-live-copy:hover, .cm-live-copy.done': { opacity: '1', background: 'color-mix(in srgb, currentColor 10%, transparent)' },
	'.cm-live-math': { overflowX: 'auto', overflowY: 'hidden', padding: '4px 0' },
	'.cm-live-math .katex-display': { margin: '0' },
	'.cm-live-diagram': { textAlign: 'center' },
	'.cm-live-diagram img': { maxWidth: '100%', height: 'auto' },
});
