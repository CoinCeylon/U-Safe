import type { FastifyInstance, FastifyListenOptions } from 'fastify';

/**
 * Fastify always emits an info record for the listen event and
 * `listenTextResolver` can only change its text, not remove it. An empty
 * resolver therefore produces a record with `msg: ""`. Silence the logger for
 * the duration of `listen` and restore it before the caller writes its own
 * startup record.
 */
export const listenWithoutLoggingAddress = async (
  app: FastifyInstance,
  options: FastifyListenOptions,
): Promise<void> => {
  const level = app.log.level;
  app.log.level = 'silent';
  try {
    await app.listen(options);
  } finally {
    app.log.level = level;
  }
};
