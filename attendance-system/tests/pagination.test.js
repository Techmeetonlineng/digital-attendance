const { parsePagination, paginationMeta, DEFAULT_LIMIT, MAX_LIMIT } = require("../src/utils/pagination");

describe("parsePagination", () => {
  test("defaults when no query params given", () => {
    expect(parsePagination({})).toEqual({ limit: DEFAULT_LIMIT, offset: 0 });
  });

  test("respects valid limit and offset", () => {
    expect(parsePagination({ limit: "20", offset: "40" })).toEqual({ limit: 20, offset: 40 });
  });

  test("caps limit at MAX_LIMIT", () => {
    expect(parsePagination({ limit: "9999" }).limit).toBe(MAX_LIMIT);
  });

  test("falls back to default for zero or negative limit", () => {
    expect(parsePagination({ limit: "0" }).limit).toBe(DEFAULT_LIMIT);
    expect(parsePagination({ limit: "-10" }).limit).toBe(DEFAULT_LIMIT);
  });

  test("falls back to zero for negative offset", () => {
    expect(parsePagination({ offset: "-5" }).offset).toBe(0);
  });

  test("falls back to defaults for non-numeric input", () => {
    expect(parsePagination({ limit: "abc", offset: "xyz" })).toEqual({ limit: DEFAULT_LIMIT, offset: 0 });
  });
});

describe("paginationMeta", () => {
  test("hasMore is true when there are more results after this page", () => {
    const meta = paginationMeta({ limit: 20, offset: 0, total: 55 });
    expect(meta.hasMore).toBe(true);
  });

  test("hasMore is false on the last page", () => {
    const meta = paginationMeta({ limit: 20, offset: 40, total: 55 });
    expect(meta.hasMore).toBe(false);
  });

  test("hasMore is false when total fits in one page", () => {
    const meta = paginationMeta({ limit: 50, offset: 0, total: 10 });
    expect(meta.hasMore).toBe(false);
  });
});
