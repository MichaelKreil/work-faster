import { Transform } from 'node:stream';
import { WFTransform } from '../classes.js';

export interface CsvOptions {
	/** Column separator, a single character. Detected from `,` `;` tab and `|` by default; tab for TSV. */
	separator?: string;
	/** Quote character, or `false` to treat quotes as normal text. Defaults to `"` for CSV and `false` for TSV. */
	quote?: string | false;
	/** Character that escapes a quote inside a quoted field. Defaults to the quote itself, i.e. `""`. */
	escape?: string;
	/**
	 * - `true` (default): the first row contains the column names.
	 * - An array: use these column names; the first row is data.
	 * - `false`: there are no column names; each row is emitted as an array.
	 */
	header?: boolean | string[];
	/**
	 * Text encoding, e.g. `'windows-1252'`. Any label supported by `TextDecoder`.
	 * Defaults to UTF-8. A byte order mark in the file takes precedence.
	 */
	encoding?: string;
	/** Fail on the first problem instead of warning about it. */
	strict?: boolean;
	/** Called for every problem. Without it, the first of each type goes to `process.emitWarning`. */
	onWarning?: (warning: CsvWarning) => void;
	/** Maximum number of characters in a row, as protection against malformed files. Defaults to 256 million. */
	maxRowSize?: number;
}

export interface CsvWarning {
	type: 'column-count' | 'duplicate-header' | 'empty-header' | 'encoding' | 'separator' | 'text-after-quote';
	/** Readable description, including the line number and an excerpt. */
	message: string;
	/** Line in the file where the row starts, counted from 1. */
	line: number;
}

const DEFAULT_MAX_ROW_SIZE = 256 * 1024 * 1024;
const SEPARATORS = [',', ';', '\t', '|'];
// The separator is detected once this many line breaks or characters are available.
const SAMPLE_LINES = 25;
const SAMPLE_SIZE = 64 * 1024;
// Candidates scoring at least this close to the best one are considered equally likely.
const AMBIGUOUS_SCORE = 0.95;

function excerpt(text: string): string {
	return JSON.stringify(text.length > 60 ? text.slice(0, 60) + '…' : text);
}

interface ReaderOptions {
	separator: string;
	quote: string | false;
	escape: string;
	lineBreak: '\n' | '\r';
	firstLine: number;
	maxRowSize: number;
	onRow: (fields: string[], line: number, isBlank: boolean) => void;
	onTextAfterQuote?: (line: number, text: string) => void;
}

/**
 * Splits text, which may arrive in pieces, into rows of fields.
 *
 * Text outside of quotes is only processed once the line break after it has
 * arrived. So only quoted fields can be interrupted by the end of a piece.
 */
class RowReader {
	private readonly options: ReaderOptions;
	private line: number;

	// Text waiting for a line break, kept in pieces to avoid copying it each time.
	private waiting: string[] = [];
	private waitingSize = 0;

	// The current row, as far as it has been read.
	private rowLine: number;
	private rowSize = 0;
	private rowHasQuotes = false;
	private fields: string[] = [];
	private state: 'field' | 'quoted' | 'afterQuote' = 'field';
	private quotedParts: string[] = [];
	private quoteLine = 0;

	constructor(options: ReaderOptions) {
		this.options = options;
		this.line = options.firstLine;
		this.rowLine = options.firstLine;
	}

	push(piece: string): void {
		const { lineBreak, maxRowSize } = this.options;
		if (this.state !== 'quoted' && !piece.includes(lineBreak)) {
			this.waiting.push(piece);
			this.waitingSize += piece.length;
			if (this.rowSize + this.waitingSize > maxRowSize) this.failTooLong();
			return;
		}
		this.process(this.takeWaiting() + piece, false);
	}

	end(): void {
		const text = this.takeWaiting();
		if (text || this.fields.length > 0 || this.state !== 'field') this.process(text, true);
	}

	private takeWaiting(): string {
		const text = this.waiting.join('');
		this.waiting = [];
		this.waitingSize = 0;
		return text;
	}

