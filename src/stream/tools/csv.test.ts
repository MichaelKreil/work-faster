import { type CsvOptions, type CsvWarning } from './csv.js';
import { parser } from './parser.js';
import { fromArray, toArray } from './utils.js';

const utf8 = (text: string) => Buffer.from(text, 'utf8');
const utf16be = (text: string) => Buffer.from(text, 'utf16le').swap16();

type Input = string | Buffer | (string | Buffer)[];

/** Parses `input` and returns the rows together with all warnings. */
async function parse(input: Input, options: CsvOptions = {}, format: 'csv' | 'tsv' = 'csv') {
	const warnings: CsvWarning[] = [];
	const onWarning = (warning: CsvWarning) => warnings.push(warning);
	const chunks = Array.isArray(input) ? input : [input];
	const rows = await toArray(fromArray(chunks).merge(parser(format, { onWarning, ...options })));
	return { rows, warnings, types: warnings.map((w) => w.type) };
}

/** All ways to cut the input into two chunks, and one chunk per byte. */
function* cuts(bytes: Buffer): Generator<Buffer[]> {
	for (let i = 0; i <= bytes.length; i++) yield [bytes.subarray(0, i), bytes.subarray(i)];
	yield Array.from(bytes, (_, i) => bytes.subarray(i, i + 1));
}

const AB = [
	{ a: '1', b: '2' },
	{ a: '3', b: '4' },
];

