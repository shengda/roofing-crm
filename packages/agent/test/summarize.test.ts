import { expect, test } from "vitest";
import { summarizeRuns, type ToolRun } from "../src/summarize.ts";

const rows = [
  {
    parcel_identifier: "504202150320",
    address: "1515 NE 2 ST",
    lat: 26.12,
    lon: -80.12,
    source_url: "https://a/1",
  },
  {
    parcel_identifier: "504207080920",
    address: "800 SE 4 AVE",
    lat: 26.11,
    lon: -80.13,
    source_url: "https://a/2",
  },
];
const run: ToolRun = {
  tool: "find_aged_roofs",
  args: { lat: 26.12, lon: -80.14, radiusMiles: 5, minRoofAgeYears: 20 },
  output: { structuredContent: { rows } },
};
const ctx = (text: string) => ({ text, message: "aged roofs within 5 miles, 20 years" });

test("citations are the records the answer names, matched by folio or address", () => {
  const s = summarizeRuns([run], ctx("The oldest is 800 SE 4 Ave."));
  expect(s.citations).toEqual([{ propertyId: "504207080920", sourceUrl: "https://a/2" }]);
  expect(s.assumptions.join(" ")).not.toMatch(/names no individual record/);
});

test("an answer naming no record cites the first returned rows and says so", () => {
  const s = summarizeRuns([run], ctx("There are 2 aged roofs in the area."));
  expect(s.citations).toHaveLength(2);
  expect(s.assumptions).toContain(
    "The answer names no individual record, so the citations are the first records the tools returned.",
  );
});

test("malformed tool output is ignored, not trusted", () => {
  const bad: ToolRun = {
    tool: "find_aged_roofs",
    args: {},
    output: { structuredContent: { rows: [null, 3, "x"] } },
  };
  const s = summarizeRuns([bad], ctx("Nothing found."));
  expect(s.citations).toEqual([]);
  expect(s.results).toEqual([]);
});
