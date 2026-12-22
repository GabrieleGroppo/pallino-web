import type { AppContainer } from '$lib/app/AppContainer';
import type { SpaceId } from '$lib/data/ids';
import type { ImportFile } from '$lib/data/transfer/NoteImport';

/** The files notes are imported from: a note, a zip of notes, or notes with their pictures. */
export const NOTE_FILES = '.md,.markdown,.txt,.pallino,.zip';

/** Whether a folder can be chosen here: on a computer. */
export const takesFolders = (): boolean => 'webkitdirectory' in HTMLInputElement.prototype && matchMedia('(hover: hover)').matches;

const importFile = (file: File, path: string): ImportFile => ({
	path,
	size: file.size,
	read: async () => new Uint8Array(await file.arrayBuffer())
});

/** The files chosen, of a folder with where they are in it. */
export const chosenFiles = (files: Iterable<File>): ImportFile[] => [...files].map((f) => importFile(f, f.webkitRelativePath || f.name));

/** Whether what is dragged is files, or folders, of the computer. */
export const dragsFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;

/** The files dropped, those of the folders among them too. Called in the event itself: after it they can't be asked for. */
export async function droppedFiles(data: DataTransfer): Promise<ImportFile[]> {
	const items = [...data.items].filter((i) => i.kind === 'file').map((i) => ({ entry: i.webkitGetAsEntry(), file: i.getAsFile() }));
	const out: ImportFile[] = [];
	const open = async (entry: FileSystemEntry): Promise<void> => {
		const path = entry.fullPath.replace(/^\//, '');
		if (entry.isFile) out.push(importFile(await new Promise<File>((done, no) => (entry as FileSystemFileEntry).file(done, no)), path));
		else {
			const reader = (entry as FileSystemDirectoryEntry).createReader();
			// it gives some at a time, until there are none
			for (;;) {
				const some = await new Promise<FileSystemEntry[]>((done, no) => reader.readEntries(done, no));
				if (some.length === 0) break;
				for (const e of some) await open(e);
			}
		}
	};
	for (const { entry, file } of items) {
		if (entry) await open(entry);
		else if (file) out.push(importFile(file, file.name));
	}
	return out;
}

const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The notes of [files] go into [space] with the pictures they show: what came, in words. */
export async function importNoteFiles(app: AppContainer, files: readonly ImportFile[], space: { id: SpaceId; name: string }): Promise<string> {
	const { notes, pictures, missing } = await app.transfer.importNotes(files, space.id);
	if (notes === 0) return 'No notes there: Pallino reads .md, .txt and .pallino files, their folder, or a zip of them';
	const came = `Imported ${many(notes, 'note')}${pictures > 0 ? ` and ${many(pictures, 'picture')}` : ''} into ${space.name}`;
	if (missing === 0) return came;
	const alone = files.every((f) => !f.path.includes('/') && !/\.zip$/i.test(f.path));
	return `${came}. ${many(missing, 'picture')} ${missing === 1 ? 'wasn’t' : 'weren’t'} there${alone ? ': import the folder they are in, or a zip of it' : ''}`;
}
