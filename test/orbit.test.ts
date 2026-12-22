import assert from "node:assert/strict";
import { test } from "node:test";
import { coast, orbitPlaces, shortWay, swing } from "../src/web/ui/fx/orbit-math";

const near = (a: number, b: number, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

/** Runs a spin to its end at a frame rate: how far it turned and how long it took (ms). */
function spinAt(hz: number, v: number) {
	let turned = 0;
	let ms = 0;
	while (v && ms < 10_000) {
		const step = coast(v, 1000 / hz);
		turned += step.turned;
		v = step.v;
		ms += 1000 / hz;
	}
	return { turned, ms };
}

test("orbit: a spin goes equally far and long at 30, 60 and 120 Hz", () => {
	const at60 = spinAt(60, 0.006);
	for (const hz of [30, 120, 144]) {
		const other = spinAt(hz, 0.006);
		near(other.turned, at60.turned, 0.01);
		near(other.ms, at60.ms, 1000 / 30);
	}
});

test("orbit: the hardest throw ends within two seconds", () => {
	const v = swing([{ at: 990, by: 50 }], 1000);
	assert.ok(spinAt(60, v).ms <= 2000);
	assert.ok(spinAt(60, swing([{ at: 990, by: -50 }], 1000)).turned < 0);
});

test("orbit: holding still before letting go leaves no swing", () => {
	const moves = [
		{ at: 100, by: 0.2 },
		{ at: 116, by: 0.2 },
	];
	assert.equal(swing(moves, 1616), 0);
	near(swing(moves, 120), 0.4 / 80);
});

test("orbit: the short way round", () => {
	near(shortWay((3 * Math.PI) / 2), -Math.PI / 2);
	near(shortWay(-7), 2 * Math.PI - 7);
	near(shortWay(1), 1);
});

test("orbit: more plays means closer and bigger, and everyone stays on the stage", () => {
	const places = orbitPlaces([400, 300, 100], 800, 380);
	assert.ok(places[0].radius < places[1].radius && places[1].radius < places[2].radius);
	assert.ok(places[0].size > places[1].size && places[1].size > places[2].size);
	near(places[2].radius, 156);
	for (const weights of [
		[5, 5, 5],
		[0, 0, 0],
	])
		for (const p of orbitPlaces(weights, 300, 320)) {
			assert.ok(Number.isFinite(p.radius) && Number.isFinite(p.size) && Number.isFinite(p.speed));
			assert.ok(p.radius + p.size <= 150);
		}
});

/** The free space between the two artists closest to each other. */
const room = (places: ReturnType<typeof orbitPlaces>) =>
	Math.min(
		...places.flatMap((a, i) =>
			places
				.slice(i + 1)
				.map(
					(b) =>
						Math.sqrt(a.radius ** 2 + b.radius ** 2 - 2 * a.radius * b.radius * Math.cos(a.angle - b.angle)) -
						a.size -
						b.size,
				),
		),
	);

test("orbit: equal plays mean equal distance, size and speed", () => {
	for (const [w, h] of [
		[800, 380],
		[300, 380],
	]) {
		const all = orbitPlaces(Array(10).fill(10), w, h);
		assert.equal(new Set(all.map((p) => `${p.radius} ${p.size} ${p.speed}`)).size, 1);
		// Neither "most" nor "least": halfway out.
		assert.ok(all[0].radius > 64 && all[0].radius < Math.min(w, h) / 2 - 34);
		const some = orbitPlaces([9, 7, 7, 7, 4, 4, 1], w, h);
		assert.equal(new Set(some.map((p) => p.radius)).size, 4);
		near(some[1].radius, some[3].radius);
		near(some[4].radius, some[5].radius);
	}
});

test("orbit: equals never lie on each other, wherever they are in the ranking", () => {
	const lists = [
		Array(10).fill(10),
		[...Array(9).fill(10), 1],
		[10, ...Array(9).fill(1)],
		[10, 10, 10, 9, 9, 9, 9, 8, 8, 1],
		[3, 3, 3],
	];
	for (const [w, h] of [
		[800, 380],
		[300, 380],
	])
		for (const list of lists) {
			const places = orbitPlaces(list, w, h);
			assert.ok(room(places) > 0, `${list} on ${w}: ${room(places)}`);
			assert.ok(places.every((p, i) => i === 0 || p.radius >= places[i - 1].radius));
		}
});
