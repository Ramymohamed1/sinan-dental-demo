'use strict';
/**
 * Response compression.
 *
 * Nothing in the app compressed anything: the home page went out at 34 KB, the stylesheet
 * at 41 KB and `/api/catalog` at 12 KB, on every visit, over the mobile connections most
 * patients will use. There is no `compression` dependency in this project and the demo is
 * meant to stay at two dependencies, so this is the small version: buffer the body, gzip
 * it if the client asked and it is worth it, otherwise send it untouched.
 *
 * Two rules that are not obvious:
 *
 *   - Only text-shaped responses are compressed. Images and fonts are already compressed,
 *     and re-compressing them costs CPU for a few bytes.
 *   - Callers pass a `skip` predicate, and app.js skips every path that carries patient
 *     data. Gzip over a page that mixes a CSRF token with text the patient typed is the
 *     BREACH setup; the public site and the catalog are the win, and they are the paths
 *     that carry neither.
 *
 * The body is held in memory, so this assumes no streaming response larger than a page.
 * That is true here (the biggest thing served is a 41 KB stylesheet).
 */
const zlib = require('node:zlib');

const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml)|image\/svg\+xml)/i;
const DEFAULT_THRESHOLD = 1024;

function toBuffer(chunk, encoding) {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === 'string') return Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8');
  return Buffer.from(chunk);
}

function compression({ threshold = DEFAULT_THRESHOLD, skip = () => false } = {}) {
  return function compress(req, res, next) {
    const accepts = String(req.headers['accept-encoding'] || '');
    // `gzip;q=0` means "do not use gzip", so a plain substring test is not enough.
    const wantsGzip = /\bgzip\b(?!\s*;\s*q=0)/i.test(accepts);
    if (!wantsGzip || req.method === 'HEAD' || skip(req)) return next();

    const chunks = [];
    let length = 0;
    let bypass = false;

    const write = res.write.bind(res);
    const end = res.end.bind(res);

    res.write = function writeChunk(chunk, encoding, callback) {
      if (typeof encoding === 'function') {
        callback = encoding;
        encoding = undefined;
      }
      if (bypass || chunk === undefined || chunk === null) return write(chunk, encoding, callback);
      const buffer = toBuffer(chunk, encoding);
      chunks.push(buffer);
      length += buffer.length;
      if (callback) callback();
      return true;
    };

    res.end = function endChunk(chunk, encoding, callback) {
      if (typeof chunk === 'function') {
        callback = chunk;
        chunk = undefined;
      }
      if (typeof encoding === 'function') {
        callback = encoding;
        encoding = undefined;
      }
      if (bypass) return end(chunk, encoding, callback);
      if (chunk !== undefined && chunk !== null) {
        const buffer = toBuffer(chunk, encoding);
        chunks.push(buffer);
        length += buffer.length;
      }

      // A handler that already chose an encoding, or a body with no content type, is left
      // alone: the second encoder would produce something the client cannot read.
      const type = String(res.getHeader('Content-Type') || '');
      const alreadyEncoded = res.getHeader('Content-Encoding');
      if (alreadyEncoded || length === 0 || length < threshold || !COMPRESSIBLE.test(type)) {
        bypass = true;
        if (length) res.setHeader('Content-Length', String(length));
        return end(Buffer.concat(chunks), callback);
      }

      let gzipped;
      try {
        gzipped = zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
      } catch {
        bypass = true;
        res.setHeader('Content-Length', String(length));
        return end(Buffer.concat(chunks), callback);
      }
      // A tiny page can grow when gzipped; sending the larger body is worse than not
      // compressing.
      if (gzipped.length >= length) {
        bypass = true;
        res.setHeader('Content-Length', String(length));
        return end(Buffer.concat(chunks), callback);
      }

      bypass = true;
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(gzipped.length));
      // Caches keyed on the encoding need to know the body varies by Accept-Encoding.
      res.setHeader('Vary', 'Accept-Encoding');
      return end(gzipped, callback);
    };

    return next();
  };
}

module.exports = compression;
module.exports.COMPRESSIBLE = COMPRESSIBLE;
