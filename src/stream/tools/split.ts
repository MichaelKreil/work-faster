import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { WFReadable, WFTransform } from '../classes.js';

// Buffer size threshold before processing accumulated chunks.
// 16 MB balances memory usage with processing efficiency.
const MAX_BUFFER_SIZE = 16 * 1024 * 1024;
// Hard cap on the size of a single line (the bytes between two delimiters).
// Without this, a delimiter-free input grows lastChunk until OOM. 256 MB is
// far beyond any realistic line and still bounded.
const MAX_LINE_SIZE = 256 * 1024 * 1024;

export function split(
	delimiter: number | string | RegExp = '\n',
	format: BufferEncoding = 'utf8',
	maxLineSize: number = MAX_LINE_SIZE,
): WFTransform<Buffer | string, string> {
	if (delimiter == null) return splitFast(10, format, maxLineSize);
	if (typeof delimiter == 'string' && delimiter.length == 1 && delimiter.charCodeAt(0) < 127) {
		return splitFast(delimiter.charCodeAt(0), format, maxLineSize);
	}
	if (typeof delimiter == 'number') {
		if (delimiter >= 127) throw new Error('numeric matcher must be < 127');
		return splitFast(delimiter, format, maxLineSize);
	}
	return splitSlow(delimiter, format, maxLineSize);
}

function splitSlow(
	matcher: string | RegExp = '\n',
	format: BufferEncoding = 'utf8',
	maxLineSize: number = MAX_LINE_SIZE,
): WFTransform<Buffer | string, string> {
	let last = '';
	const decoder = new StringDecoder(format);
	const tooLong = () => new Error(`split: line exceeded max size of ${maxLineSize} chars without a delimiter`);

	return new WFTransform(
		new Transform({
			autoDestroy: true,
			readableObjectMode: true,
			transform: function (chunk: string, enc: BufferEncoding, cb: (err?: Error) => void) {
				last += decoder.write(chunk);
				const lines = last.split(matcher);
				const lastIndex = lines.length - 1;
				for (let i = 0; i <= lastIndex; i++) {
					if (lines[i].length > maxLineSize) return cb(tooLong());
					if (i < lastIndex) this.push(lines[i]);
				}
				last = lines[lastIndex];
				cb();
			},
			flush: function (cb: (err?: Error) => void) {
				// Flush the decoder so a truncated trailing multi-byte sequence is
				// appended to the final line instead of being silently dropped.
				last += decoder.end();
				if (last.length > maxLineSize) return cb(tooLong());
				if (last.length > 0) this.push(last);
				cb();
			},
		}),
	);
}

export function splitFast(
	code: number = 10,
	format: BufferEncoding = 'utf8',
	maxLineSize: number = MAX_LINE_SIZE,
): WFTransform<Buffer | string, string> {
	let bufferChunks: Buffer[] = [];
	let accumulatedSize = 0;
	let lastChunk = Buffer.alloc(0);
	const tooLong = () => new Error(`splitFast: line exceeded max size of ${maxLineSize} bytes without a delimiter`);
	const decoder = new StringDecoder(format);
	// In UTF-16 the delimiter's byte also occurs inside other characters. Searching
	// for an encoded string instead of a byte only matches whole code units.
	const isUtf16 = /^(utf-?16le|ucs-?2)$/i.test(format);
	const delimiter = isUtf16 ? String.fromCharCode(code) : code;
	const delimiterSize = isUtf16 ? 2 : 1;

	// Helper function to process a buffer, splitting it by `code` and pushing each part.
	// StringDecoder gracefully handles truncated multi-byte sequences at the tail.
	// Returns an error if a line, including the unfinished last one, is too long.
	function processBuffer(push: (chunk: string) => void): Error | undefined {
		const buffer = Buffer.concat([lastChunk, ...bufferChunks]);
		let start = 0;
		let end;

		while ((end = buffer.indexOf(delimiter, start, format)) !== -1) {
			if (end - start > maxLineSize) return tooLong();
			push(decoder.write(buffer.subarray(start, end)));
			start = end + delimiterSize;
		}

		// Keep any remaining data that doesn't end in `code`
		lastChunk = buffer.subarray(start);
		if (lastChunk.length > maxLineSize) return tooLong();
	}

	return new WFTransform(
		new Transform({
			autoDestroy: true,
			readableObjectMode: true,
			transform(chunk: Buffer, _encoding: BufferEncoding, callback: (err?: Error) => void) {
				// Accumulate chunks until we reach the threshold
				bufferChunks.push(chunk);
				accumulatedSize += chunk.length;

				if (accumulatedSize >= MAX_BUFFER_SIZE) {
					// Process the concatenated buffer and store any remaining data
					const error = processBuffer(this.push.bind(this));
					if (error) return callback(error);
					bufferChunks = [];
					accumulatedSize = 0;
				}

				callback();
			},
			flush(callback: (err?: Error) => void) {
				// Process any remaining data in the buffer chunks
				if (bufferChunks.length > 0 || lastChunk.length > 0) {
					const error = processBuffer(this.push.bind(this));
					if (error) return callback(error);
				}
				// Fold the trailing bytes and whatever incomplete multi-byte sequence
				// the decoder still holds into a single final line. Pushing
				// `decoder.end()` separately would emit a truncated character as a
				// spurious extra line of its own.
				const tail = decoder.write(lastChunk) + decoder.end();
				if (tail.length > 0) this.push(tail);
				callback();
			},
		}),
	);
}

export async function* asLines(
	stream: WFReadable<Buffer | string>,
	delimiter?: string | RegExp | number,
	format: BufferEncoding = 'utf8',
): AsyncGenerator<string> {
	let splitter: WFTransform<Buffer | string, string>;
	if (delimiter == null) {
		splitter = splitFast(10, format);
	} else if (typeof delimiter == 'string' && delimiter.length == 1 && delimiter.charCodeAt(0) < 127) {
		splitter = splitFast(delimiter.charCodeAt(0), format);
	} else if (typeof delimiter == 'number') {
		if (delimiter >= 127) throw new Error('numeric matcher must be < 127');
		splitter = splitFast(delimiter, format);
	} else {
		splitter = split(delimiter, format);
	}

	const piped = stream.pipe(splitter);
	try {
		for await (const line of piped) {
			yield line;
		}
	} finally {
		// Destroy the splitter so a consumer that breaks early doesn't leak
		// it. That also destroys the source stream piped into it.
		if (!splitter.inner.destroyed) splitter.inner.destroy();
	}
}
