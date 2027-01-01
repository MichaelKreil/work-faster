import { Readable } from 'node:stream';
import { fromValue, toArray, toBuffer } from './utils.js';
import { Compression, Format } from '../types.js';
import { compress } from './compress.js';
import { WFReadable } from '../classes.js';

// Mock dependencies
vi.mock('./read.js', () => ({
	read: vi.fn(),
}));
const mockProgressBarUpdate = vi.fn();
const mockProgressBarClose = vi.fn();
const MockProgressBar = vi.fn(function (this: {
	update: typeof mockProgressBarUpdate;
	close: typeof mockProgressBarClose;
}) {
	this.update = mockProgressBarUpdate;
	this.close = mockProgressBarClose;
});
vi.mock('../../utils/progress_bar.js', () => ({
	ProgressBar: MockProgressBar,
}));

// Importing modules after mocking them
const { read } = await import('./read.js');
const { readDataFile } = await import('./data_file_reader.js');

describe('readDataFile', () => {
	const cache = new Map<string, Buffer>();

	const formats: { format: Format; input: string; output: unknown[] }[] = [
		{
			format: 'csv',
			input: 'c1,c2\nv1,v2\nv3,v4',
			output: [
				{ c1: 'v1', c2: 'v2' },
				{ c1: 'v3', c2: 'v4' },
			],
		},
		{
			format: 'tsv',
			input: 'c1\tc2\nv1\tv2\nv3\tv4',
			output: [
				{ c1: 'v1', c2: 'v2' },
				{ c1: 'v3', c2: 'v4' },
			],
		},
		{
			format: 'ndjson',
			input: '{"c1":"v1","c2":"v2"}\n{"c1":"v3","c2":"v4"}\n',
			output: [
				{ c1: 'v1', c2: 'v2' },
				{ c1: 'v3', c2: 'v4' },
			],
		},
		{ format: 'lines', input: 'l1\nl2', output: ['l1', 'l2'] },
	];

	const compressions: { compression: Compression }[] = [
		{ compression: 'none' },
		{ compression: 'brotli' },
		{ compression: 'gzip' },
		{ compression: 'zstd' },
		{ compression: 'lz4' },
	];

	async function mockSource(content: string, compression: Compression = 'none') {
		vi.clearAllMocks();

		const key = compression + '/' + content;
		let buffer: Buffer;
		if (cache.has(key)) {
			buffer = cache.get(key)!;
		} else {
			buffer = await toBuffer(fromValue(content).merge(compress(compression)));
			cache.set(key, buffer);
		}

		// Set up a mock stream
		const stream = fromValue(buffer);

		// Mock `read` to return a Promise with a mock stream and size
		vi.mocked(read).mockResolvedValue({ stream, size: buffer.length });
	}

	/** A source that never ends, so it only closes if the reader closes it. */
	function mockEndlessSource() {
		vi.clearAllMocks();
		const source = new Readable({
			read() {
				this.push('line\n'.repeat(1024 * 1024));
			},
		});
		vi.mocked(read).mockResolvedValue({ stream: new WFReadable(source), size: 1e9 });
		return source;
	}

	describe('should parse compressed and formatted files correctly', () => {
		for (const f of formats) {
			describe('format: ' + f.format, () => {
				for (const c of compressions) {
					it('compression: ' + c.compression, async () => {
						await mockSource(f.input, c.compression);
						const reader = await readDataFile('file.txt', {
							compression: c.compression,
							format: f.format,
						});
						expect(await toArray(reader)).toStrictEqual(f.output);
					});
				}
			});
		}
	});

	describe('should read empty files', () => {
		for (const f of formats) {
			it('format: ' + f.format, async () => {
				await mockSource('', 'none');
				const reader = await readDataFile('file.txt', {
					format: f.format,
				});
				expect(await toArray(reader)).toStrictEqual([]);
			});
		}
	});

	it('should preserve empty lines when reading the lines format', async () => {
		await mockSource('l1\n\nl2\nl3\n');
		const reader = await readDataFile('file.txt', { format: 'lines' });
		expect(await toArray(reader)).toStrictEqual(['l1', '', 'l2', 'l3']);
	});

	it('should finalize the progress bar when the source stream errors', async () => {
		vi.clearAllMocks();
		const errorStream = new Readable({ read() {} });
		vi.mocked(read).mockResolvedValue({ stream: new WFReadable(errorStream), size: 100 });

		const reader = await readDataFile('file.txt', { progress: true, format: 'lines' });
		setImmediate(() => errorStream.destroy(new Error('boom')));
		await expect(toArray(reader)).rejects.toThrow('boom');

		// close(false) keeps the partial value and terminates the terminal line.
		expect(mockProgressBarClose).toHaveBeenCalledTimes(1);
		expect(mockProgressBarClose).toHaveBeenCalledWith(false);
	});

	it('should finalize the progress bar when reading stops early', async () => {
		mockEndlessSource();
		const reader = await readDataFile('file.txt', { progress: true, format: 'lines' });
		for await (const _ of reader) break;
		await new Promise((r) => setTimeout(r, 20));

		expect(mockProgressBarClose).toHaveBeenCalledTimes(1);
	});

	it('should pass CSV options to the parser', async () => {
		await mockSource('1|"x|y"\n2\n');
		const onWarning = vi.fn();
		const reader = await readDataFile('file.csv', { format: 'csv', separator: '|', header: ['a', 'b'], onWarning });
		expect(await toArray(reader)).toStrictEqual([
			{ a: '1', b: 'x|y' },
			{ a: '2', b: undefined },
		]);
		expect(onWarning).toHaveBeenCalledTimes(1);
	});

	it('should emit arrays for CSV files without a header', async () => {
		await mockSource('1,2\n3,4\n');
		const rows: string[][] = await toArray(await readDataFile('file.csv', { format: 'csv', header: false }));
		expect(rows).toStrictEqual([
			['1', '2'],
			['3', '4'],
		]);
	});

	it('should not open the file if the options are invalid', async () => {
		vi.mocked(read).mockClear();
		await expect(readDataFile('file.csv', { format: 'csv', separator: '::' })).rejects.toThrow('"separator"');
		expect(read).not.toHaveBeenCalled();
	});

	it('should handle files with unknown format gracefully', async () => {
		await expect(
			readDataFile('file.unknown', {
				format: 'unknown' as unknown as 'ndjson',
			}),
		).rejects.toThrow('Unsupported format: unknown');
	});

	it('should track progress if enabled', async () => {
		await mockSource('1\n2\n3\n4\n5\n6\n7\n8\n9\n');
		const reader = await readDataFile('file.txt', {
			progress: true,
			format: 'lines',
		});
		const result = await toArray(reader);
		expect(MockProgressBar).toHaveBeenCalledWith(18);
		expect(result).toStrictEqual('1,2,3,4,5,6,7,8,9'.split(','));
	});
});
