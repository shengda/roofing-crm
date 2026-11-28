import { SearchInput } from "@crm/shared";
import { describe, expect, test } from "vitest";
import {
  createOracleData,
  OracleContractError,
  OracleManifestMismatch,
  OracleUnavailable,
  scoreCandidate,
} from "../src/index.ts";
import { CID, fakeOracle, FTL, OTHER_CID, permit, property } from "./fake-oracle.ts";

const oracle = (f: ReturnType<typeof fakeOracle>, timeoutMs = 10_000) =>
  createOracleData({ apiUrl: "http://oracle.test", expectedManifestCid: CID, fetchImpl: f.fetch, timeoutMs });
const search = (over: Partial<SearchInput> = {}) => SearchInput.parse({ center: FTL, ...over });

describe("search", () => {
  test("merges aged roofs and open permits into one candidate per property", async () => {
    const f = fakeOracle({
      properties: [property(), property({ parcel_identifier: "504203010020", roof_age_years: 18 })],
      permits: [
        permit(),
        permit({ permit_key: "ftl:R-2", parcel_identifier: "504203010030", lat: 26.13, lon: -80.15 }),
      ],
    });
    const r = await oracle(f).search(search());
    expect(r.candidates.map((c) => c.propertyId).sort()).toEqual([
      "504203010010",
      "504203010020",
      "504203010030",
    ]);
    const both = r.candidates.find((c) => c.propertyId === "504203010010")!;
    expect(both.roofAgeYears).toBe(25);
    expect(both.openRoofPermits).toHaveLength(1);
    expect(r.manifestCid).toBe(CID);
  });

  test("a permit-only candidate keeps its property's roof age; the aged layer asks for a spread across the radius", async () => {
    const f = fakeOracle({
      permits: [
        permit({ permit_key: "p", parcel_identifier: "P", roof_age_years: 64, roof_age_basis: "year_built" }),
      ],
    });
    const r = await oracle(f).search(search({ layers: ["open_permits", "aged_roofs"] }));
    expect(r.candidates.find((c) => c.propertyId === "P")).toMatchObject({
      roofAgeYears: 64,
      roofAgeBasis: "year_built",
    });
    expect(f.calls.find((c) => c.startsWith("/api/query/aged-roofs"))).toContain("order=spread");
  });

  test("candidates sort by score, long-open permits first among ties", async () => {
    const f = fakeOracle({
      permits: [
        permit({ permit_key: "a", parcel_identifier: "A", open_days: 400, open_years: 1.1 }),
        permit({ permit_key: "b", parcel_identifier: "B", open_days: 700, open_years: 1.9 }),
        permit({ permit_key: "c", parcel_identifier: "C", open_days: 3000, open_years: 8.2 }),
      ],
    });
    const r = await oracle(f).search(search({ layers: ["open_permits"] }));
    // A and B both score 35 (one full open year); B has been open longer.
    expect(r.candidates.map((c) => [c.propertyId, c.score])).toEqual([
      ["C", 30 + 40],
      ["B", 35],
      ["A", 35],
    ]);
  });

  test("with only the permit layer, the longest-open permit is first even on a lower score", async () => {
    const f = fakeOracle({
      permits: [
        // Six years open on a 60-year roof scores higher than eight years on an unknown roof.
        permit({
          permit_key: "six",
          parcel_identifier: "SIX",
          open_days: 2200,
          open_years: 6,
          roof_age_years: 60,
          roof_age_basis: "year_built",
        }),
        permit({ permit_key: "eight", parcel_identifier: "EIGHT", open_days: 3000, open_years: 8.2 }),
      ],
    });
    const permitsOnly = await oracle(f).search(search({ layers: ["open_permits"] }));
    expect(permitsOnly.candidates.map((c) => c.propertyId)).toEqual(["EIGHT", "SIX"]);
    const both = await oracle(f).search(search({ layers: ["open_permits", "aged_roofs"] }));
    expect(both.candidates[0]!.propertyId).toBe("SIX");
  });

  test("permit-only list: a young roof goes last, and a closed permit's age does not count", async () => {
    const f = fakeOracle({
      permits: [
        // Open 9 years, but the roof is 4: likely already replaced.
        permit({
          permit_key: "y",
          parcel_identifier: "YOUNG",
          open_days: 3300,
          open_years: 9,
          roof_age_years: 4,
        }),
        permit({
          permit_key: "o",
          parcel_identifier: "OLD",
          open_days: 2200,
          open_years: 6,
          roof_age_years: 40,
        }),
        // Completed long ago: its 12 years do not rank it as long-open.
        permit({
          permit_key: "c",
          parcel_identifier: "CLOSED",
          status: "completed",
          open_days: 4400,
          open_years: 12,
          roof_age_years: 40,
        }),
      ],
    });
    const r = await oracle(f).search(
      search({ layers: ["open_permits"], permitStatus: ["open", "completed"] }),
    );
    expect(r.candidates.map((c) => c.propertyId)).toEqual(["OLD", "CLOSED", "YOUNG"]);
  });

  test("vacant land and bare parcels are never candidates, on either layer", async () => {
    const f = fakeOracle({
      properties: [
        property(),
        property({ parcel_identifier: "VACANT", property_type: "VacantLand", roof_age_years: 85 }),
      ],
      permits: [
        permit({ permit_key: "v", parcel_identifier: "LAND", property_type: "LandParcel", open_days: 3230 }),
      ],
    });
    const r = await oracle(f).search(search());
    expect(r.candidates.map((c) => c.propertyId)).toEqual(["504203010010"]);
  });

  test("aged roofs: the oldest in the radius are fetched too, and equal scores sort oldest first", async () => {
    const f = fakeOracle({
      properties: [
        property({ parcel_identifier: "AGE60", roof_age_years: 60 }),
        property({ parcel_identifier: "AGE125", roof_age_years: 125 }),
        property({ parcel_identifier: "AGE40", roof_age_years: 40 }),
      ],
    });
    const r = await oracle(f).search(search({ layers: ["aged_roofs"] }));
    // 40, 60 and 125 years all reach the score cap (60); roof age breaks the tie.
    expect(r.candidates.map((c) => c.propertyId)).toEqual(["AGE125", "AGE60", "AGE40"]);
    const aged = f.calls.filter((c) => c.startsWith("/api/query/aged-roofs"));
    expect(aged.some((c) => c.includes("order=spread"))).toBe(true);
    expect(aged.some((c) => c.includes("order=oldest") && c.includes("limit=100"))).toBe(true);
  });

  test("a pin outside Broward returns outsideCoverage and calls no Oracle API", async () => {
    const f = fakeOracle({ properties: [property()] });
    const r = await oracle(f).search(search({ center: { lat: 26.1, lon: -79.8 } })); // Atlantic Ocean
    expect(r).toMatchObject({ candidates: [], outsideCoverage: true });
    expect(f.calls).toEqual([]);
  });

  test("jurisdictions in the radius without permit data are reported", async () => {
    const f = fakeOracle({
      properties: [property()],
      uncovered: [{ name: "City of Plantation", status: "skipped", parcels: 9 }],
    });
    expect((await oracle(f).search(search())).permitGaps).toEqual(["City of Plantation"]);
  });

  test("rows of another run are refused, never mixed in", async () => {
    const f = fakeOracle({ properties: [property({ manifest_cid: OTHER_CID })] });
    await expect(oracle(f).search(search())).rejects.toBeInstanceOf(OracleManifestMismatch);
  });

  test("a layer that hits the row limit is reported as capped", async () => {
    const many = Array.from({ length: 2000 }, (_, i) =>
      property({ parcel_identifier: `5042${String(i).padStart(8, "0")}` }),
    );
    const f = fakeOracle({ properties: many, permits: [] });
    const r = await oracle(f).search(search());
    expect(r.capped).toEqual(["aged_roofs"]);
    expect(r.rowLimit).toBe(2000);
    const few = await oracle(fakeOracle({ properties: [property()] })).search(search());
    expect(few.capped).toEqual([]);
  });

  test("a permit-status filter keeps only those permits", async () => {
    const f = fakeOracle({
      permits: [permit(), permit({ permit_key: "x", parcel_identifier: "X", status: "needs_review" })],
    });
    const r = await oracle(f).search(search({ layers: ["open_permits"], permitStatus: ["needs_review"] }));
    expect(r.candidates.map((c) => c.propertyId)).toEqual(["X"]);
  });
});

