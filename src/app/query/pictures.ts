/** The same result without its picture addresses (`image`), however deep they sit; the very same object when it has none. */
export function withoutPictures<T>(data: T): T {
	if (typeof data !== "object" || data === null) return data;
	if (Array.isArray(data)) {
		const items = data.map(withoutPictures);
		return items.some((x, i) => x !== data[i]) ? (items as T) : data;
	}
	// Dates, maps and the like never hold any.
	if (Object.getPrototypeOf(data) !== Object.prototype) return data;
	const all = Object.entries(data);
	const kept = all.filter(([k]) => k !== "image").map(([k, v]) => [k, withoutPictures(v)] as const);
	const same = kept.length === all.length && kept.every(([, v], i) => v === all[i][1]);
	return same ? data : (Object.fromEntries(kept) as T);
}
