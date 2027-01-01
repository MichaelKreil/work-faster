import type { WriteStream } from 'node:fs';
import type { MockInstance } from 'vitest';
import { ProgressBar } from './progress_bar.js';

describe('ProgressBar', () => {
	let progressBar: ProgressBar;
	let stderrSpy: MockInstance<WriteStream['write']>;
	const realIsTTY = process.stderr.isTTY;

	beforeEach(() => {
		vi.useFakeTimers();
		stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
		// The output style depends on whether stderr is a terminal, and the bar
		// captures that at construction. Pin it so these tests exercise the
		// in-place TTY rendering regardless of how the suite is run.
		process.stderr.isTTY = true;
		progressBar = new ProgressBar(100, 1000); // total 100, timeStep 1000 ms
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.restoreAllMocks();
		process.stderr.isTTY = realIsTTY;
	});

	it('should initialize with the correct values without writing to stderr', () => {
		expect(progressBar['index']).toBe(0);
		expect(progressBar['total']).toBe(100);
		expect(progressBar['timeStep']).toBe(1000);
		expect(stderrSpy).not.toHaveBeenCalled();
	});

	it('should update progress with update method', () => {
		progressBar.update(50);
		expect(progressBar['index']).toBe(50);
	});

	it('should increment progress with increment method', () => {
		progressBar.increment(5);
		expect(progressBar['index']).toBe(5);
	});

	it('should log output to stderr when update is called at the time step', () => {
		vi.advanceTimersByTime(1000);
		progressBar.update(10);
		expect(stderrSpy).toHaveBeenCalled();
		expect(stderrSpy.mock.calls[stderrSpy.mock.calls.length - 1][0]).toContain('10/100 - 10.00 %');
	});

	it('should throttle updates based on timeStep', () => {
		vi.advanceTimersByTime(1000);
		progressBar.update(10);
		vi.advanceTimersByTime(500); // half of the time step
		progressBar.update(20);
		expect(stderrSpy).toHaveBeenCalledTimes(1); // Only one log due to throttling

		vi.advanceTimersByTime(500); // now a full timeStep has passed
		progressBar.update(30);
		expect(stderrSpy).toHaveBeenCalledTimes(2); // Second log after timeStep elapsed
	});

	it('should log final progress on close', () => {
		progressBar.close();
		expect(progressBar['index']).toBe(100);
		expect(stderrSpy).toHaveBeenCalled();
		expect(stderrSpy.mock.calls[stderrSpy.mock.calls.length - 2][0]).toContain('100/100 - 100.00 %');
		expect(stderrSpy.mock.calls[stderrSpy.mock.calls.length - 1][0]).toStrictEqual('\n');
	});

	it('should keep the actual progress value when close(false) is called', () => {
		progressBar.update(37);
		progressBar.close(false);
		expect(progressBar['index']).toBe(37);
		expect(stderrSpy.mock.calls[stderrSpy.mock.calls.length - 2][0]).toContain('37/100');
	});

	it('should not burst-log after a pause longer than timeStep', () => {
		// Initial constructor log + one log after the first timeStep.
		vi.advanceTimersByTime(1000);
		progressBar.update(10);
		const baseline = stderrSpy.mock.calls.length;

		// Simulate a blocked event loop: time passes, but no timer fires.
		const now = performance.now() + 10_000;
		vi.spyOn(performance, 'now').mockReturnValue(now);

		// Five quick updates after the pause should produce one log, not five.
		progressBar.update(11);
		progressBar.update(12);
		progressBar.update(13);
		progressBar.update(14);
		progressBar.update(15);
		expect(stderrSpy.mock.calls.length).toBe(baseline + 1);
	});

	it('should not produce Infinity when two updates land in the same millisecond', () => {
		// Two qualifying updates with no time advance previously divided by zero.
		vi.advanceTimersByTime(1000);
		progressBar.update(10);
		vi.advanceTimersByTime(1000);
		progressBar.update(20);
		// Force a second log inside the same ms by reaching back into the
		// throttle to bypass the timer guard.
		progressBar['nextUpdateTime'] = performance.now();
		progressBar.update(30);
		const last = stderrSpy.mock.calls[stderrSpy.mock.calls.length - 1][0] as string;
		expect(last).not.toContain('Infinity');
	});

	it('should not emit NaN for a zero total', () => {
		const bar = new ProgressBar(0, 1000);
		bar.close();
		const calls = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
		expect(calls).not.toContain('NaN');
		expect(calls).toContain('0/0 - 100.00 %');
	});

	describe('during pauses', () => {
		const lastLine = () => String(stderrSpy.mock.calls.at(-1)?.[0]);
		const work = (bar: ProgressBar, seconds: number) => {
			for (let i = 0; i < seconds; i++) {
				vi.advanceTimersByTime(1000);
				bar.increment();
			}
		};

		it('should redraw and point out that there is no progress', () => {
			work(progressBar, 10);
			vi.advanceTimersByTime(3000);
			expect(lastLine()).not.toContain('no progress');
			vi.advanceTimersByTime(60_000);
			expect(lastLine()).toContain('10/100 - 10.00 % - 1.000/s - 0:01:29 - no progress for 0:01:03');
		});

		it('should return to a correct ETA right after the pause', () => {
			work(progressBar, 10);
			vi.advanceTimersByTime(600_000);
			work(progressBar, 2);
			vi.advanceTimersByTime(1000);
			expect(lastLine()).toContain('12/100 - 12.00 % - 1.000/s - 0:01:27');
			expect(lastLine()).not.toContain('no progress');
		});

		it('should count down while a slow step is running', () => {
			const bar = new ProgressBar(10, 1000);
			for (let i = 0; i < 4; i++) {
				vi.advanceTimersByTime(30_000);
				bar.increment();
			}
			vi.advanceTimersByTime(15_000);
			expect(lastLine()).toContain('4/10 - 40.00 % - 0.033/s - 0:02:45');
			expect(lastLine()).not.toContain('no progress');
		});

		it('should stop redrawing once it is closed or complete', () => {
			work(progressBar, 2);
			progressBar.close(false);
			const complete = new ProgressBar(2, 1000);
			work(complete, 2);
			const count = stderrSpy.mock.calls.length;
			vi.advanceTimersByTime(60_000);
			expect(stderrSpy.mock.calls.length).toBe(count);
			expect(vi.getTimerCount()).toBe(0);
		});

		it('should not add lines to a log', () => {
			process.stderr.isTTY = false;
			const bar = new ProgressBar(100, 1000);
			work(bar, 2);
			const count = stderrSpy.mock.calls.length;
			vi.advanceTimersByTime(60_000);
			expect(stderrSpy.mock.calls.length).toBe(count);
		});
	});

	it.each([
		[300, '0:05:00'],
		[1234, '0:20:30'],
		[12_345, '3:26:00'],
	])('should round an ETA of %i s to %s', (remaining, expected) => {
		process.stderr.isTTY = false; // No timer, so each update is drawn.
		const bar = new ProgressBar(remaining + 2, 1000);
		for (let i = 0; i < 2; i++) {
			vi.advanceTimersByTime(1000);
			bar.increment();
		}
		expect(String(stderrSpy.mock.calls.at(-1)?.[0])).toContain(`1.000/s - ${expected}`);
	});

	describe('when stderr is not a terminal', () => {
		beforeEach(() => {
			// Node leaves this `undefined` rather than `false` off a terminal;
			// the bar tests for `=== true`, so both take the same branch.
			process.stderr.isTTY = false;
			progressBar = new ProgressBar(100, 1000);
		});

		it('should not emit cursor-control escapes', () => {
			vi.advanceTimersByTime(1000);
			progressBar.update(10);
			progressBar.close();

			const written = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
			expect(written).not.toContain('\r');
			expect(written).not.toContain('\x1b[K');
		});

		it('should emit newline-terminated lines instead of rewriting one', () => {
			vi.advanceTimersByTime(1000);
			progressBar.update(10);

			const last = String(stderrSpy.mock.calls[stderrSpy.mock.calls.length - 1][0]);
			expect(last).toContain('10/100 - 10.00 %');
			expect(last.endsWith('\n')).toBe(true);
		});

		it('should not append a bare newline on close', () => {
			progressBar.close();

			const calls = stderrSpy.mock.calls.map((c) => String(c[0]));
			expect(calls[calls.length - 1]).toContain('100/100 - 100.00 %');
			expect(calls).not.toContain('\n');
		});
	});

	it('should calculate speed and ETA correctly', () => {
		process.stderr.isTTY = false; // No timer, so each update is drawn.
		const bar = new ProgressBar(100, 1000);
		vi.advanceTimersByTime(1000);
		bar.update(10);
		expect(String(stderrSpy.mock.calls.at(-1)?.[0])).toBe('   10/100 - 10.00 %\n');

		vi.advanceTimersByTime(1000);
		bar.update(20);
		expect(String(stderrSpy.mock.calls.at(-1)?.[0])).toBe('   20/100 - 20.00 % - 10.00/s - 0:00:08\n');
	});
});
