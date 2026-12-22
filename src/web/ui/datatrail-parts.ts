/** Words and a measure that the data trail page shares with its device lanes. */
import { useEffect, useRef, useState } from "react";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import type { DeviceFamily, TrailDevice } from "../../shared/io/data-trail";
import { readableModel } from "../../shared/io/device-names";
import { num } from "./components/format";

export const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "numeric" });
/** "Oct 15 – 24, 2026" where the browser can write a range, both dates in full where it can't. */
export function range(fmt: Intl.DateTimeFormat, from: number, to: number): string {
	try {
		return fmt.formatRange(from, to);
	} catch {
		const a = fmt.format(from);
		const b = fmt.format(to);
		return a === b ? a : `${a} – ${b}`;
	}
}
export const months = (from: number, to: number) => range(monthFmt, from, to);

export const plays = (n: number) => tn(n, "1 play", "{n} plays", num(n));

const FAMILY: Record<DeviceFamily, string> = {
	android: t("Android device"),
	ios: t("iPhone or iPad"),
	windows: t("Windows computer"),
	mac: t("Mac"),
	linux: t("Linux computer"),
	web: t("Web player"),
	playstation: "PlayStation",
	xbox: "Xbox",
	tv: t("TV"),
	cast: "Chromecast",
	speaker: t("Speaker"),
	car: t("Car"),
	watch: t("Watch"),
	unknown: t("Not recorded"),
	other: t("Other device"),
};

export function deviceName(d: TrailDevice): string {
	return d.model ? readableModel(d.model) : FAMILY[d.family];
}

export function deviceDetail(d: TrailDevice): string {
	return [d.model ? FAMILY[d.family] : null, d.systems.join(", ")].filter(Boolean).join(" · ");
}

/** The model as the file has it, where the page shows a name people know instead. */
export const deviceCode = (d: TrailDevice) => (d.model && deviceName(d) !== d.model ? d.model : null);

/** The element's width in pixels, 0 until it is measured. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
	const ref = useRef<T>(null);
	const [width, setWidth] = useState(0);
	useEffect(() => {
		const el = ref.current;
		if (!el || !("ResizeObserver" in window)) return;
		const ro = new ResizeObserver(() => setWidth(el.clientWidth));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	return [ref, width];
}