describe("scoreCandidate", () => {
  test("22-year roof + permit open 6 years, threshold 15 → 114 with both reasons", () => {
    const c = {
      propertyId: "p",
      propertyCid: null,
      address: null,
      city: null,
      lat: 0,
      lon: 0,
      roofAgeYears: 22,
      roofAgeBasis: "year_built",
      openRoofPermits: [
        {
          permitId: "x",
          openDays: 6 * 365.25,
          status: "open" as const,
          contractorName: "Acme",
          contractorLicenseStatus: "C",
          bbbGrade: null,
        },
      ],
    };
    const s = scoreCandidate(c, { minRoofAgeYears: 15 });
    expect(s.score).toBe(54 + 60);
    expect(s.reasons).toEqual([
      "Roof 22 years old (threshold 15; basis: year built)",
      "Roofing permit open 6 years",
    ]);
  });

  test("a contractor with a non-current DBPR status or a D/F BBB grade adds 3 (a tie-breaker)", () => {
    const base = {
      propertyId: "p",
      propertyCid: null,
      address: null,
      city: null,
      lat: 0,
      lon: 0,
      roofAgeYears: null,
      roofAgeBasis: "unknown",
    };
    const p = {
      permitId: "x",
      openDays: 10,
      status: "open" as const,
      contractorName: "Acme",
      contractorLicenseStatus: "C",
      bbbGrade: null,
    };
    expect(scoreCandidate({ ...base, openRoofPermits: [p] }, { minRoofAgeYears: 15 }).score).toBe(30);
    expect(
      scoreCandidate(
        { ...base, openRoofPermits: [{ ...p, contractorLicenseStatus: "S" }] },
        { minRoofAgeYears: 15 },
      ).score,
    ).toBe(33);
    expect(
      scoreCandidate({ ...base, openRoofPermits: [{ ...p, bbbGrade: "F" }] }, { minRoofAgeYears: 15 }).score,
    ).toBe(33);
  });

  test("open time keeps counting past 5 years and outweighs a flagged contractor", () => {
    const base = {
      propertyId: "p",
      propertyCid: null,
      address: null,
      city: null,
      lat: 0,
      lon: 0,
      roofAgeYears: null,
      roofAgeBasis: "unknown" as const,
    };
    const permit = (years: number, status: string) => ({
      permitId: "x",
      openDays: years * 365.25,
      status: "open" as const,
      contractorName: "Acme",
      contractorLicenseStatus: status,
      bbbGrade: null,
    });
    const eight = scoreCandidate({ ...base, openRoofPermits: [permit(8, "C")] }, { minRoofAgeYears: 15 });
    const sixFlagged = scoreCandidate(
      { ...base, openRoofPermits: [permit(6, "S")] },
      { minRoofAgeYears: 15 },
    );
    expect(eight.score).toBe(70);
    expect(eight.score).toBeGreaterThan(sixFlagged.score);
  });
});

