/** A made-up Spotify export: 420 days, short and very long names, travels, two devices, private sessions. */
import { entry } from "../helpers";

/** Markers for what a file holds but the app must neither keep nor send. */
export const SECRET = {
	user: "secret_user_name",
	agent: "SECRET-USER-AGENT",
	/** The full address; the app may keep its first two numbers. */
	ip: "198.51.100.",
	song: "Private song",
	artist: "Private artist",
};

const LONG = "An Orchestra With An Exceptionally Long Name And Several Guests From Everywhere";
/** 95 characters, played on today's date a year ago: "On this day" has little room for a name. */
const LONGEST = "The Symphony Orchestra And Combined Choirs Of The Northern Coast With Their Many Invited Guests";
export const TOP_ARTIST = "AC/DC";
const ARTISTS = [
	TOP_ARTIST,
	LONG,
	"Björk",
	"Donaudampfschifffahrtsgesellschaftskapitänsmützenband",
	"Ω",
	...Array.from({ length: 35 }, (_, i) => `Artist ${i}`),
];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** `days` back from now, 4 plays a day; the same every time apart from the date. */
export function history(days = 420): string {
	const start = Date.now() - days * DAY;
	const plays: object[] = [];
	for (let i = 0; i < days * 4; i++) {
		// The first artists come up most often.
		const a = Math.floor(((i * 7919) % 1000) ** 2 / 25_000);
		const artist = ARTISTS[a % ARTISTS.length];
		const song = `${i % 9 === 0 ? "A song title that goes on and on, with a subtitle (Live in Berlin, 2021 Remaster)" : "Song"} ${(i * 31) % 5} of ${a}`;
		const day = Math.floor(i / 4);
		const away = day % 100 > 92;
		plays.push(
			entry(start + day * DAY + (i % 4) * 5 * HOUR + ((i * 37) % 60) * 60_000, song, artist, i % 10 ? 200_000 : 9000, {
				master_metadata_album_album_name: `Album ${i % 3} of ${a}`,
				conn_country: away ? "PT" : "DE",
				platform: i % 3 ? "ios" : "windows",
				ip_addr: `${SECRET.ip}${(i % 200) + 1}`,
				username: SECRET.user,
				user_agent_decrypted: SECRET.agent,
				reason_start: "trackdone",
				reason_end: "trackdone",
				shuffle: i % 2 === 0,
				skipped: i % 10 === 0,
				offline: false,
				incognito_mode: false,
			}),
		);
	}
	const today = new Date();
	const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate(), 12).getTime();
	for (let i = 0; i < 12; i++) plays.push(entry(yearAgo + i * 240_000, `Movement ${i % 3}`, LONGEST));
	// Often enough to be in every top list if they counted there.
	for (let i = 0; i < 60; i++)
		plays.push(
			entry(Date.now() - (i % 20) * DAY - 3 * HOUR - i * 240_000, SECRET.song, SECRET.artist, 200_000, {
				ip_addr: `${SECRET.ip}250`,
				username: SECRET.user,
				user_agent_decrypted: SECRET.agent,
				incognito_mode: true,
			}),
		);
	return JSON.stringify(plays);
}
