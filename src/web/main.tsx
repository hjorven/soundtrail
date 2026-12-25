/**
 * Entry of the browser app: the language first, then the app (start.tsx). Labels are built when
 * their module loads, so the lines of the page's language have to be there before that.
 */
import "./ui/style.css";
import { LANG, setLines, t } from "../shared/i18n/i18n";
import { LINES } from "./languages";

async function open(): Promise<void> {
	if (LANG !== "en") {
		try {
			setLines(await LINES[LANG]());
		} catch {
			// Without them the page is in English, which beats no page.
		}
	}
	await import("./start");
}

/** The app itself stops waiting for the stored plays after 4 seconds. A logo that stays longer waits for nothing. */
const STUCK_MS = 6000;

/**
 * Says that the start failed, in the place of the logo. The app takes the logo away when it draws
 * its first page: from then on there is nothing here to say, and a late start takes this away too.
 */
function sayStuck(): void {
	const logo = document.querySelector<HTMLElement>(".boot");
	if (!logo) return;
	const text = document.createElement("p");
	text.textContent = t(
		"Soundtrail couldn't start. Check your connection and reload the page. If that doesn't help, try another browser.",
	);
	const button = document.createElement("button");
	button.className = "btn";
	button.textContent = t("Reload");
	button.addEventListener("click", () => location.reload());
	const box = document.createElement("div");
	box.setAttribute("role", "alert");
	box.style.cssText = "max-width: 46ch; padding: 24px; display: grid; gap: 16px; justify-items: start";
	box.append(text, button);
	logo.removeAttribute("aria-hidden");
	logo.replaceChildren(box);
}

open().then(
	() => setTimeout(sayStuck, STUCK_MS),
	(err) => {
		console.error(err);
		sayStuck();
	},
);
