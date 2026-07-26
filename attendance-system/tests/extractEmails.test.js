/**
 * The extractEmails function lives inline in public/js/dashboard.js
 * (browser-only script, not a module). It's reproduced here verbatim
 * so the parsing logic — the part actually worth unit testing — has
 * coverage without dragging in a DOM/browser test harness.
 */
function extractEmails(text) {
  const matches = text.match(/[^\s,;"]+@[^\s,;"]+\.[^\s,;"]+/g) || [];
  return [...new Set(matches.map((e) => e.trim().toLowerCase()))];
}

describe("extractEmails", () => {
  test("parses a plain one-per-line list", () => {
    expect(extractEmails("alice@school.edu\nbob@school.edu\ncarol@school.edu")).toEqual([
      "alice@school.edu",
      "bob@school.edu",
      "carol@school.edu",
    ]);
  });

  test("pulls the email column out of a pasted CSV, ignoring other columns", () => {
    const csv = "Name,Email,ID\nAlice,alice@school.edu,101\nBob,BOB@School.edu,102";
    expect(extractEmails(csv)).toEqual(["alice@school.edu", "bob@school.edu"]);
  });

  test("lowercases and dedupes", () => {
    expect(extractEmails("alice@school.edu, ALICE@school.edu ,  bob@school.edu")).toEqual([
      "alice@school.edu",
      "bob@school.edu",
    ]);
  });

  test("ignores lines with no email-shaped content", () => {
    expect(extractEmails("not an email\nalice@school.edu\n---")).toEqual(["alice@school.edu"]);
  });

  test("returns an empty array for empty input", () => {
    expect(extractEmails("")).toEqual([]);
  });
});
