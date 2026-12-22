/**
 * Plucked bars: an opt-in soft note when you read a chart (components/readout.tsx)
 * or point at a country. Off by default, because sound nobody asked for is rude.
 * The note is a short Karplus-Strong string (a burst of noise fed through a
 * decaying delay line), pitched on a pentatonic scale by the bar's height, so a
 * sweep across a chart plays a little tune of your listening and never a wrong
 * note. The highest bar, the one in Mint, has a quiet fifth on top. One note per
 * bar you enter; nothing repeats on its own.
 */
import { useEffect, useState } from "react";

const KEY = "soundtrail:sound";
const EVENT = "soundtrail:sound";

function readPref(): boolean {
	try {
		return localStorage.getItem(KEY) === "on";
	} catch {
		return false;
	}
}

export function setSoundPref(on: boolean): void {
	try {
		localStorage.setItem(KEY, on ? "on" : "off");
	} catch {}
	window.dispatchEvent(new Event(EVENT));
	if (!canPlaySound) return;
	// Switching it on is a click, so the browser lets audio start now; play a note as the answer.
	if (on) pluck(0.6);
	else sleep();
}

export function useSoundPref(): boolean {
	const [on, setOn] = useState(readPref);
	useEffect(() => {
		const update = () => setOn(readPref());
		window.addEventListener(EVENT, update);
		return () => window.removeEventListener(EVENT, update);
	}, []);
	return on;
}

export const canPlaySound = typeof window !== "undefined" && "AudioContext" in window;

/** A major pentatonic over two octaves from A3 (220 Hz). */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** The pitch for a bar's height, 0..1. */
export function pitch(height: number): number {
	return 220 * 2 ** (STEPS[Math.round(Math.min(1, Math.max(0, height)) * (STEPS.length - 1))] / 12);
}

const SECONDS = 0.9;
const FADE_SECONDS = 0.08;
/** Every note starts equally loud: the level of its first 0.2 s. */
const LEVEL = 0.17;

/**
 * One plucked string. The delay line holds whole samples, and averaging two neighbours adds half a
 * sample to each round, so the string alone is slightly off; played at `speed` it is on pitch.
 */
export function pluckedString(rate: number, freq: number): { samples: Float32Array<ArrayBuffer>; speed: number } {
	const samples = new Float32Array(Math.floor(rate * SECONDS));
	const period = Math.max(2, Math.round(rate / freq - 0.5));
	const line = new Float32Array(period);
	// Noise from a fixed seed: the same note sounds the same on every visit.
	let seed = 1;
	let mean = 0;
	for (let i = 0; i < period; i++) {
		seed = (seed * 48271) % 2147483647;
		line[i] = (seed / 2147483647) * 2 - 1;
		mean += line[i] / period;
	}
	for (let i = 0; i < period; i++) line[i] -= mean;
	let prev = line[period - 1];
	for (let i = 0; i < samples.length; i++) {
		const k = i % period;
		const v = line[k];
		// Averaging two neighbours is the low-pass that turns noise into a string; 0.996 lets it die away.
		line[k] = 0.996 * 0.5 * (v + prev);
		prev = v;
		samples[i] = v;
	}
	const head = samples.subarray(0, Math.floor(rate * 0.2));
	const loud = LEVEL / Math.sqrt(head.reduce((a, v) => a + v * v, 0) / head.length);
	// Low notes still ring at the end; without the fade they would break off.
	const fade = Math.floor(rate * FADE_SECONDS);
	for (let i = 0; i < samples.length; i++) samples[i] *= loud * Math.min(1, (samples.length - 1 - i) / fade);
	return { samples, speed: (freq * (period + 0.5)) / rate };
}

/** The same bar doesn't sound again within this time, so a hand trembling at its edge doesn't rattle. */
const REST_MS = 120;
const struck = new Map<string, number>();

/** Whether this mark may be plucked (again): not while the pointer keeps coming back to it. */
export function freshStrike(mark: string, now = performance.now()): boolean {
	const last = struck.get(mark);
	if (struck.size > 200) struck.clear();
	struck.set(mark, now);
	return last === undefined || now - last >= REST_MS;
}

let audio: AudioContext | undefined;
/** The browser has let sound start once; from then on it can wake without a click. */
let unlocked = false;
let idle = 0;
/** The note that asked for sound while it was asleep. Only the latest, and only if it is still news. */
let waiting: { height: number; peak: boolean; at: number } | undefined;
const strings = new Map<number, { buffer: AudioBuffer; speed: number }>();

const IDLE_MS = 3000;
const STALE_MS = 300;

function sleep(): void {
	clearTimeout(idle);
	waiting = undefined;
	audio?.suspend().catch(() => {});
}

function wake(): AudioContext {
	if (!audio) {
		// Mixes with the music you are listening to instead of stopping it (iPhone).
		const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
		if (session) session.type = "ambient";
		audio = new AudioContext();
	}
	// Also when it says "running": after a click Chromium starts it that way, and the note still waits here.
	audio.resume().then(
		() => {
			unlocked = true;
			rest();
			const note = waiting;
			waiting = undefined;
			if (note && performance.now() - note.at < STALE_MS) play(note.height, note.peak);
		},
		() => {},
	);
	return audio;
}

/** Nothing to hear for a while: let the device's audio sleep. */
function rest(): void {
	clearTimeout(idle);
	idle = window.setTimeout(sleep, IDLE_MS);
}

// Browsers keep audio asleep until the page has had a click or a key press. With the sound on, the
// first one wakes it, so the first bar after it is heard.
if (typeof window !== "undefined" && canPlaySound) {
	const gestures = ["pointerdown", "pointerup", "keydown"] as const;
	const first = () => {
		if (unlocked) {
			for (const g of gestures) window.removeEventListener(g, first, true);
			return;
		}
		if (!readPref()) return;
		try {
			wake();
		} catch {}
	};
	for (const g of gestures) window.addEventListener(g, first, { capture: true, passive: true });
}

function play(height: number, peak: boolean): void {
	if (!audio) return;
	const freq = pitch(height);
	let string = strings.get(freq);
	if (!string) {
		const { samples, speed } = pluckedString(audio.sampleRate, freq);
		const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
		buffer.copyToChannel(samples, 0);
		string = { buffer, speed };
		strings.set(freq, string);
	}
	const voice = (ratio: number, volume: number) => {
		if (!audio || !string) return;
		const src = audio.createBufferSource();
		src.buffer = string.buffer;
		src.playbackRate.value = string.speed * ratio;
		const gain = audio.createGain();
		gain.gain.value = volume;
		src.connect(gain).connect(audio.destination);
		src.start();
	};
	voice(1, 0.18);
	if (peak) voice(1.5, 0.07);
	rest();
}

/**
 * Plays one note if the switch is on. `height` is 0..1 (the bar's share of
 * the tallest); taller bars sound higher. `peak`: the one in Mint.
 */
export function pluck(height: number, peak = false): void {
	if (!canPlaySound || !readPref()) return;
	try {
		if (audio?.state === "running") play(height, peak);
		else {
			waiting = { height, peak, at: performance.now() };
			wake();
		}
	} catch {
		// Sound is a garnish; never let it break the page.
	}
}
