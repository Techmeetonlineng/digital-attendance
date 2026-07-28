const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Parses limit/offset query params with sane bounds, so no endpoint can
 * be asked to return an unbounded result set. Returns { limit, offset }
 * ready to splice into a parameterized SQL query.
 */
function parsePagination(query) {
  let limit = parseInt(query.limit, 10);
  let offset = parseInt(query.offset, 10);

  if (!Number.isFinite(limit) || limit <= 0) limit = DEFAULT_LIMIT;
  if (limit > MAX_LIMIT) limit = MAX_LIMIT;

  if (!Number.isFinite(offset) || offset < 0) offset = 0;

  return { limit, offset };
}

/** Standard envelope so every paginated endpoint has the same shape. */
function paginationMeta({ limit, offset, total }) {
  return { limit, offset, total, hasMore: offset + limit < total };
}

module.exports = { parsePagination, paginationMeta, DEFAULT_LIMIT, MAX_LIMIT };