	private process(text: string, isEnd: boolean): void {
		const { separator, quote, lineBreak, maxRowSize } = this.options;
		let pos = 0;
		let nextQuote = -2; // -2: not searched yet, -1: none left

		for (;;) {
			if (this.state === 'quoted') {
				pos = this.readQuoted(text, pos, isEnd);
				if (this.rowSize > maxRowSize) this.failTooLong();
				if (this.state === 'quoted') {
					if (isEnd) this.failUnclosed();
					// At most one character is left, if its meaning depends on the next one.
					if (pos < text.length) this.waiting = [text.slice(pos)];
					return;
				}
				nextQuote = -2;
			}

			let lineEnd = text.indexOf(lineBreak, pos);
			if (lineEnd < 0) {
				if (!isEnd || (pos >= text.length && this.state === 'field' && this.fields.length === 0)) {
					this.waiting = [text.slice(pos)];
					this.waitingSize = text.length - pos;
					if (this.rowSize + this.waitingSize > maxRowSize) this.failTooLong();
					return;
				}
				lineEnd = text.length;
			}
			if (this.rowSize + lineEnd - pos > maxRowSize) this.failTooLong();
			const contentEnd = lineBreak === '\n' && lineEnd > pos && text[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd;

			if (quote !== false && nextQuote !== -1 && nextQuote < pos) nextQuote = text.indexOf(quote, pos);

			if (this.state === 'field' && (quote === false || nextQuote === -1 || nextQuote >= contentEnd)) {
				// Fast path: no quotes up to the end of the line.
				this.fields = text.slice(pos, contentEnd).split(separator);
			} else {
				pos = this.readLine(text, pos, contentEnd);
				if (this.isInQuotes()) continue;
			}

			this.finishRow();
			this.line++;
			this.rowLine = this.line;
			pos = lineEnd + 1;
			if (pos >= text.length) return;
		}
	}

	/** Reads fields up to `end`, or to the start of a quoted field. */
	private readLine(text: string, pos: number, end: number): number {
		const { separator, quote } = this.options;
		const fieldEnd = (from: number) => {
			while (from < end && text[from] !== separator) from++;
			return from;
		};

		for (;;) {
			if (this.state === 'afterQuote') {
				const next = fieldEnd(pos);
				let value = this.quotedParts.join('');
				const rest = text.slice(pos, next);
				if (rest.trim()) {
					value += rest;
					this.options.onTextAfterQuote?.(this.quoteLine, value);
				}
				this.quotedParts = [];
				this.fields.push(value);
				this.state = 'field';
				pos = next;
			} else {
				let start = pos;
				while (start < end && text[start] === ' ') start++;
				if (start < end && text[start] === quote) {
					this.state = 'quoted';
					this.rowHasQuotes = true;
					this.quoteLine = this.line;
					return start + 1;
				}
				const next = fieldEnd(start);
				this.fields.push(text.slice(pos, next));
				pos = next;
			}
			if (pos >= end) return pos;
			pos++; // the separator; another field follows, even if it is empty
		}
	}

	/** Reads quoted text up to the closing quote, or as far as the text goes. */
	private readQuoted(text: string, pos: number, isEnd: boolean): number {
		const quote = this.options.quote as string;
		const { escape } = this.options;
		const start = pos;
		let partStart = pos;
		const addPart = (end: number) => {
			if (end > partStart) this.quotedParts.push(text.slice(partStart, end));
		};

		for (;;) {
			if (escape === quote) {
				pos = text.indexOf(quote, pos);
				if (pos < 0) pos = text.length;
			} else {
				while (pos < text.length && text[pos] !== quote && text[pos] !== escape) pos++;
			}

			const isUndecided = pos === text.length - 1 && !isEnd && (escape === quote || text[pos] === escape);
			if (pos >= text.length || isUndecided) {
				addPart(pos);
				break;
			}

			const next = text[pos + 1];
			if (text[pos] === escape && (next === quote || next === escape)) {
				addPart(pos);
				partStart = pos + 1; // keeps the escaped character
				pos += 2;
			} else if (text[pos] === quote) {
				addPart(pos);
				this.state = 'afterQuote';
				pos++;
				break;
			} else {
				pos++; // an escape character that escapes nothing is normal text
			}
		}

		this.rowSize += pos - start;
		for (let i = text.indexOf(this.options.lineBreak, start); i >= 0 && i < pos;) {
			this.line++;
			i = text.indexOf(this.options.lineBreak, i + 1);
		}
		return pos;
	}

	// A method, because TypeScript doesn't notice that other methods change the state.
	private isInQuotes(): boolean {
		return this.state === 'quoted';
	}

	private finishRow(): void {
		const { fields, rowLine } = this;
		const isBlank = fields.length === 1 && fields[0] === '' && !this.rowHasQuotes;
		this.fields = [];
		this.rowSize = 0;
		this.rowHasQuotes = false;
		this.options.onRow(fields, rowLine, isBlank);
	}

	private failUnclosed(): never {
		throw new Error(`CSV line ${this.quoteLine}: quote is never closed: ${excerpt(this.quotedParts.join(''))}`);
	}

	private failTooLong(): never {
		const hint =
			this.state === 'quoted' ? `, maybe because the quote opened in line ${this.quoteLine} is not closed` : '';
		throw new Error(`CSV line ${this.rowLine}: row is longer than ${this.options.maxRowSize} characters${hint}`);
	}
}

/** Decodes bytes to text. A byte order mark overrules the given encoding. */
class TextReader {
	private decoder: TextDecoder | undefined;
	private start: Buffer = Buffer.alloc(0);
	private isFirstText = true;
	private readonly encoding: string;

