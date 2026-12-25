/**
 * The app itself. Own UI in src/web/ui on top of the shared data layer (providers, storage,
 * import). The shim goes first: shared modules and the JSX factory read the Spicetify global.
 */
import "./shim";
import { createRoot } from "react-dom/client";
import { LANG } from "../shared/i18n/i18n";
import { WebApp } from "./ui/App";
import { watchFaults } from "./ui/report";
import { watchForUpdates } from "./ui/shell/update";
import { startUpkeep } from "./ui/sources/upkeep";

// Screen readers and hyphenation follow the language the texts are in.
document.documentElement.lang = LANG;

watchFaults();
const el = document.getElementById("app");
if (el) createRoot(el).render(<WebApp />);
startUpkeep();

// Installable app that opens offline (public/sw.js) and updates itself. Only in production builds,
// so a development build never serves stale files from the cache.
if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
	watchForUpdates();
}
