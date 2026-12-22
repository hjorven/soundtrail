/** One React key per row, also when a list saved earlier still names something twice. */
import { itemKey } from "../data";

/** With the same key twice, React leaves rows of the last period in the list. */
export function rowKeys(list: Parameters<typeof itemKey>[0][]): string[] {
	const seen = new Map<string, number>();
	return list.map((x) => {
		const key = itemKey(x);
		const n = (seen.get(key) ?? 0) + 1;
		seen.set(key, n);
		return n === 1 ? key : `${key}#${n}`;
	});
}