	constructor(encoding: string) {
		this.encoding = encoding;
	}

	decode(chunk: Buffer | string): string {
		if (typeof chunk === 'string') return this.withoutBom(chunk);
		if (!this.decoder) {
			this.start = Buffer.concat([this.start, chunk]);
			if (this.start.length < 3) return '';
			chunk = this.start;
			this.decoder = this.createDecoder(chunk);
		}
		return this.withoutBom(this.decoder.decode(chunk, { stream: true }));
	}

	end(): string {
		if (this.decoder) return this.withoutBom(this.decoder.decode());
		return this.withoutBom(this.createDecoder(this.start).decode(this.start));
	}

	private createDecoder(start: Buffer): TextDecoder {
		if (start[0] === 0xff && start[1] === 0xfe) return new TextDecoder('utf-16le');
		if (start[0] === 0xfe && start[1] === 0xff) return new TextDecoder('utf-16be');
		if (start[0] === 0xef && start[1] === 0xbb && start[2] === 0xbf) return new TextDecoder('utf-8');
		return new TextDecoder(this.encoding);
	}

	// TextDecoder removes the mark from bytes, but text chunks can have one, too.
	private withoutBom(text: string): string {
		if (!this.isFirstText || !text) return text;
		this.isFirstText = false;
		return text.startsWith('\ufeff') ? text.slice(1) : text;
	}
}

/**
 * Finds the line break that ends the first line, ignoring line breaks in quotes.
 * Returns `undefined` if that needs more text.
 */
function detectLineBreak(
	text: string,
	quote: string | false,
	escape: string,
	separators: string[],
): '\n' | '\r' | undefined {
	let isQuoted = false;
	let isFieldStart = true;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (isQuoted) {
			if (char === escape && (text[i + 1] === quote || text[i + 1] === escape)) i++;
			else if (char === quote) isQuoted = false;
		} else if (char === '\n') {
			return '\n';
		} else if (char === '\r') {
			if (i + 1 === text.length) return undefined;
			return text[i + 1] === '\n' ? '\n' : '\r';
		} else if (char === quote && isFieldStart) {
			isQuoted = true;
		} else if (char !== ' ') {
			isFieldStart = separators.includes(char);
		}
	}
	return undefined;
}

/**
 * Picks the separator that splits the sample into many columns and, above all,
 * into the same number of columns in every row.
 */
function detectSeparator(
	sample: string,
	isComplete: boolean,
	options: Omit<ReaderOptions, 'separator' | 'onRow'>,
): { separator: string; alternative?: string } | undefined {
	let hasRows = false;
	const candidates = SEPARATORS.map((separator) => {
		const counts: number[] = [];
		const onRow = (fields: string[], _line: number, isBlank: boolean) => {
			if (!isBlank) counts.push(fields.length);
		};
		const reader = new RowReader({ ...options, separator, onRow, onTextAfterQuote: undefined });
		try {
			reader.push(sample);
			if (isComplete) reader.end();
		} catch {
			// An unclosed quote is reported when the sample is actually parsed.
		}
		if (counts.length === 0) return { separator, score: 0 };
		hasRows = true;
		const matching = counts.filter((count) => count === counts[0]).length;
		return { separator, score: (matching / counts.length) * Math.log2(counts[0]) };
	});
	if (!hasRows && !isComplete) return undefined;

	// The sort is stable, so the order of SEPARATORS decides between equal scores.
	const [best, second] = candidates.sort((a, b) => b.score - a.score);
	const isAmbiguous = second.score > 0 && second.score >= AMBIGUOUS_SCORE * best.score;
	return { separator: best.separator, alternative: isAmbiguous ? second.separator : undefined };
}

