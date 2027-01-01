import child_process from 'node:child_process';
import { Transform } from 'node:stream';
import { WFTransform } from '../classes.js';

// The child's stderr is only ever used to annotate an error message, so there
// is no reason to hold all of it. A chatty or looping child can emit gigabytes
// before it exits, which would otherwise be buffered in full. Keep the tail:
// for a failing process the last output is the part that explains the failure.
const MAX_STDERR_BYTES = 8 * 1024;

export function spawn(command: string, args: string[]): WFTransform<Buffer | string, Buffer> {
	const cp = child_process.spawn(command, args, {
		stdio: ['pipe', 'pipe', 'pipe'],
	});

	let pendingError: Error | null = null;
	let exited = false;
	let stdinClosed = false;
	const stderrChunks: Buffer[] = [];
	let stderrBytes = 0;
	let stderrTruncated = false;
	let onClose: (() => void) | null = null;

	const setError = (err: Error) => {
		if (!pendingError) pendingError = err;
	};

	const transformStream = new Transform({
		autoDestroy: true,
		transform(chunk, encoding, cb) {
			if (pendingError) return cb(pendingError);
			// If the child already closed stdin (EPIPE-style early exit), keep
			// draining the source quietly - the exit code decides the outcome.
			if (stdinClosed) return cb();
			// Wait for stdin's write callback so we honor its high-water mark.
			cp.stdin.write(chunk, encoding, (err) => {
				if (err) {
					if ((err as NodeJS.ErrnoException).code === 'EPIPE') {
						stdinClosed = true;
						return cb();
					}
					setError(err);
					cb(err);
				} else {
					cb();
				}
			});
		},
		flush(cb) {
			const finish = () => {
				if (pendingError) cb(pendingError);
				else cb();
			};
			if (!stdinClosed) cp.stdin.end();
			if (exited) finish();
			else onClose = finish;
		},
		destroy(err, cb) {
			if (!exited) cp.kill();
			cb(err);
		},
	});

	// Forward stdout while honoring backpressure on the readable side.
	cp.stdout.on('data', (data: Buffer) => {
		if (!transformStream.push(data)) cp.stdout.pause();
	});
	cp.stdout.on('end', () => {
		// Nothing to push; close is handled via the child's exit.
	});
	// Transform's own _read releases a write callback that was parked because the
	// readable buffer was full, so it still has to run or the stream deadlocks.
	transformStream._read = (size) => {
		cp.stdout.resume();
		Transform.prototype._read.call(transformStream, size);
	};

	cp.stderr.on('data', (data: Buffer) => {
		stderrChunks.push(data);
		stderrBytes += data.length;
		if (stderrBytes > MAX_STDERR_BYTES) {
			// Collapse to the trailing window. Bounded at MAX_STDERR_BYTES plus
			// whatever the latest chunk added, however long the child runs.
			const tail = Buffer.concat(stderrChunks).subarray(-MAX_STDERR_BYTES);
			stderrChunks.length = 0;
			stderrChunks.push(tail);
			stderrBytes = tail.length;
			stderrTruncated = true;
		}
	});

	cp.stdin.on('error', (err) => {
		// EPIPE is expected when the child exits before we finish writing;
		// the real cause will be reported via the exit code path.
		if ((err as NodeJS.ErrnoException).code !== 'EPIPE') {
			setError(new Error(`Failed to write to stdin: ${err.message}`));
		}
	});

	cp.on('error', (err) => {
		setError(new Error(`Failed to execute command "${[command, ...args].join(' ')}": ${err.message}`));
		exited = true;
		if (onClose) {
			const cb = onClose;
			onClose = null;
			cb();
		} else {
			transformStream.destroy(pendingError ?? err);
		}
	});

	cp.on('close', (code, signal) => {
		exited = true;
		const stderrText = Buffer.concat(stderrChunks).toString().trim();
		const detail = stderrText ? `: ${stderrTruncated ? '[stderr truncated] ' : ''}${stderrText}` : '';
		if (signal !== null) {
			// code is null when the child was terminated by a signal; treating
			// that as a successful exit silently swallows kill/SIGTERM/etc.
			setError(new Error(`Process killed by signal ${signal}${detail}`));
		} else if (code !== 0 && code !== null) {
			setError(new Error(`Process exited with code ${code}${detail}`));
		}
		if (onClose) {
			const cb = onClose;
			onClose = null;
			cb();
		} else if (pendingError) {
			transformStream.destroy(pendingError);
		}
	});

	return new WFTransform(transformStream);
}
