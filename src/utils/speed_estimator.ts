type Bin = { duration: number; progress: number; longestGap: number };

const MAX_BINS = 120;
const MIN_BINS = 2;
// Below this, "the largest" and "the second largest" say nothing about outliers.
const MIN_BINS_FOR_OUTLIERS = 4;
const OUTLIER_FACTOR = 2;

// How far back the average reaches, as the largest of these three. Chosen by
// comparing the ETA error across the workloads in speed_estimator.test.ts.
const MIN_MEMORY_MS = 10_000;
const MEMORY_PER_GAP = 4;
const MEMORY_PER_RUNTIME = 0.05;

/**
 * Estimates the current speed of a process from its progress over time.
 *
 * Recent progress counts more than old progress, so the estimate follows when
 * work speeds up or slows down. How quickly it forgets depends on the pauses
 * seen so far, so that regular pauses are averaged in rather than making the
 * estimate jump. A single pause or burst far outside the usual range is ignored
 * until a similar one shows that it is part of the pattern.
 */
export class SpeedEstimator {
	private bins: Bin[] = [];
	private current: Bin = { duration: 0, progress: 0, longestGap: 0 };
	private binDuration: number;
	private index = 0;
	private lastProgressTime: number;

	constructor(startTime: number, binDuration: number) {
		this.lastProgressTime = startTime;
		this.binDuration = binDuration;
	}

	/** Records that `index` was reached at `time` (in ms, from a monotonic clock). */
	add(index: number, time: number): void {
		if (index === this.index) return;
		if (index < this.index) {
			// Going backwards means the work was restarted, so start over.
			this.bins = [];
			this.current = { duration: 0, progress: 0, longestGap: 0 };
			this.index = index;
			this.lastProgressTime = time;
			return;
		}

		const gap = time - this.lastProgressTime;
		const { current } = this;
		current.duration += gap;
		current.progress += index - this.index;
		current.longestGap = Math.max(current.longestGap, gap);
		this.index = index;
		this.lastProgressTime = time;

		if (current.duration >= this.binDuration) {
			this.bins.push(current);
			this.current = { duration: 0, progress: 0, longestGap: 0 };
			if (this.bins.length >= MAX_BINS) this.mergeBins();
		}
	}

	/** Returns the speed in steps per ms, or `undefined` while there is too little data. */
	getSpeed(): number | undefined {
		if (this.bins.length < MIN_BINS) return undefined;

		const bins = withoutOutliers(this.bins);
		const runtime = bins.reduce((sum, bin) => sum + bin.duration, 0);
		const memory = Math.max(MIN_MEMORY_MS, MEMORY_PER_GAP * this.getTypicalGap(), MEMORY_PER_RUNTIME * runtime);

		let age = 0;
		let progress = 0;
		let duration = 0;
		for (let i = bins.length - 1; i >= 0; i--) {
			const bin = bins[i];
			const weight = Math.exp(-(age + bin.duration / 2) / memory);
			progress += weight * bin.progress;
			duration += weight * bin.duration;
			age += bin.duration;
		}
		return progress / duration;
	}

	/** The longest pause that is not a one-off, in ms. */
	getTypicalGap(): number {
		return largestTwo(this.bins.map((bin) => bin.longestGap))[1];
	}

	/** Time since the last progress, in ms. */
	getIdleTime(time: number): number {
		return time - this.lastProgressTime;
	}

	// Halves the resolution, so memory and effort stay bounded for long runs.
	private mergeBins(): void {
		const merged: Bin[] = [];
		for (let i = 0; i < this.bins.length; i += 2) {
			const a = this.bins[i];
			const b = this.bins[i + 1] ?? { duration: 0, progress: 0, longestGap: 0 };
			merged.push({
				duration: a.duration + b.duration,
				progress: a.progress + b.progress,
				longestGap: Math.max(a.longestGap, b.longestGap),
			});
		}
		this.bins = merged;
		this.binDuration *= 2;
	}
}

function largestTwo(values: number[]): [number, number] {
	let first = 0;
	let second = 0;
	for (const value of values) {
		if (value > first) {
			second = first;
			first = value;
		} else if (value > second) {
			second = value;
		}
	}
	return [first, second];
}

// The largest value to accept: a single outlier is cut down to the next largest.
function outlierLimit(values: number[]): number {
	const [first, second] = largestTwo(values);
	return first > OUTLIER_FACTOR * second ? second : Infinity;
}

function withoutOutliers(bins: Bin[]): Bin[] {
	if (bins.length < MIN_BINS_FOR_OUTLIERS) return bins;

	const maxGap = outlierLimit(bins.map((bin) => bin.longestGap));
	const trimmed = bins.map((bin) => ({ ...bin, duration: bin.duration - Math.max(0, bin.longestGap - maxGap) }));

	const maxSpeed = outlierLimit(trimmed.map((bin) => bin.progress / bin.duration));
	return trimmed.map((bin) => ({ ...bin, progress: Math.min(bin.progress, maxSpeed * bin.duration) }));
}