function checkOptions(options: CsvOptions, quote: string | false): void {
	const fail = (name: keyof CsvOptions, problem: string): never => {
		throw new Error(`Invalid CSV option "${name}": ${problem}`);
	};
	const checkChar = (name: 'separator' | 'quote' | 'escape', value: unknown) => {
		if (typeof value !== 'string' || value.length !== 1 || value === '\n' || value === '\r') {
			fail(name, `must be a single character and not a line break, got ${JSON.stringify(value)}`);
		}
	};

	const { separator, escape, header, maxRowSize } = options;
	if (separator !== undefined) checkChar('separator', separator);
	if (quote !== false) checkChar('quote', quote);
	if (quote !== false && quote === separator) fail('quote', 'must differ from the separator');
	if (escape !== undefined) {
		checkChar('escape', escape);
		if (quote === false) fail('escape', 'has no effect without the option "quote"');
		if (escape === separator) fail('escape', 'must differ from the separator');
	}
	if (Array.isArray(header) && header.length === 0) fail('header', 'must contain at least one column name');
	if (maxRowSize !== undefined && !(maxRowSize > 0)) fail('maxRowSize', `must be positive, got ${maxRowSize}`);
}

// Node's own names for UTF-16 are not valid labels for TextDecoder.
function getEncodingLabel(encoding: string): string {
	const label = /^(utf-?16le|ucs-?2)$/i.test(encoding) ? 'utf-16le' : encoding;
	try {
		new TextDecoder(label);
	} catch {
		throw new Error(`Invalid CSV option "encoding": ${JSON.stringify(encoding)} is not supported`);
	}
	return label;
}

/**
 * Creates a transform that parses CSV or TSV text. See `parser` for details.
 */
