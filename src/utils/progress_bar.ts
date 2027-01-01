import { SpeedEstimator } from './speed_estimator.js';

// A pause is pointed out once it is both this long and clearly longer than usual.
const MIN_IDLE_TIME_MS = 5000;

/**
 * Displays a progress bar in the terminal with speed and ETA estimates.
 * Updates are throttled to avoid excessive terminal writes.
 *
 * On a terminal the bar also redraws itself while there is no progress, until
 * `close()` is called or the total is reached.
 */
export class ProgressBar {
	private index = 0;
	private nextUpdateTime: number;
	private readonly total: number;
	private readonly timeStep: number;
	private readonly estimator: SpeedEstimator;
	private timer: NodeJS.Timeout | undefined;
	private closed = false;
	// Cursor-control escapes only mean something on a terminal. Captured once so
	// the bar keeps a consistent output style for its whole lifetime.
	private readonly isTTY: boolean;

	constructor(total: number, timeStep = 1000) {
		this.total = total;
		this.timeStep = timeStep;
		this.isTTY = process.stderr.isTTY === true;
		// Don't log on construction; wait one timeStep so a script that
		// constructs and then errors immediately doesn't leave half a line
		// on the terminal.
		// performance.now() is monotonic, so a system clock correction cannot
		// distort the speed.
		const now = performance.now();
		this.nextUpdateTime = now + timeStep;
		this.estimator = new SpeedEstimator(now, Math.min(1000, Math.max(100, timeStep)));
	}

	private log() {
		const { index, total, estimator } = this;
		// A non-positive total has no meaningful percentage; treat it as complete
		// (100%) instead of emitting `NaN %`.
		const progress = total > 0 ? (100 * index) / total : 100;
		let message = `   ${index}/${total} - ${progress.toFixed(2)} %`;

		const idleTime = estimator.getIdleTime(performance.now());
		const typicalGap = estimator.getTypicalGap();
		const speedPerMs = estimator.getSpeed();
		if (speedPerMs !== undefined) {
			const speed = 1000 * speedPerMs;
			let speedString;
			if (speed >= 1e6) {
				speedString = (speed / 1000).toFixed(0) + ' K';
			} else if (speed >= 1e5) {
				speedString = (speed / 1000).toFixed(1) + ' K';
			} else if (speed >= 1e4) {
				speedString = (speed / 1000).toFixed(2) + ' K';
			} else if (speed >= 1e3) {
				speedString = speed.toFixed(0);
			} else if (speed >= 1e2) {
				speedString = speed.toFixed(1);
			} else if (speed >= 1e1) {
				speedString = speed.toFixed(2);
			} else {
				speedString = speed.toFixed(3);
			}

			// Keep counting down while waiting for the next step, but only for as
			// long as such a wait is normal.
			const waited = Math.min(idleTime, typicalGap) / 1000;
			const eta = Math.max(0, (total - index) / speed - waited);
			message += ` - ${speedString}/s - ${formatDuration(roundEta(eta))}`;
		}

		if (!this.closed && idleTime >= Math.max(MIN_IDLE_TIME_MS, 2 * typicalGap)) {
			message += ` - no progress for ${formatDuration(idleTime / 1000)}`;
		}

		// On a terminal the bar is one line rewritten in place. Anywhere else - a
		// redirected log, a CI job, a file - those escapes are just noise, so the
		// same information goes out as plain appended lines instead.
		process.stderr.write(this.isTTY ? `\r\x1b[K${message}` : `${message}\n`);
	}

	public update(value: number) {
		this.index = value;
		const now = performance.now();
		this.estimator.add(value, now);
		this.updateTimer();
		if (now >= this.nextUpdateTime) {
			this.log();
			// Anchor on now (not previous nextUpdateTime) so a long pause
			// between updates does not produce a burst of stderr writes
			// once updates resume.
			this.nextUpdateTime = now + this.timeStep;
		}
	}

	// Without the timer, a pause would leave an outdated line on the terminal.
	// Logs don't get it, because every redraw there is an extra line.
	private updateTimer() {
		const isNeeded = this.isTTY && !this.closed && this.index < this.total;
		if (isNeeded && !this.timer) {
			this.timer = setInterval(() => this.update(this.index), Math.max(100, this.timeStep));
			// Never keep the process alive just to redraw.
			this.timer.unref();
		} else if (!isNeeded && this.timer) {
			clearInterval(this.timer);
			this.timer = undefined;
		}
	}

	public increment(value = 1) {
		this.update(this.index + value);
	}

	/**
	 * Finalizes the bar. Pass `success: false` to keep the actual progress
	 * value instead of forcing it to 100%, which is the right call when the
	 * underlying work failed mid-flight.
	 */
	public close(success = true) {
		this.closed = true;
		this.updateTimer();
		if (success) this.index = this.total;
		this.log();
		// The in-place TTY line has to be terminated; plain output already is.
		if (this.isTTY) process.stderr.write(`\n`);
	}
}

// Long ETAs are never accurate to the second, so don't suggest that they are.
function roundEta(seconds: number): number {
	const step = seconds >= 3600 ? 60 : seconds >= 600 ? 10 : 1;
	return Math.round(seconds / step) * step;
}

function formatDuration(seconds: number): string {
	const s = Math.floor(seconds);
	const twoDigits = (value: number) => String(value % 60).padStart(2, '0');
	return `${Math.floor(s / 3600)}:${twoDigits(Math.floor(s / 60))}:${twoDigits(s)}`;
}