describe("health and failures", () => {
  test("health reports a mismatch when the Oracle serves another run", async () => {
    expect(await oracle(fakeOracle({ manifestCid: OTHER_CID })).health()).toEqual({
      ok: true,
      manifestCid: OTHER_CID,
      mismatch: true,
    });
    expect(await oracle(fakeOracle({})).health()).toEqual({ ok: true, manifestCid: CID, mismatch: false });
  });

  test("timeout and 5xx are typed OracleUnavailable errors", async () => {
    await expect(oracle(fakeOracle({ fail: "timeout" }), 50).search(search())).rejects.toBeInstanceOf(
      OracleUnavailable,
    );
    await expect(oracle(fakeOracle({ fail: 500 })).search(search())).rejects.toBeInstanceOf(
      OracleUnavailable,
    );
  });

  test("a response failing the contract schema is rejected", async () => {
    await expect(oracle(fakeOracle({ fail: "bad-shape" })).search(search())).rejects.toBeInstanceOf(
      OracleContractError,
    );
  });
});

describe("details", () => {
  test("property, signals, hasProperty and resolvePlace", async () => {
    const o = oracle(fakeOracle({ properties: [property()] }));
    expect((await o.property("504203010010"))?.property.address).toBe("100 SE 1st Ave");
    expect(await o.property("nope")).toBeNull();
    expect(await o.hasProperty("nope")).toBe(false);
    expect(await o.signalsFor("504203010010")).toEqual({
      roofAgeYears: 25,
      roofAgeBasis: "year_built",
      maxOpenDays: null,
      bbbGrade: null,
      ownerLocationClass: "in_county",
    });
    expect(await o.resolvePlace("Fort Lauderdale")).toEqual({ name: "Fort Lauderdale", ...FTL });
    expect(await o.resolvePlace("Springfield")).toBeNull();
  });
});
