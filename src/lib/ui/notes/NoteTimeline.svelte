<script lang="ts">
	import { inRoom, type OutlinePoint } from '$lib/logic/notes/outline';

	/**
	 * What is in a long note, beside its text on the computer: its headings, each in by its level, a line along them
	 * filled as far as the part being read, and a ball there. A click goes to one. With more headings than fit, the
	 * smaller ones are only those of the part being read. Without [room] beside the text it is a mark for each heading,
	 * at the edge, and the headings come over the text under the pointer or the keyboard.
	 */
	let { points, top, room, onpick }: {
		points: OutlinePoint[];
		/** The line at the top of the screen, from 0. */
		top: number;
		/** The room right of the text, in px. */
		room: number;
		onpick: (line: number) => void;
	} = $props();

	/** A row, and what is over the first and under the last, in px. All are as tall, so nothing is measured as one reads. */
	const ROW = 28;
	const PAD = 14;
	/** From the text to the list, and the least and the most wide it is. */
	const GAP = 44;
	const LEAST = 190;
	const MOST = 256;

	const wide = $derived(room >= GAP + LEAST + 12);
	const width = $derived(wide ? Math.min(MOST, room - GAP - 12) : MOST);

	/** The point the line at the top of the screen is under; -1 before the first. */
	const current = $derived.by(() => {
		let at = -1;
		for (let i = 0; i < points.length && points[i].line <= top; i++) at = i;
		return at;
	});

	let height = $state(0);
	const shown = $derived(inRoom(points, current, height > 0 ? Math.floor((height - 2 * PAD) / ROW) : 24));
	const rows = $derived(shown.filter(Boolean).length);
	/** Where the ball is, down the line: at the middle of its row. */
	const at = $derived((shown.slice(0, Math.max(0, current)).filter(Boolean).length + 0.5) * ROW);
	/** One level alone: none of them is over the others. */
	const flat = $derived(points.every((p) => p.level === points[0].level));

	let list = $state<HTMLDivElement>();
	// more than fit even so: the one being read stays in sight, with some around it
	$effect(() => {
		const y = PAD + at;
		if (!list || 2 * PAD + rows * ROW <= height) return;
		if (y < list.scrollTop + 2 * ROW || y > list.scrollTop + height - 2 * ROW) list.scrollTo({ top: y - height / 2, behavior: 'smooth' });
	});
</script>

