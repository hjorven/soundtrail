/**
 * The logo that index.html shows while the script loads. React empties the element it stands
 * in, so it moves out first and stays until the app knows which page comes.
 */
let logo: HTMLElement | null = null;

export function keepBootLogo(): void {
	const el = document.querySelector<HTMLElement>("#app .boot");
	if (!el) return;
	// Moving an element restarts its animations: put them where they were. They all started
	// together; finished ones are no longer listed, so none left means the logo is drawn.
	const time = el.getAnimations?.({ subtree: true })[0]?.currentTime;
	document.body.append(el);
	for (const a of el.getAnimations?.({ subtree: true }) ?? []) {
		if (time == null) a.finish();
		else a.currentTime = time;
	}
	logo = el;
}

export function dropBootLogo(): void {
	logo?.remove();
	logo = null;
}
