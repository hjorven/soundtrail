import assert from "node:assert/strict";
import { test } from "node:test";
import {
	ASPECT,
	between,
	dotOrder,
	frameFor,
	inFrame,
	needsDot,
	needsTrip,
	pointOf,
	viewsOf,
	waypoints,
} from "../src/web/ui/map-camera";

const c = (code: string, plays: number, days = 1) => ({ code, plays, days });

/** x is longitude + 180, y is 1.25 * ln(tan(45° + 0.4 lat)) in degrees, down from 84° N. */
const project = (lon: number, lat: number) => {
	const y = (d: number) => (1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * d * Math.PI) / 180)) * 180) / Math.PI;
	return { x: lon + 180, y: y(84) - y(lat) };
};

test("overseas parts and Gibraltar stand on the map, where they are on Earth", () => {
	// Longitude and latitude from an atlas, not from the map's source.
	const places: Record<string, [number, number]> = {
		RE: [55.5, -21.1],
		GP: [-61.5, 16.2],
		MQ: [-61.0, 14.6],
		YT: [45.2, -12.8],
		GF: [-53.1, 3.9],
		GI: [-5.35, 36.14],
		BQ: [-68.3, 12.2],
		SJ: [16, 78.5],
		MT: [14.4, 35.9],
		SG: [103.8, 1.35],
		LU: [6.1, 49.8],
	};
	for (const [code, [lon, lat]] of Object.entries(places)) {
		const [is, want] = [pointOf(code), project(lon, lat)];
		assert.ok(Math.abs(is.x - want.x) < 1.5 && Math.abs(is.y - want.y) < 2.5, `${code} at ${is.x}, ${is.y}`);
	}
});

test("one play far away doesn't widen the first view, and isn't lost", () => {
	const v = viewsOf([c("DE", 5000, 900), c("AU", 1)]);
	assert.deepEqual(v.outside, ["AU"]);
	assert.equal(v.near.w, 40);
	assert.ok(inFrame(v.all, pointOf("AU")) && inFrame(v.all, pointOf("DE")));
});

test("a share of 1% or three days counts, less doesn't", () => {
	assert.deepEqual(viewsOf([c("DE", 990), c("AU", 10)]).outside, []);
	assert.deepEqual(viewsOf([c("DE", 991), c("AU", 9)]).outside, ["AU"]);
	assert.deepEqual(viewsOf([c("DE", 5000), c("AU", 3, 3)]).outside, []);
	assert.deepEqual(viewsOf([c("DE", 5000), c("AU", 3, 2)]).outside, ["AU"]);
});

test("neighbours in view need no second view, and no countries show the world", () => {
	const v = viewsOf([c("DE", 5000, 900), c("AT", 1)]);
	assert.equal(v.near, v.all);
	assert.equal(viewsOf([]).near.w, 360);
	assert.equal(viewsOf([c("ZZ", 5)]).near.w, 360);
});

test("every frame has the same shape", () => {
	for (const codes of [["DE"], ["DE", "AU", "US"], ["CL"], ["RU", "NZ"], ["GI"], []]) {
		const f = frameFor(codes);
		assert.ok(Math.abs(f.w / f.h - ASPECT) < 1e-9);
		for (const code of codes) assert.ok(inFrame(f, pointOf(code)), code);
	}
});

test("small countries get a dot when the frame is wide, large ones never", () => {
	const world = frameFor(["DE", "US", "AU"]);
	const europe = frameFor(["DE"]);
	for (const code of ["LU", "BE", "MT", "SG", "GI"]) assert.ok(needsDot(code, world, 656, 12), code);
	assert.ok(needsDot("MT", europe, 656, 12) && needsDot("GI", europe, 656, 12));
	assert.ok(!needsDot("BE", europe, 656, 12) && !needsDot("US", world, 318, 9));
});

test("the map goes to a picked country only where it can't be made out", () => {
	const world = frameFor(["DE", "US", "AU"]);
	assert.ok(needsTrip(world, "LU") && !needsTrip(world, "US"));
	assert.ok(needsTrip(frameFor(["DE"]), "AU") && !needsTrip(frameFor(["DE"]), "LU"));
	assert.ok(!needsTrip(world, "ZZ"));
});

test("the camera starts and ends exactly on its frames and keeps its shape", () => {
	const [a, b] = [frameFor(["DE"]), frameFor(["AU"])];
	assert.equal(between(a, b, 0), a);
	assert.equal(between(a, b, 1), b);
	for (const [p, q] of [
		[a, b],
		[a, frameFor(["DE", "AU"])],
	]) {
		const near = between(p, q, 1 - 1e-6);
		assert.ok(Math.abs(near.x - q.x) < 0.01 && Math.abs(near.w - q.w) < 0.01);
		const half = between(p, q, 0.5);
		assert.ok(Math.abs(half.w / half.h - ASPECT) < 1e-9 && half.w > p.w && half.w <= 360);
	}
	// Zooming out from Germany never loses Germany.
	const wide = frameFor(["DE", "AU"]);
	for (let t = 0; t <= 1; t += 0.05) assert.ok(inFrame(between(a, wide, t), pointOf("DE")), `t ${t}`);
});

test("the way between stops: evenly spaced, in order, not on the stops", () => {
	const way = waypoints(
		[
			{ x: 0, y: 0 },
			{ x: 30, y: 40 },
			{ x: 30, y: 45 },
		],
		10,
	);
	// 50 long: dots at 10, 20, 30, 40. The second leg is shorter than one gap.
	assert.deepEqual(
		way.map((p) => [Math.round(p.x), Math.round(p.y), p.leg]),
		[
			[6, 8, 1],
			[12, 16, 1],
			[18, 24, 1],
			[24, 32, 1],
		],
	);
});

test("a dot at the end of the map is whole, also where the frame is the whole world", () => {
	// The largest dot is a journey's stop, 5.5 px and its rim, on a map of 250 px.
	const dot = 6.25 / 250;
	for (const codes of [["FJ"], ["FJ", "AU", "NZ"], ["DE", "FJ"], ["DE", "FJ", "US", "WS", "NZ"], ["TO", "FJ"]]) {
		const f = frameFor(codes);
		assert.ok(Math.abs(f.w / f.h - ASPECT) < 1e-9);
		for (const code of codes) {
			const p = pointOf(code);
			assert.ok(p.x - f.x >= dot * f.w - 1e-9 && f.x + f.w - p.x >= dot * f.w - 1e-9, `${code} in ${codes}`);
			assert.ok(p.y - f.y >= dot * f.w && f.y + f.h - p.y >= dot * f.w, `${code} in ${codes}, up and down`);
		}
	}
	// Away from the end nothing changes.
	assert.equal(frameFor(["DE", "US", "AU"]).w, 360);
	assert.equal(frameFor(["DE", "US", "AU"]).x, 0);
});

test("the country with most plays lies on top of its neighbours' dots", () => {
	// By size the smaller one is on top: Malta over Luxembourg over Germany.
	assert.deepEqual(dotOrder(["MT", "DE", "LU"], undefined), ["DE", "LU", "MT"]);
	assert.deepEqual(dotOrder(["DE", "MT", "LU"], "DE"), ["LU", "MT", "DE"]);
});
