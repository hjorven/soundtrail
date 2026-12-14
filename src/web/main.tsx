/**
 * Entry of the browser app (GitHub Pages). Own UI in src/web/ui on top of the
 * shared data layer (providers, storage, import). The shim goes first: shared
 * modules and the JSX factory read the Spicetify global.
 */
import "./shim";
import "./ui/style.css";
import { createRoot } from "react-dom/client";
import { WebApp } from "./ui/App";

const el = document.getElementById("app");
if (el) createRoot(el).render(<WebApp />);

// Installable app that opens offline (public/sw.js). Only in production builds,
// so a development build never serves stale files from the cache.
if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
	window.addEventListener("load", () => {
		navigator.serviceWorker.register("sw.js").catch(() => {});
	});
}
