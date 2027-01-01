import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough, Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { WFReadable } from './classes.js';
import {
	asLines,
	decompress,
	fromValue,
	merge,
	pipeline,
	read,
	split,
	toArray,
	wrapTransform,
	wrapWrite,
} from './index.js';

async function* failingSource() {
	yield 'a\nb\n';
	throw new Error('source failed');
}

const nextTurn = () => new Promise((r) => setTimeout(r, 20));

describe('error propagation between connected streams', () => {
	it('should pass a source error through merge', async () => {
		const merged = new WFReadable<string>(Readable.from(failingSource())).merge(split());
		await expect(toArray(merged)).rejects.toThrow('source failed');
	});

	it('should pass a source error through pipe', async () => {
		const piped = new WFReadable<string>(Readable.from(failingSource())).pipe(split());
		await expect(toArray(piped)).rejects.toThrow('source failed');
	});

	it('should pass a source error through a chain of merged transforms', async () => {
		const chain = merge(
			merge(
				split(),
				wrapTransform((s: string) => s + '!'),
			),
			wrapTransform((s: string) => s + '?'),
		);
		const merged = new WFReadable<string>(Readable.from(failingSource())).merge(chain);
		await expect(toArray(merged)).rejects.toThrow('source failed');
	});

	it('should pass a source error through asLines', async () => {
		const lines = asLines(new WFReadable<string>(Readable.from(failingSource())));
		await expect(
			(async () => {
				for await (const _ of lines);
			})(),
		).rejects.toThrow('source failed');
	});

	it('should report corrupt compressed data from the middle of a chain', async () => {
		const merged = fromValue(Buffer.from('this is not gzip')).merge(decompress('gzip')).merge(split());
		await expect(toArray(merged)).rejects.toThrow('incorrect header check');
	});

	it('should report truncated compressed data', async () => {
		const truncated = gzipSync('a\nb\n'.repeat(1000)).subarray(0, 30);
		const merged = fromValue(truncated).merge(decompress('gzip')).merge(split());
		await expect(toArray(merged)).rejects.toThrow('unexpected end of file');
	});

	it('should fail when an HTTP connection drops during the download', async () => {
		const server = createServer((_req, res) => {
			res.writeHead(200, { 'content-length': 1000 });
			res.write('a\nb\n');
			setTimeout(() => res.destroy(), 20);
		});
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
		try {
			const { stream } = await read(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
			await expect(toArray(stream.merge(split()))).rejects.toThrow('aborted');
		} finally {
			server.close();
		}
	});

	it('should fail when the source is destroyed without an error', async () => {
		const source = new Readable({ read() {} });
		setTimeout(() => source.destroy(), 10);
		await expect(toArray(new WFReadable<string>(source).merge(split()))).rejects.toThrow('Premature close');
	});

	it('should fail when the source was already destroyed', async () => {
		const source = new Readable({ read() {} });
		source.destroy();
		await nextTurn();
		await expect(toArray(new WFReadable<string>(source).merge(split()))).rejects.toThrow('Premature close');
	});

	it('should fail when a stage inside merged transforms closes without an error', async () => {
		const stage = new PassThrough();
		const merged = merge(wrapTransform<Buffer, Buffer>(new PassThrough()), wrapTransform<Buffer, Buffer>(stage));
		setTimeout(() => stage.destroy(), 10);
		await expect(toArray(merged)).rejects.toThrow('Premature close');
	});

	it('should reject write() when the destination fails during backpressure', async () => {
		const merged = merge(
			wrapTransform<number, number>(new PassThrough({ objectMode: true, highWaterMark: 1 })),
			wrapWrite(async () => {
				await nextTurn();
				throw new Error('destination failed');
			}),
		);
		await expect(
			(async () => {
				for (let i = 0; i < 100; i++) await merged.write(i);
			})(),
		).rejects.toThrow('destination failed');
		await expect(merged.end()).rejects.toThrow('destination failed');
	});
});

describe('pipeline with streams that close early', () => {
	it('should reject when the source closes without an error', async () => {
		const source = new Readable({ read() {} });
		setTimeout(() => source.destroy(), 10);
		await expect(pipeline(source, () => {})).rejects.toThrow('Premature close');
	});

	it('should reject when a transform closes without an error', async () => {
		const source = new Readable({ read() {} });
		const transform = new PassThrough();
		setTimeout(() => transform.destroy(), 10);
		await expect(pipeline(source, transform, () => {})).rejects.toThrow('Premature close');
		expect(source.destroyed).toBe(true);
	});

	it('should reject when a stream feeding a merged source fails', async () => {
		const source = new WFReadable<string>(Readable.from(failingSource())).merge(split());
		await expect(pipeline(source, () => {})).rejects.toThrow('source failed');
	});
});

describe('releasing the source', () => {
	const endless = () => {
		const source = new Readable({
			read() {
				this.push('line\n'.repeat(4 * 1024 * 1024));
			},
		});
		return { source, wrapped: new WFReadable<string>(source) };
	};

	it('should destroy the source when asLines is stopped early', async () => {
		const { source, wrapped } = endless();
		for await (const _ of asLines(wrapped)) break;
		await nextTurn();
		expect(source.destroyed).toBe(true);
	});

	it('should destroy the source when a merged chain is stopped early', async () => {
		const { source, wrapped } = endless();
		for await (const _ of wrapped.merge(split()).merge(wrapTransform((s: string) => s))) break;
		await nextTurn();
		expect(source.destroyed).toBe(true);
	});

	it('should keep the source alive while another destination still reads from it', async () => {
		const source = new PassThrough();
		const wrapped = new WFReadable<Buffer>(source);
		const first = new PassThrough();
		const second = wrapped.pipe(wrapTransform<Buffer, Buffer>(new PassThrough()));
		wrapped.pipe(wrapTransform<Buffer, Buffer>(first));

		first.destroy();
		await nextTurn();
		expect(source.destroyed).toBe(false);

		source.end('data');
		expect(Buffer.concat(await toArray(second)).toString()).toBe('data');
	});
});