describe('CSV styles', () => {
	it.each<{ name: string; input: Buffer; options?: CsvOptions; format?: 'tsv'; expected: unknown[] }>([
		// Line endings
		{ name: 'Unix line endings', input: utf8('a,b\n1,2\n3,4\n'), expected: AB },
		{ name: 'Windows line endings', input: utf8('a,b\r\n1,2\r\n3,4\r\n'), expected: AB },
		{ name: 'old Mac line endings', input: utf8('a,b\r1,2\r3,4\r'), expected: AB },
		{ name: 'no final line ending', input: utf8('a,b\r\n1,2\r\n3,4'), expected: AB },
		{ name: 'blank lines', input: utf8('\r\na,b\r\n\r\n1,2\r\n3,4\r\n\r\n'), expected: AB },

		// Separators
		{ name: 'semicolons', input: utf8('a;b\n1;2\n3;4\n'), expected: AB },
		{ name: 'tabs', input: utf8('a\tb\n1\t2\n3\t4\n'), expected: AB },
		{ name: 'pipes', input: utf8('a|b\n1|2\n3|4\n'), expected: AB },
		{ name: 'a custom separator', input: utf8('a:b\n1:2\n3:4\n'), options: { separator: ':' }, expected: AB },
		{ name: 'a single column', input: utf8('a\n1\n2\n'), expected: [{ a: '1' }, { a: '2' }] },
		{
			name: 'German Excel (semicolons, decimal commas, sep line)',
			input: utf8('sep=;\r\nOrt;Fläche;Preis\r\nKöln;405,2;1.234,50\r\n"Halle; Saale";135,0;\r\n'),
			expected: [
				{ Ort: 'Köln', Fläche: '405,2', Preis: '1.234,50' },
				{ Ort: 'Halle; Saale', Fläche: '135,0', Preis: '' },
			],
		},
		{
			name: 'a header containing more commas than semicolons',
			input: utf8('"last, first, title";age\n"Doe, Jane, Dr.";30\n"Roe, Max, ";40\n'),
			expected: [
				{ 'last, first, title': 'Doe, Jane, Dr.', age: '30' },
				{ 'last, first, title': 'Roe, Max, ', age: '40' },
			],
		},

		// Quotes
		{
			name: 'quoted separators, quotes and line breaks',
			input: utf8('a,b\r\n"x,y","say ""hi"""\r\n"line 1\r\nline 2",""\r\n'),
			expected: [
				{ a: 'x,y', b: 'say "hi"' },
				{ a: 'line 1\r\nline 2', b: '' },
			],
		},
		{ name: 'quotes around everything', input: utf8('"a","b"\n"1","2"\n"3","4"'), expected: AB },
		{ name: 'spaces before and after quotes', input: utf8('"a", "b" \n"1", "2"\n"3" ,"4"\n'), expected: AB },
		{ name: 'quotes inside unquoted text', input: utf8('a,b\n5" pipe,6"\n'), expected: [{ a: '5" pipe', b: '6"' }] },
		{ name: 'only escaped quotes', input: utf8('a,b\n"""","""x"\n'), expected: [{ a: '"', b: '"x' }] },
		{ name: 'an empty quoted line', input: utf8('a\n""\n1\n'), expected: [{ a: '' }, { a: '1' }] },
		{
			name: 'single quotes',
			input: utf8("a,b\n'x,y','it''s'\n"),
			options: { quote: "'" },
			expected: [{ a: 'x,y', b: "it's" }],
		},
		{
			name: 'backslash escapes',
			input: utf8('a,b\n"say \\"hi\\", ok","C:\\\\dir\\n"\n'),
			options: { escape: '\\' },
			expected: [{ a: 'say "hi", ok', b: 'C:\\dir\\n' }],
		},
		{
			name: 'quotes switched off',
			input: utf8('a,b\n"x,y"\n'),
			options: { quote: false },
			expected: [{ a: '"x', b: 'y"' }],
		},

		// TSV
		{ name: 'TSV', format: 'tsv', input: utf8('a\tb\r\n1\t2\r\n3\t4\r\n'), expected: AB },
		{
			name: 'TSV with stray quotes',
			format: 'tsv',
			input: utf8('a\tb\n"open\t2\n3\t4"\n'),
			expected: [
				{ a: '"open', b: '2' },
				{ a: '3', b: '4"' },
			],
		},
		{
			name: 'TSV with quoting enabled',
			format: 'tsv',
			input: utf8('a\tb\n"x\ty"\t2\n'),
			options: { quote: '"' },
			expected: [{ a: 'x\ty', b: '2' }],
		},

		// Headers
		{
			name: 'own column names',
			input: utf8('1,2\n3,4\n'),
			options: { header: ['a', 'b'] },
			expected: AB,
		},
		{
			name: 'no header',
			input: utf8('1,2\n3,4\n'),
			options: { header: false },
			expected: [
				['1', '2'],
				['3', '4'],
			],
		},

		// Encodings
		{ name: 'UTF-8 with BOM', input: utf8('\ufeffa,b\n1,2\n3,4\n'), expected: AB },
		{ name: 'UTF-8 with BOM and quotes', input: utf8('\ufeff"a","b"\n1,2\n3,4\n'), expected: AB },
		{
			name: 'UTF-16LE with BOM',
			input: Buffer.from('\ufeffä\tb\r\n€\t2\r\n', 'utf16le'),
			expected: [{ ä: '€', b: '2' }],
		},
		{ name: 'UTF-16BE with BOM', input: utf16be('\ufeffä;b\r\n€;2\r\n'), expected: [{ ä: '€', b: '2' }] },
		{
			name: 'UTF-16LE without BOM',
			input: Buffer.from('a,b\n\u010a,2\n', 'utf16le'),
			options: { encoding: 'utf16le' },
			expected: [{ a: '\u010a', b: '2' }],
		},
		{
			name: 'Windows-1252',
			input: Buffer.from([0x61, 0x3b, 0x62, 0x0a, 0xe4, 0x3b, 0x80, 0x0a]),
			options: { encoding: 'windows-1252' },
			expected: [{ a: 'ä', b: '€' }],
		},
	])('should parse $name', async ({ input, options, format, expected }) => {
		for (const chunks of cuts(input)) {
			const { rows, types } = await parse(chunks, options, format);
			expect(rows).toEqual(expected);
			expect(types).toEqual([]);
		}
	});

	it('should not change text chunks that are already decoded', async () => {
		const { rows } = await parse(['\ufeffa;b\n', 'ä;€\n'], { encoding: 'windows-1252' });
		expect(rows).toEqual([{ a: 'ä', b: '€' }]);
	});

	it('should treat special column names as normal data', async () => {
		const { rows } = await parse('__proto__,b\n1,2\n');
		expect(Object.entries(rows[0] as object)).toEqual([
			['__proto__', '1'],
			['b', '2'],
		]);
	});

	it('should return nothing for empty files or a header alone', async () => {
		expect((await parse('')).rows).toEqual([]);
		expect((await parse('\r\n\r\n')).rows).toEqual([]);
		expect((await parse('a,b\n')).rows).toEqual([]);
		expect((await parse([])).rows).toEqual([]);
	});

	it('should parse many rows across large chunks', async () => {
		const count = 50_000;
		const text = 'id,text\n' + Array.from({ length: count }, (_, i) => `${i},"row ""${i}"",\n"\n`).join('');
		const bytes = utf8(text);
		const chunks = [];
		for (let i = 0; i < bytes.length; i += 65_537) chunks.push(bytes.subarray(i, i + 65_537));
		const { rows, types } = await parse(chunks);
		expect(rows.length).toBe(count);
		expect(rows[count - 1]).toEqual({ id: `${count - 1}`, text: `row "${count - 1}",\n` });
		expect(types).toEqual([]);
	});
});

