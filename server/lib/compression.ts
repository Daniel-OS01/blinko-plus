import type { Request, Response, NextFunction } from 'express';
import zlib from 'zlib';

const COMPRESSIBLE = /^(text\/(?!event-stream)|application\/(json|javascript|xml|manifest\+json|wasm)|image\/svg\+xml)/i;
// User files need byte ranges and exact ETags; auth replies carry tokens next to submitted names (BREACH).
const SKIP_PATHS = /^\/api\/(file|s3file|auth)(\/|$)/i;

/**
 * Gzips text and JSON responses chunk by chunk. Every write is flushed, so
 * streamed replies (tRPC httpBatchStreamLink) keep arriving as they are produced.
 */
export function compression(req: Request, res: Response, next: NextFunction) {
  if (SKIP_PATHS.test(req.path)) return next();
  res.vary('Accept-Encoding');
  if (req.method === 'HEAD' || !req.acceptsEncodings().includes('gzip')) return next();

  const write = res.write.bind(res) as (chunk: any, ...args: any[]) => boolean;
  const end = res.end.bind(res) as (...args: any[]) => Response;
  let gzip: zlib.Gzip | undefined;
  let decided = false;
  let waiting = false;

  const start = () => {
    if (decided) return;
    decided = true;
    const length = res.getHeader('Content-Length');
    if (
      res.headersSent ||
      res.statusCode !== 200 ||
      res.getHeader('Content-Encoding') ||
      /no-transform/i.test(String(res.getHeader('Cache-Control') ?? '')) ||
      !COMPRESSIBLE.test(String(res.getHeader('Content-Type') ?? '')) ||
      (length !== undefined && Number(length) < 1024)
    ) return;

    res.setHeader('Content-Encoding', 'gzip');
    res.removeHeader('Content-Length');
    res.removeHeader('Accept-Ranges');
    const stream = zlib.createGzip({ flush: zlib.constants.Z_SYNC_FLUSH });
    stream.on('data', (chunk) => {
      if (!write(chunk)) {
        stream.pause();
        res.once('drain', () => stream.resume());
      }
    });
    stream.on('end', () => end());
    stream.on('error', () => res.destroy());
    res.once('close', () => {
      stream.destroy();
      // The destroyed stream never drains. Release a writer that waits for it, so its source is cancelled.
      if (waiting) res.emit('drain');
    });
    gzip = stream;
    // Gzip answers later, but from here on headersSent must be true: an error handler checks it before replying again.
    res.flushHeaders();
  };

  res.write = ((chunk: any, ...args: any[]) => {
    start();
    if (!gzip) return write(chunk, ...args);
    const ready = gzip.write(chunk, ...args);
    if (!ready && !waiting) {
      waiting = true;
      gzip.once('drain', () => {
        waiting = false;
        res.emit('drain');
      });
    }
    return ready;
  }) as Response['write'];

  res.end = ((chunk?: any, ...args: any[]) => {
    // A single end() with a body has not gone through write(), so its size is known here.
    if (!decided && chunk && typeof chunk !== 'function' && !res.headersSent && res.getHeader('Content-Length') === undefined) {
      res.setHeader('Content-Length', Buffer.byteLength(chunk));
      start();
      if (!gzip) res.removeHeader('Content-Length');
    }
    start();
    if (!gzip) return end(chunk, ...args);
    if (typeof chunk === 'function') gzip.end(chunk);
    else gzip.end(chunk, ...args);
    return res;
  }) as Response['end'];

  next();
}
