import type { Readable, Writable } from 'node:stream';

// Number of live destinations per source, so that one destination going away
// does not cut off others that still read from the same source.
const destinationCounts = new WeakMap<Readable, number>();

export function prematureClose(): Error {
	return Object.assign(new Error('Premature close'), { code: 'ERR_STREAM_PREMATURE_CLOSE' });
}

/**
 * Pipes `source` into `destination` and ties their lifetimes together, which
 * Node's `pipe` does not do:
 *
 * - If the source fails or closes before it has ended, the destination is
 *   destroyed with that error, so it reaches whoever consumes the end of the
 *   chain instead of crashing the process or leaving the consumer waiting.
 * - If the last destination goes away before the source has ended, the source
 *   is destroyed, so file handles, sockets and child processes are released.
 */
export function connect(source: Readable, destination: Writable): void {
	destinationCounts.set(source, (destinationCounts.get(source) ?? 0) + 1);

	const fail = (err: Error) => {
		if (!destination.destroyed) destination.destroy(err);
	};
	const onSourceClose = () => {
		if (!source.readableEnded && !destination.writableEnded) fail(source.errored ?? prematureClose());
	};

	source.on('error', fail);
	source.once('close', onSourceClose);
	destination.once('close', () => {
		const remaining = (destinationCounts.get(source) ?? 1) - 1;
		destinationCounts.set(source, remaining);
		if (remaining === 0 && !source.readableEnded && !source.destroyed) source.destroy();
	});

	source.pipe(destination);

	// A source that is already closed will not emit 'close' again.
	if (source.closed) process.nextTick(onSourceClose);
}
