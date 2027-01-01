import { split } from './split.js';
import { Format } from '../types.js';
import { WFTransform } from '../classes.js';
import { wrapFilterTransform } from './wrapper.js';
import { type CsvOptions, parseCSV } from './csv.js';

/**
 * Parses the content of a stream based on the specified format.
 *
 * CSV and TSV can be adjusted with `options`, see `CsvOptions`. By default, the
 * separator of CSV files is detected, and quoted fields may contain separators,
 * line breaks and escaped quotes (`""`). TSV files often contain stray quotes as
 * normal text, so quoting is off for them unless you set `quote: '"'`.
 *
 * All values are strings. Extra columns are dropped and missing ones become
 * `undefined`. Problems like these are reported as warnings with a line number;
 * a quote that is never closed is an error.
 *
 * @param format - The format of the data to parse:
 * - `'csv'`: Parses the input as CSV.
 * - `'tsv'`: Parses the input as tab-separated values.
 * - `'ndjson'`: Parses the input as newline-delimited JSON (NDJSON). Lines containing just `null` are skipped.
 * - `'lines'`: Treats each line of the input as a separate string (empty lines preserved).
 * @returns A transform that takes raw text and emits parsed data:
 * - For `'csv'` and `'tsv'`: Objects representing rows of data.
 * - For `'ndjson'`: Parsed JSON objects.
 * - For `'lines'`: Strings representing individual lines.
 *
 * @example
 * const csvStream = inputStream.merge(parser('csv'));
 * for await (const row of csvStream) {
 *   console.log(row); // { column1: 'value1', column2: 'value2', ... }
 * }
 *
 * const jsonStream = inputStream.merge(parser('ndjson'));
 * for await (const obj of jsonStream) {
 *   console.log(obj); // { key: 'value', ... }
 * }
 */
export function parser(
	format: 'csv' | 'tsv',
	options: CsvOptions & { header: false },
): WFTransform<Buffer | string, string[]>;
export function parser(
	format: 'csv' | 'tsv',
	options?: CsvOptions,
): WFTransform<Buffer | string, Record<string, unknown>>;
export function parser(format: 'ndjson'): WFTransform<Buffer | string, unknown>;
export function parser(format: 'lines'): WFTransform<Buffer | string, string>;
export function parser(
	format: Format,
	options?: CsvOptions,
): WFTransform<Buffer | string, Record<string, unknown> | string[] | string | unknown> {
	switch (format) {
		case 'csv':
		case 'tsv':
			return parseCSV(format, options);
		case 'ndjson':
			return split().merge(parseNDJSON());
		case 'lines':
			// Empty lines are kept, so that line positions are not silently lost.
			return split();
	}
	throw new Error(`Unknown format: ${format}`);
}

/**
 * Parses a stream as newline-delimited JSON (NDJSON). Blank lines and a leading
 * byte order mark are ignored.
 *
 * **Caveat:** Node streams use `null` as end-of-stream, so a line containing
 * just `null` cannot be emitted and is skipped.
 *
 * @returns A transform from lines to parsed JSON values.
 *
 * @example
 * const jsonStream = lineStream.merge(parseNDJSON());
 * for await (const obj of jsonStream) {
 *   console.log(obj); // { key: 'value', ... }
 * }
 */
function parseNDJSON(): WFTransform<string, unknown> {
	let isFirstLine = true;

	return wrapFilterTransform((line) => {
		if (isFirstLine) {
			isFirstLine = false;
			if (line.startsWith('\ufeff')) line = line.slice(1);
		}
		// Also covers lines holding only the '\r' of a Windows line ending.
		if (!line.trim()) return null;
		return JSON.parse(line);
	});
}
