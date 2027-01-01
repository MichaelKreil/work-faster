import { Readable, PassThrough, Writable } from 'node:stream';
import { Stream } from './index.js';

describe('public API', () => {
	it('should export the stream classes', () => {
		expect(new Stream.WFReadable(new Readable())).toBeInstanceOf(Stream.WFReadable);
		expect(new Stream.WFTransform(new PassThrough())).toBeInstanceOf(Stream.WFTransform);
		expect(new Stream.WFWritable(new Writable())).toBeInstanceOf(Stream.WFWritable);
	});
});