export function parseCSV(
	format: 'csv' | 'tsv',
	options: CsvOptions = {},
): WFTransform<Buffer | string, Record<string, unknown> | string[]> {
	const quote = options.quote ?? (format === 'csv' ? '"' : false);
	checkOptions(options, quote);

	const fixedSeparator = options.separator ?? (format === 'tsv' ? '\t' : undefined);
	const escape = options.escape ?? (quote || '');
	const maxRowSize = options.maxRowSize ?? DEFAULT_MAX_ROW_SIZE;
	const textReader = new TextReader(getEncodingLabel(options.encoding ?? 'utf-8'));

	const shownWarnings = new Set<CsvWarning['type']>();
	const warn = (type: CsvWarning['type'], line: number, text: string) => {
		const message = `CSV line ${line}: ${text}`;
		if (options.strict) throw new Error(message);
		if (options.onWarning) return options.onWarning({ type, message, line });
		if (shownWarnings.has(type)) return;
		shownWarnings.add(type);
		process.emitWarning(`${message} (further warnings of this type are not shown)`, 'CsvWarning');
	};

	// ### Rows

	let push: (row: Record<string, unknown> | string[]) => void;
	let header: string[] | undefined = Array.isArray(options.header) ? options.header : undefined;
	let columnCount = header?.length;
	let hasSuspiciousText = false;

	const checkHeader = (names: string[], line: number) => {
		const seen = new Set<string>();
		const duplicates = new Set<string>();
		names.forEach((name, i) => {
			if (!name) warn('empty-header', line, `column ${i + 1} has no name`);
			else if (seen.has(name)) duplicates.add(name);
			seen.add(name);
		});
		for (const name of duplicates) {
			warn('duplicate-header', line, `column name ${excerpt(name)} is used more than once`);
		}
	};

	const onRow = (fields: string[], line: number, separator: string) => {
		if (hasSuspiciousText && fields.some((field) => /[\ufffd\0]/.test(field))) {
			const hint = `looks like the wrong encoding, try the option "encoding"`;
			warn('encoding', line, `${hint}: ${excerpt(fields.join(separator))}`);
		}
		if (columnCount === undefined) {
			columnCount = fields.length;
			if (options.header !== false) {
				header = fields;
				return checkHeader(fields, line);
			}
		} else if (fields.length !== columnCount) {
			const columns = columnCount === 1 ? '1 column' : `${columnCount} columns`;
			const found = `expected ${columns} but found ${fields.length}`;
			warn('column-count', line, `${found}: ${excerpt(fields.join(separator))}`);
		}
		if (header) push(Object.fromEntries(header.map((name, i) => [name, fields[i]])));
		else push(fields);
	};

	// ### Detection of line breaks and separator, before the first row is read

	let reader: RowReader | undefined;
	let sampleParts: string[] = [];
	let sampleSize = 0;
	let nextAttempt = 0;

	const startReading = (isComplete: boolean) => {
		// Every attempt looks at the whole sample, so let it grow in between.
		if (!isComplete && sampleSize < nextAttempt) return;
		const sample = sampleParts.join('');
		sampleParts = [sample];
		nextAttempt = sampleSize < SAMPLE_SIZE ? 0 : 2 * sampleSize;

		const separators = fixedSeparator ? [fixedSeparator] : SEPARATORS;
		let lineBreak = detectLineBreak(sample, quote, escape, separators);
		if (!lineBreak) {
			if (!isComplete) {
				if (sampleSize > maxRowSize) {
					throw new Error(
						`CSV line 1: row is longer than ${maxRowSize} characters, maybe because a quote is not closed`,
					);
				}
				return;
			}
			lineBreak = !sample.includes('\n') && sample.includes('\r') ? '\r' : '\n';
		}

		// Excel writes and reads a first line like "sep=;".
		const sepLine = /^sep=(.)(\r\n|\n|\r|$)/i.exec(sample);
		const firstLine = sepLine ? 2 : 1;
		const separatorFromFile = sepLine?.[1];
		const text = sepLine ? sample.slice(sepLine[0].length) : sample;

		let separator = options.separator ?? separatorFromFile ?? fixedSeparator;
		const readerOptions = { quote, escape, lineBreak, firstLine, maxRowSize };
		if (separator === undefined) {
			if (!isComplete && sampleSize < SAMPLE_SIZE && text.split(lineBreak, SAMPLE_LINES + 1).length <= SAMPLE_LINES)
				return;
			const detected = detectSeparator(text, isComplete, readerOptions);
			if (!detected) return;
			separator = detected.separator;
			if (detected.alternative) {
				const choices = `${JSON.stringify(separator)} or ${JSON.stringify(detected.alternative)}`;
				warn('separator', firstLine, `the separator could be ${choices}, using the first; set the option "separator"`);
			}
		}

		sampleParts = [];
		const usedSeparator = separator;
		reader = new RowReader({
			...readerOptions,
			separator,
			onRow: (fields, line, isBlank) => {
				if (!isBlank) onRow(fields, line, usedSeparator);
			},
			onTextAfterQuote: (line, value) =>
				warn('text-after-quote', line, `text after the closing quote: ${excerpt(value)}`),
		});
		reader.push(text);
	};

	const read = (text: string) => {
		if (!text) return;
		if (!hasSuspiciousText) hasSuspiciousText = /[\ufffd\0]/.test(text);
		if (reader) return reader.push(text);
		sampleParts.push(text);
		sampleSize += text.length;
		startReading(false);
	};

	const attempt = (callback: (err?: Error) => void, action: () => void) => {
		try {
			action();
		} catch (error) {
			return callback(error instanceof Error ? error : new Error(String(error)));
		}
		callback();
	};

	return new WFTransform(
		new Transform({
			readableObjectMode: true,
			decodeStrings: false,
			transform(chunk: Buffer | string, _encoding, callback) {
				push = (row) => this.push(row);
				attempt(callback, () => read(textReader.decode(chunk)));
			},
			flush(callback) {
				push = (row) => this.push(row);
				attempt(callback, () => {
					read(textReader.end());
					if (!reader) startReading(true);
					reader?.end();
				});
			},
		}),
	);
}
