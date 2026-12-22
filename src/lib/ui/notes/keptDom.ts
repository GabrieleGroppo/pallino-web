import { EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { watchLook } from './diagrams';

/*
 * What is drawn whole in a note (a diagram, a formula, a table, a callout, a picture, a task) is made once. CodeMirror
 * takes out of the page what is far from sight, and would make it again each time it comes back: a picture read again,
 * a diagram back from its code, a component mounted, under the eyes and at another height for a moment. Here what goes
 * out of the page is put away as it is, and comes back the same.
 */

/** How many are kept out of the page, the last to go. */
const MOST = 60;

interface Made {
	view: EditorView;
	/** Lets go of what is in it (its components, what watches it). */
	gone?: () => void;
}

const made = new WeakMap<HTMLElement, Made>();

function letGo(dom: HTMLElement) {
	made.get(dom)?.gone?.();
	made.delete(dom);
}

class PutAway {
	private away: { widget: WidgetType; dom: HTMLElement }[] = [];
	private readonly unwatch: () => void;

	constructor(view: EditorView) {
		// out of the page nothing knows the colours it would have there
		this.unwatch = watchLook(view.dom, () => this.empty());
	}
	take(widget: WidgetType): HTMLElement | null {
		const at = this.away.findIndex((a) => a.widget.constructor === widget.constructor && a.widget.eq(widget));
		return at < 0 ? null : this.away.splice(at, 1)[0].dom;
	}
	put(widget: WidgetType, dom: HTMLElement) {
		this.away.push({ widget, dom });
		if (this.away.length > MOST) letGo(this.away.shift()!.dom);
	}
	empty() {
		for (const { dom } of this.away.splice(0)) letGo(dom);
	}
	destroy() {
		this.unwatch();
		this.empty();
	}
}

export const putAway = ViewPlugin.fromClass(PutAway);

/** A widget made once, by [make]: what it draws is only what [eq] compares, and its listeners ask the view where they are. */
export abstract class KeptWidget extends WidgetType {
	protected abstract make(view: EditorView): { dom: HTMLElement; gone?: () => void };

	toDOM(view: EditorView): HTMLElement {
		const kept = view.plugin(putAway)?.take(this);
		if (kept) return kept;
		const { dom, gone } = this.make(view);
		made.set(dom, { view, gone });
		return dom;
	}

	destroy(dom: HTMLElement) {
		// an editor that closes has no plugins left: nothing comes back
		const keeper = made.get(dom)?.view.plugin(putAway);
		if (keeper && this.keeps(dom)) keeper.put(this, dom);
		else letGo(dom);
	}

	/** Whether [dom] can come back as it is now. */
	protected keeps(_dom: HTMLElement): boolean {
		return true;
	}
}
