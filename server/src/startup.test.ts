import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { listenWithoutLoggingAddress } from './startup.js';

describe('listenWithoutLoggingAddress', () => {
  it('writes no log record with an empty message at startup', async () => {
    const records: Array<Record<string, unknown>> = [];
    const app = Fastify({
      logger: {
        level: 'info',
        stream: {
          write: (line: string) => {
            records.push(JSON.parse(line) as Record<string, unknown>);
          },
        },
      },
    });

    try {
      await listenWithoutLoggingAddress(app, {
        host: '127.0.0.1',
        port: 0,
        // The old startup passed this resolver; it produced a record with an
        // empty message even though the address was hidden.
        listenTextResolver: () => '',
      });
      app.log.info('server started');

      expect(records.map((record) => record.msg)).toEqual(['server started']);
      expect(records.filter((record) => record.msg === '')).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
