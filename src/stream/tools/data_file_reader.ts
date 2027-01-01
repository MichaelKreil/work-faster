import { ProgressBar } from '../../utils/progress_bar.js';
import { read } from './read.js';
import { decompress } from './compress.js';
import type { CsvOptions } from './csv.js';
import { parser } from './parser.js';
import type { Compression, Format } from '../types.js';
import { WFReadable, WFTransform } from '../classes.js';
import { wrapRead } from './wrapper.js';

/**
 * Reads a data file, optionally decompresses it, and parses it based on the specified format.
 *
 * Overload signatures:
 * - For CSV and TSV formats: Returns `WFReadable<object>`.
 * - For NDJSON format: Returns `WFReadable<unknown>`.
 * - For lines of text: Returns `WFReadable<string>`.
 *
 * @param filename - The path to the data file to be read.
 * @param options - Configuration options:
 *   - `compression`: The compression type applied to the file. Supported values are `'gzip'`, `'brotli'`, `'lz4'`, `'zstd'`, or `'none'`.
 *   - `format`: The format of the file content:
 *     - `'csv'`: Comma-separated values, parsed with header detection (separator auto-detected from `,`, `;`, `\t` or `|`).
 *     - `'tsv'`: Tab-separated values.
 *     - `'ndjson'`: Newline-delimited JSON.
 *     - `'lines'`: Raw lines of text.
 *   - For `'csv'` and `'tsv'` also `separator`, `quote`, `escape`, `header`, `encoding`, `strict`, `onWarning`
 *     and `maxRowSize`, see `CsvOptions`.
 *   - `limit`: Maximum number of records to return. The file is closed as soon as they have been read. Header
 *     and skipped blank lines don't count. Text is parsed in blocks, so problems shortly after the limit can
 *     still be reported.
 *   - `progress`: Whether to display a progress bar for large files. Requires `size` metadata to be available.
 * @returns An async iterable containing the parsed data:
 *   - `WFReadable<object>` for `'csv'` and `'tsv'`.
 *   - `WFReadable<unknown>` for `'ndjson'`.
 *   - `WFReadable<string>` for `'lines'`.
 *
 * @throws Error if the specified format or compression type is unsupported.
 *
 * @example
 * // Parse a CSV file
 * const csvStream = await readDataFile('data.csv', { format: 'csv' });
 * for await (const row of csvStream) {
 *   console.log(row); // { column1: 'value1', column2: 'value2', ... }
 * }
 *
 * @example
 * // Parse a compressed NDJSON file
 * const jsonStream = await readDataFile('data.ndjson.gz', { format: 'ndjson', compression: 'gzip' });
 * for await (const obj of jsonStream) {
 *   console.log(obj); // { key: 'value', ... }
 * }
 *
 * @example
 * // Display progress for a large TSV file
 * const tsvStream = await readDataFile('data.tsv', { format: 'tsv', progress: true });
 * for await (const row of tsvStream) {
 *   console.log(row); // { column1: 'value1', column2: 'value2', ... }
 * }
 */
export async function readDataFile(
	filename: string,
	options: CsvOptions & {
		compression?: Compression;
		format: 'csv' | 'tsv';
		header: false;
		limit?: number;
		progress?: boolean;
	},
): Promise<WFReadable<string[]>>;

export async function readDataFile(
	filename: string,
	options: CsvOptions & {
		compression?: Compression;
		format: 'csv' | 'tsv';
		limit?: number;
		progress?: boolean;
	},
): Promise<WFReadable<Record<string, unknown>>>;

export async function readDataFile(
	filename: string,
	options: { compression?: Compression; format: 'ndjson'; limit?: number; progress?: boolean },
): Promise<WFReadable<unknown>>;

export async function readDataFile(
	filename: string,
	options: {
		compression?: Compression;
		format: 'lines' | undefined;
		limit?: number;
		progress?: boolean;
	},
): Promise<WFReadable<string>>;

export async function readDataFile(
	filename: string,
	options?: CsvOptions & { compression?: Compression; format?: Format; limit?: number; progress?: boolean },
): Promise<WFReadable<Record<string, unknown> | string | unknown>>;

// Implementation
export async function readDataFile(
	filename: string,
	options?: CsvOptions & { compression?: Compression; format?: Format; limit?: number; progress?: boolean },
): Promise<WFReadable<object | string | unknown>> {
	const compression: Compression = options?.compression ?? 'none';
	const format: Format = options?.format ?? 'lines';
	const progress = options?.progress ?? false;
	const limit = options?.limit;
	if (limit !== undefined && !(Number.isInteger(limit) && limit >= 0)) {
		throw new RangeError(`limit must be a non-negative integer, got ${limit}`);
	}

	// Create the parser first, so that invalid options don't leave a file open.
	const parse = createParser(format, options);

	// eslint-disable-next-line prefer-const
	let { stream, size } = await read(filename);

	// Optionally add progress tracking
	if (progress && size) {
		const progressBar = new ProgressBar(size);
		let pos = 0;
		let finalized = false;
		// Finalize exactly once. On error close with success=false so the bar
		// keeps the actual (partial) progress instead of jumping to 100%, and so
		// the terminal line is terminated rather than left dangling.
		const finalize = (success: boolean) => {
			if (finalized) return;
			finalized = true;
			progressBar.close(success);
		};
		stream.inner.on('data', (chunk: Buffer) => {
			pos += chunk.length;
			progressBar.update(pos);
		});
		stream.inner.on('end', () => finalize(true));
		stream.inner.on('error', () => finalize(false));
		// Covers a consumer that stops early: the source closes without an error.
		stream.inner.on('close', () => finalize(false));
	}

	// Decompress the stream if needed
	if (compression !== 'none') stream = stream.merge(decompress(compression));

	const records = stream.merge(parse);
	if (limit === undefined) return records;

	const limited = wrapRead(takeFirst(records, limit));
	// A generator that was never started can't clean up after itself.
	limited.inner.once('close', () => records.inner.destroy());
	return limited;
}

// Leaving the loop destroys the stream, and with it the source it reads from.
// That happens before the last record is passed on, so the file doesn't stay
// open until the consumer asks for more.
async function* takeFirst<T>(stream: WFReadable<T>, limit: number): AsyncGenerator<T> {
	if (limit === 0) {
		stream.inner.destroy();
		return;
	}
	let count = 0;
	let last: T;
	for await (const record of stream) {
		if (++count === limit) {
			last = record;
			break;
		}
		yield record;
	}
	if (count === limit) yield last!;
}

function createParser(format: Format, options?: CsvOptions): WFTransform<Buffer | string, unknown> {
	switch (format) {
		case 'csv':
		case 'tsv':
			return parser(format, options);
		case 'ndjson':
			return parser(format);
		case 'lines':
			return parser(format);
		default:
			throw new Error(`Unsupported format: ${format}`);
	}
}
