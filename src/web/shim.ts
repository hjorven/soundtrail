/**
 * Stand-in for the Spicetify global in the browser build.
 *
 * The app page only touches a handful of Spicetify APIs and feature-detects
 * most of them, so this provides React, a toast, the clipboard, and
 * navigation that opens the Spotify web player. Everything Spotify-internal
 * (Liked Songs, right-click menus, playlists, the player) is left undefined;
 * the app already treats those as "not available on this client".
 *
 * Must be imported before anything that renders.
 */
import * as React from "react";
import * as ReactDOM from "react-dom";

const OPEN_SPOTIFY = "https://open.spotify.com";

function openExternal(path: string): void {
	window.open(`${OPEN_SPOTIFY}${path}`, "_blank", "noopener,noreferrer");
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showNotification(message: string, isError = false): void {
	let el = document.getElementById("ls-web-toast");
	if (!el) {
		el = document.createElement("div");
		el.id = "ls-web-toast";
		el.setAttribute("role", "status");
		document.body.appendChild(el);
	}
	el.textContent = message;
	el.classList.toggle("is-error", isError);
	el.classList.add("is-shown");
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => el?.classList.remove("is-shown"), 3000);
}

const noop = () => {};

const shim = {
	React,
	ReactDOM,
	showNotification,
	Player: {
		data: null,
		addEventListener: noop,
		removeEventListener: noop,
		getProgress: () => 0,
		getDuration: () => 0,
		/** No player in the browser: open the item in the Spotify web player instead. */
		playUri: async (uri: string) => {
			const m = uri.match(/^spotify:([a-z]+):([A-Za-z0-9]+)$/);
			if (m) openExternal(`/${m[1]}/${m[2]}`);
		},
	},
	Platform: {
		History: { push: (path: string) => openExternal(path) },
		ClipboardAPI: {
			copy: (text: string) => navigator.clipboard.writeText(text),
		},
	},
};

(globalThis as unknown as { Spicetify: unknown }).Spicetify = shim;
