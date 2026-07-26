const { distanceMeters, isWithinRadius } = require("../src/utils/geo");

describe("distanceMeters", () => {
  test("returns ~0 for identical points", () => {
    expect(distanceMeters(6.5244, 3.3792, 6.5244, 3.3792)).toBeLessThan(1);
  });

  test("returns a sane distance for two nearby points", () => {
    // ~0.0005 degrees latitude ≈ 55m
    const d = distanceMeters(6.5244, 3.3792, 6.5249, 3.3792);
    expect(d).toBeGreaterThan(45);
    expect(d).toBeLessThan(65);
  });

  test("is symmetric", () => {
    const a = distanceMeters(6.5244, 3.3792, 6.53, 3.39);
    const b = distanceMeters(6.53, 3.39, 6.5244, 3.3792);
    expect(a).toBeCloseTo(b, 5);
  });
});

describe("isWithinRadius", () => {
  const base = { sessionLat: 6.5244, sessionLng: 3.3792, radiusM: 60 };

  test("accepts a point well inside the radius", () => {
    const result = isWithinRadius({ ...base, pointLat: 6.5244, pointLng: 3.3792, accuracyM: 5 });
    expect(result.withinRadius).toBe(true);
  });

  test("rejects a point far outside the radius", () => {
    const result = isWithinRadius({ ...base, pointLat: 6.6, pointLng: 3.3792, accuracyM: 5 });
    expect(result.withinRadius).toBe(false);
  });

  test("extends effective radius for low-accuracy (indoor GPS) readings", () => {
    // ~90m away — outside the raw 60m radius, but within reach once a
    // generous accuracy margin is applied. This is the indoor-GPS
    // accommodation called out in the design doc.
    const tightResult = isWithinRadius({ ...base, pointLat: 6.5252, pointLng: 3.3792, accuracyM: 0 });
    const lenientResult = isWithinRadius({ ...base, pointLat: 6.5252, pointLng: 3.3792, accuracyM: 40 });
    expect(tightResult.withinRadius).toBe(false);
    expect(lenientResult.withinRadius).toBe(true);
  });

  test("caps leniency so accuracy can't unlock unlimited distance", () => {
    // Even with a huge reported accuracy, a point genuinely far away
    // (well beyond radius + radius) must still fail.
    const result = isWithinRadius({ ...base, pointLat: 6.6, pointLng: 3.3792, accuracyM: 10000 });
    expect(result.withinRadius).toBe(false);
  });
});