describe('CSV warnings', () => {
	it('should warn about rows with a wrong number of columns', async () => {
		const { rows, warnings } = await parse('a,b\n1,2\n"multi\nline",2,3\n4\n');
		expect(rows).toEqual([
			{ a: '1', b: '2' },
			{ a: 'multi\nline', b: '2' },
			{ a: '4', b: undefined },
		]);
		expect(warnings).toMatchObject([
			{ type: 'column-count', line: 3 },
			{ type: 'column-count', line: 5, message: 'CSV line 5: expected 2 columns but found 1: "4"' },
		]);
		expect(warnings[0].message).toContain('CSV line 3: expected 2 columns but found 3');
	});

	it('should count lines correctly after blank lines and a sep line', async () => {
		const { warnings } = await parse('sep=;\r\n\r\na;b\r\n\r\n1\r\n');
		expect(warnings).toMatchObject([{ type: 'column-count', line: 5 }]);
	});

	it('should warn about duplicate and empty column names', async () => {
		const { warnings } = await parse('a,,a\n1,2,3\n');
		expect(warnings).toMatchObject([
			{ type: 'empty-header', line: 1, message: 'CSV line 1: column 2 has no name' },
			{ type: 'duplicate-header', line: 1, message: 'CSV line 1: column name "a" is used more than once' },
		]);
	});

	it('should keep text after a closing quote and warn', async () => {
		const { rows, warnings } = await parse('a,b\n"x"yz,2\n"x"y"z","q"r\n');
		expect(rows).toEqual([
			{ a: 'xyz', b: '2' },
			{ a: 'xy"z"', b: 'qr' },
		]);
		expect(warnings.map((w) => [w.type, w.line])).toEqual([
			['text-after-quote', 2],
			['text-after-quote', 3],
			['text-after-quote', 3],
		]);
	});

	it('should warn when several separators fit equally well', async () => {
		const { warnings } = await parse('a,b;c\n1,2;3\n4,5;6\n');
		expect(warnings[0]).toMatchObject({ type: 'separator', line: 1 });
		expect(warnings[0].message).toMatch(/could be "," or ";"/);
	});

	it.each([
		['Windows-1252 read as UTF-8', Buffer.from('a,b\n1,2\nK\xf6ln,2\n', 'latin1')],
		['UTF-16 without BOM', Buffer.from('a,b\n1,2\nK,2\n', 'utf16le').subarray(0)],
	])('should warn about a wrong encoding: %s', async (_name, input) => {
		const { warnings } = await parse(input);
		const warning = warnings.find((w) => w.type === 'encoding');
		expect(warning?.message).toContain('encoding');
	});

	it('should emit one process warning per type without a callback', async () => {
		const emit = vi.spyOn(process, 'emitWarning').mockImplementation(() => {});
		try {
			await toArray(fromArray(['a,b\n1\n2\n3\n"x"y,1\n']).merge(parser('csv')));
			expect(emit.mock.calls.map((call) => String(call[0]))).toEqual([
				expect.stringContaining('CSV line 2: expected 2 columns but found 1'),
				expect.stringContaining('CSV line 5: text after the closing quote'),
			]);
		} finally {
			emit.mockRestore();
		}
	});

	it('should turn warnings into errors in strict mode', async () => {
		await expect(parse('a,b\n1,2\n3\n', { strict: true })).rejects.toThrow('CSV line 3: expected 2 columns');
	});

	it('should pass on errors thrown by the callback', async () => {
		const onWarning = () => {
			throw new Error('too bad');
		};
		await expect(parse('a,b\n1\n', { onWarning })).rejects.toThrow('too bad');
	});
});

describe('CSV errors', () => {
	it('should report where an unclosed quote was opened', async () => {
		const input = utf8('a,b\n1,2\n3,"never closed\n5,6\n7,8\n');
		for (const chunks of cuts(input)) {
			await expect(parse(chunks)).rejects.toThrow(/^CSV line 3: quote is never closed.*never closed/);
		}
	});

	it('should report an unclosed quote in the header', async () => {
		await expect(parse('"a,b\n1,2\n')).rejects.toThrow('CSV line 1: quote is never closed');
	});

	it('should stop when a row exceeds maxRowSize', async () => {
		const chunks = Array<Buffer>(50).fill(Buffer.alloc(1000, 0x41));
		await expect(parse(['a,b\n"', ...chunks], { maxRowSize: 10_000 })).rejects.toThrow(/CSV line 2: .*10000/);
		await expect(parse(['a,b\n1,2\n', ...chunks], { maxRowSize: 10_000 })).rejects.toThrow(/CSV line 3: .*10000/);
		await expect(parse(chunks, { maxRowSize: 10_000 })).rejects.toThrow(/CSV line 1: .*10000/);
	});

	it.each<[string, CsvOptions]>([
		['separator', { separator: '' }],
		['separator', { separator: '::' }],
		['separator', { separator: '\n' }],
		['quote', { quote: '""' }],
		['quote', { quote: ',', separator: ',' }],
		['escape', { escape: '' }],
		['escape', { escape: '\\', quote: false }],
		['header', { header: [] }],
		['encoding', { encoding: 'klingon' }],
		['maxRowSize', { maxRowSize: 0 }],
	])('should reject an invalid %s option: %o', (name, options) => {
		expect(() => parser('csv', options)).toThrow(new RegExp(`Invalid CSV option "${name}"`));
	});
});
