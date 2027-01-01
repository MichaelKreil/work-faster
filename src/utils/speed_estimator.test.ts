import { SpeedEstimator } from './speed_estimator.js';

// Deterministic pseudo-random numbers, so the error limits below are stable.
function createRandom() {
	let seed = 1;
	return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

/**
 * Runs a workload, given as seconds per item, and returns the mean ETA error in
 * percent of the total run time. `from` skips items whose ETA cannot be known
 * yet, e.g. because an unexpected pause is still ahead.
 */
function meanEtaError(durations: number[], from = 0): number {
	const total = durations.reduce((a, b) => a + b, 0);
	const estimator = new SpeedEstimator(0, 1000);
	let time = 0;
	let nextCheck = 1;
	let errors = 0;
	let checks = 0;
	durations.forEach((duration, i) => {
		time += duration;
		estimator.add(i + 1, time * 1000);
		const speed = estimator.getSpeed();
		if (time < nextCheck || speed === undefined || i < from) return;
		nextCheck = time + 1;
		const eta = (durations.length - i - 1) / speed / 1000;
		errors += Math.abs(eta - (total - time));
		checks++;
	});
	return (100 * errors) / checks / total;
}

const repeat = (count: number, seconds: number) => Array<number>(count).fill(seconds);
const create = (count: number, fn: (i: number, progress: number) => number) =>
	Array.from({ length: count }, (_, i) => fn(i, i / count));

describe('SpeedEstimator', () => {
	// The last column is the error of the previous method, a plain average over
	// the last 30 redraws. Limits leave some room above the measured error.
	it.each<[string, number[], number, number, number]>([
		['steady work', repeat(1000, 0.1), 0, 0.1, 0.0],
		['few slow items', repeat(20, 30), 0, 0.1, 0.0],
		['a single long pause', [...repeat(500, 0.1), 120, ...repeat(500, 0.1)], 500, 1, 39.6],
		['a single early pause', [...repeat(50, 0.1), 60, ...repeat(950, 0.1)], 50, 1, 69.2],
		['a fast cached start', [...repeat(900, 0.001), ...repeat(100, 1)], 0, 4, 24.6],
		['short regular pauses', create(1000, (i) => (i % 100 === 99 ? 5 : 0.05)), 0, 13, 7.4],
		['long regular pauses', create(1000, (i) => (i % 100 === 99 ? 30 : 0.05)), 0, 20, 12.8],
		['work that suddenly slows down', [...repeat(500, 0.05), ...repeat(500, 0.5)], 500, 9, 7.5],
		['work that suddenly speeds up', [...repeat(500, 0.5), ...repeat(500, 0.05)], 500, 21, 14.1],
		['work that gradually speeds up', create(1000, (_, p) => 1 / (1 + 9 * p)), 0, 75, 81.2],
		['work that gradually slows down', create(1000, (_, p) => 1 / (10 - 9 * p)), 0, 29, 28.8],
	])('should keep the ETA error within limits for %s', (_name, durations, from, limit) => {
		expect(meanEtaError(durations, from)).toBeLessThan(limit);
	});

	it('should stay accurate for random durations over a long run', () => {
		const random = createRandom();
		expect(
			meanEtaError(
				create(20000, () => 0.2 * random()),
				0,
			),
		).toBeLessThan(2);
	});

	it('should not return a speed before there is enough data', () => {
		const estimator = new SpeedEstimator(0, 1000);
		expect(estimator.getSpeed()).toBeUndefined();
		estimator.add(10, 1000);
		expect(estimator.getSpeed()).toBeUndefined();
		estimator.add(20, 2000);
		expect(estimator.getSpeed()).toBeCloseTo(0.01);
	});

	it('should start over when progress goes backwards', () => {
		const estimator = new SpeedEstimator(0, 1000);
		for (let i = 1; i <= 10; i++) estimator.add(i * 100, i * 1000);
		estimator.add(0, 11_000);
		expect(estimator.getSpeed()).toBeUndefined();
		estimator.add(1, 12_000);
		estimator.add(2, 13_000);
		expect(estimator.getSpeed()).toBeCloseTo(0.001);
	});

	it('should measure idle time from the last real progress', () => {
		const estimator = new SpeedEstimator(0, 1000);
		estimator.add(1, 1000);
		estimator.add(1, 5000);
		expect(estimator.getIdleTime(6000)).toBe(5000);
	});
});