<nav class="timeline" class:wide class:flat aria-label="Timeline of the note" bind:clientHeight={height} style:right="{wide ? room - GAP - width : 14}px">
	{#if !wide}
		<div class="marks" aria-hidden="true">
			{#each points as p, i}
				{#if shown[i]}<span class="l{p.level}" class:passed={i < current} class:current={i === current}></span>{/if}
			{/each}
		</div>
	{/if}
	<div class="sheet" style:width="{width}px">
		<div class="list" class:over={2 * PAD + rows * ROW > height} bind:this={list} style:padding-block="{PAD}px" style:--row="{ROW}px">
			<div class="rail" style:height="{rows * ROW}px" aria-hidden="true">
				<span class="read" style:transform="scaleY({current < 0 ? 0 : at})"></span>
				<span class="ball" class:before={current < 0} style:transform="translateY({at}px)"></span>
			</div>
			<ol>
				{#each points as p, i}
					<li class="l{p.level}" class:folded={!shown[i]} class:current={i === current}>
						<button aria-current={i === current ? 'location' : undefined} title={p.text.length > 26 ? p.text : undefined} onclick={() => onpick(p.line)}>{p.text}</button>
					</li>
				{/each}
			</ol>
		</div>
	</div>
</nav>

<style>
	.timeline {
		--on: var(--ink);
		--quiet: color-mix(in srgb, var(--text) 16%, transparent);
		--goes: 0.2s cubic-bezier(0.3, 0, 0.1, 1);
		position: absolute;
		z-index: 3;
		/* level with the first words of the note, and over what floats at its foot */
		top: clamp(16px, 5.5vh, 52px);
		bottom: 96px;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		pointer-events: none;
	}
	.timeline.wide {
		align-items: flex-start;
	}
	.sheet {
		max-height: 100%;
		display: flex;
	}
	.list {
		position: relative;
		flex: 1;
		min-width: 0;
		overflow-x: hidden;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
		pointer-events: auto;
	}
	/* there is more over and under: it goes out softly */
	.list.over {
		mask-image: linear-gradient(transparent, #000 28px calc(100% - 28px), transparent);
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	/* ---- the line, as far as one has read, and the ball there ---- */
	.rail {
		position: absolute;
		left: 8px;
		width: 2px;
		border-radius: 2px;
		background: var(--quiet);
		transition: height var(--goes);
	}
	.read {
		position: absolute;
		top: 0;
		width: 2px;
		height: 1px;
		background: var(--on);
		transform-origin: top;
		transition: transform var(--goes);
	}
	.ball {
		position: absolute;
		top: -5px;
		left: -4px;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--on);
		box-shadow: 0 0 0 4px color-mix(in srgb, var(--on) 18%, transparent);
		transition: transform var(--goes), opacity var(--goes);
	}
	.ball.before {
		opacity: 0;
	}

	/* ---- the headings ---- */
	li {
		height: var(--row);
		overflow: hidden;
		transition: height var(--goes), opacity var(--goes), visibility var(--goes);
	}
	li.folded {
		height: 0;
		opacity: 0;
		visibility: hidden;
	}
	button {
		display: block;
		width: 100%;
		height: var(--row);
		padding: 0 8px 0 26px;
		border: 0;
		border-radius: 8px;
		background: none;
		color: color-mix(in srgb, var(--text) 64%, transparent);
		font-size: 13px;
		line-height: var(--row);
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: color 0.12s ease;
	}
	.l1 button {
		color: var(--text);
		font-weight: 600;
	}
	.flat .l1 button {
		color: color-mix(in srgb, var(--text) 64%, transparent);
		font-weight: 400;
	}
	.l2 button {
		padding-left: 38px;
	}
	.l3 button {
		padding-left: 52px;
		font-size: 12.5px;
	}
	.l4 button {
		padding-left: 66px;
		font-size: 12.5px;
	}
	.timeline .current button {
		color: var(--on);
		font-weight: 600;
	}
	.timeline button:hover {
		color: var(--text);
	}
	button:focus-visible {
		outline: 2px solid var(--on);
		outline-offset: -2px;
	}

	/* ---- no room beside the text: marks at the edge, and the headings on a sheet over it when they are asked for ---- */
	.marks {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		max-height: 100%;
		padding: 10px 4px 10px 14px;
		pointer-events: auto;
	}
	.marks span {
		flex: 0 1 12px;
		min-height: 0;
		display: flex;
		align-items: center;
	}
	.marks span::before {
		content: '';
		width: 8px;
		height: 2px;
		border-radius: 2px;
		background: color-mix(in srgb, var(--text) 26%, transparent);
		transition: background-color 0.15s ease;
	}
	.marks .l1::before {
		width: 20px;
	}
	.marks .l2::before {
		width: 14px;
	}
	.marks .l4::before {
		width: 5px;
	}
	.marks .passed::before {
		background: color-mix(in srgb, var(--on) 60%, transparent);
	}
	.marks .current::before {
		background: var(--on);
		box-shadow: 0 0 0 1px var(--on);
	}
	.timeline:not(.wide) .sheet {
		position: absolute;
		right: 0;
		padding: 0 6px 0 12px;
		border-radius: 16px;
		background: var(--elevated);
		box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 8%, transparent), 0 12px 36px rgba(0, 0, 0, 0.18);
		opacity: 0;
		transform: translateX(8px);
		transition: opacity 0.14s ease, transform 0.14s ease;
	}
	.timeline:not(.wide) .list {
		pointer-events: none;
	}
	.timeline:not(.wide):is(:hover, :has(:focus-visible)) .sheet {
		opacity: 1;
		transform: none;
	}
	.timeline:not(.wide):is(:hover, :has(:focus-visible)) .list {
		pointer-events: auto;
	}
	@media print {
		.timeline {
			display: none;
		}
	}
</style>
