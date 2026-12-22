/**
 * Entry of the browser app: the language first, then the app (start.tsx). Labels are built when
 * their module loads, so on a German page the German lines have to be there before that.
 */
import "./ui/style.css";
import { LANG, setGerman } from "../shared/i18n/i18n";

async function open(): Promise<void> {
	if (LANG === "de") {
		try {
			setGerman((await import("../shared/i18n/de")).DE);
		} catch {
			// Without them the page is in English, which beats no page.
		}
	}
	await import("./start");
}
void open();
