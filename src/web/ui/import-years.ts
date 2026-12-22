/** Which years of a Spotify export have been read, from the names of its files ("Streaming_History_Audio_2016-2018_0.json"). */

/** The years a history file covers. None for files that don't say (endsong_0.json) or hold no plays (videos). */
export function yearsOf(name: string): number[] {
	const m = /Streaming_History_Audio_(\d{4})(?:-(\d{4}))?(?!\d)/i.exec(name);
	if (!m) return [];
	const from = Number(m[1]);
	const to = Number(m[2] ?? m[1]);
	// Spotify started in 2006; anything else is not a year.
	if (from < 2006 || to < from || to > 2100) return [];
	return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export interface YearsRead {
	/** The file being read. */
	file: string;
	/** Files that are read to the end. */
	done: string[];
}

export const NO_YEARS: YearsRead = { file: "", done: [] };

/** Follows the import's progress: a file is read once the next one starts, or once its plays are being saved. */
export function followYears(was: YearsRead, step: "reading" | "saving", file: string): YearsRead {
	const last = was.file && !was.done.includes(was.file) ? [...was.done, was.file] : was.done;
	// Saving only starts when everything picked in one go has been read.
	if (step === "saving") return was.file ? { file: "", done: last } : was;
	return file === was.file ? was : { file, done: last };
}

/** Every year seen so far, oldest first, and whether a file with it has been read. */
export function yearList({ file, done }: YearsRead): { year: number; read: boolean }[] {
	const read = new Set(done.flatMap(yearsOf));
	return [...new Set([...read, ...yearsOf(file)])]
		.sort((a, b) => a - b)
		.map((year) => ({ year, read: read.has(year) }));
}
