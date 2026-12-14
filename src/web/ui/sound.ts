/**
 * Plucked bars: an opt-in soft note when you point at a bar. Off by default,
 * because sound nobody asked for is rude. The note is a short Karplus-Strong
 * string (a burst of noise fed through a decaying delay line), pitched on a
 * pentatonic scale by the bar's height, so a sweep across a chart plays a
 * little tune of your listening and never a wrong note. One note per bar you
 * enter; nothing repeats on its own.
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
	// Switching it on is a click, so the browser lets audio start now; play a note as the answer.
	if (on && canPlaySound) {
		try {
			audio ??= new AudioContext();
			audio.resume().then(
				() => pluck(0.6),
				() => {},
			);
		} catch {}
	}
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

let audio: AudioContext | undefined;
const strings = new Map<number, AudioBuffer>();

/** A major pentatonic over two octaves from A3 (220 Hz). */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

function stringBuffer(ctx: AudioContext, freq: number): AudioBuffer {
	const rate = ctx.sampleRate;
	const length = Math.floor(rate * 0.9);
	const buffer = ctx.createBuffer(1, length, rate);
	const out = buffer.getChannelData(0);
	const period = Math.max(2, Math.round(rate / freq));
	const line = new Float32Array(period);
	for (let i = 0; i < period; i++) line[i] = Math.random() * 2 - 1;
	let prev = 0;
	for (let i = 0; i < length; i++) {
		const k = i % period;
		const v = line[k];
		// Averaging two neighbours is the low-pass that turns noise into a string; 0.996 lets it die away.
		line[k] = 0.996 * 0.5 * (v + prev);
		prev = v;
		out[i] = v;
	}
	return buffer;
}

/**
 * Plays one note if the switch is on. `height` is 0..1 (the bar's share of
 * the tallest); taller bars sound higher.
 */
export function pluck(height: number): void {
	if (!canPlaySound || !readPref()) return;
	try {
		audio ??= new AudioContext();
		// Browsers keep audio asleep until the page has had a click or key press. Until then stay
		// silent rather than queue notes that would all sound at once on the first click.
		if (audio.state !== "running") {
			audio.resume().catch(() => {});
			return;
		}
		const step = STEPS[Math.round(Math.min(1, Math.max(0, height)) * (STEPS.length - 1))];
		let buffer = strings.get(step);
		if (!buffer) {
			buffer = stringBuffer(audio, 220 * 2 ** (step / 12));
			strings.set(step, buffer);
		}
		const src = audio.createBufferSource();
		src.buffer = buffer;
		const gain = audio.createGain();
		gain.gain.value = 0.18;
		src.connect(gain).connect(audio.destination);
		src.start();
	} catch {
		// Sound is a garnish; never let it break the page.
	}
}
