import type { AgentAnswer, AgentContext } from "./schema.ts";

export type ToolRun = { tool: string; args: Record<string, unknown>; output: unknown; error?: string };

/** A JSON object from a tool result; fields are read through the typed accessors below. */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const numOf = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

const RADIUS_TOOLS = new Set([
  "find_aged_roofs",
  "find_open_roof_permits",
  "find_long_held_properties",
  "find_out_of_area_owners",
  "find_by_occupancy",
  "search_records",
]);

/** An MCP tool result's payload: structuredContent, else the JSON text content. */
export function payloadOf(output: unknown): unknown {
  if (!isObj(output)) return output;
  if (isObj(output.structuredContent)) return output.structuredContent;
  const text = str(objs(output.content).find((c) => c.type === "text")?.text);
  if (typeof text === "string") {
    try {
      return JSON.parse(text);
    } catch {
      return output.isError ? { error: text } : { text };
    }
  }
  return output;
}

function rowsOf(o: unknown): Obj[] {
  if (!isObj(o)) return [];
  if (Array.isArray(o.rows)) return objs(o.rows);
  if (Array.isArray(o.hits)) return objs(o.hits);
  if (isObj(o.property) && !o.permit) return [o.property, ...objs(o.permits)];
  if (isObj(o.permit)) {
    const p = isObj(o.property) ? o.property : undefined;
    return [
      {
        ...o.permit,
        ...(p ? { lat: p.lat, lon: p.lon, address: p.address, parcel_identifier: p.parcel_identifier } : {}),
      },
    ];
  }
  if (o.contractor && Array.isArray(o.permits)) return objs(o.permits);
  return [];
}

const label = (r: Obj) =>
  String(
    r.address ?? r.contractor_name ?? r.name ?? r.permit_key ?? r.parcel_identifier ?? r.text ?? "",
  ).slice(0, 120);

const near = (a?: { lat: number; lon: number }, b?: { lat: number; lon: number }) =>
  !!a && !!b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;
const fmt = (c: { lat: number; lon: number }) => `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`;

/**
 * The structured parts of an answer, all from what the tools returned: retrieval steps, map
 * results, citations (only records a tool returned), assumptions and the area for follow-ups.
 */
export function summarizeRuns(
  runs: ToolRun[],
  ctx: {
    text: string;
    message: string;
    previous?: AgentContext;
    mapContext?: { center: { lat: number; lon: number }; radiusMiles: number };
  },
): Omit<AgentAnswer, "text" | "model" | "usage"> {
  const { text, message, previous, mapContext } = ctx;
  const upperText = text.toUpperCase();
  const payloads = runs.map((r) => {
    const out = payloadOf(r.output);
    return {
      ...r,
      out: isObj(out) ? out : ({} as Obj),
      isError: isObj(r.output) && r.output.isError === true,
    };
  });
  const steps = payloads.map((r) => {
    const rows = rowsOf(r.out);
    const err = r.error ?? (r.isError ? String(r.out.error ?? r.out.text ?? "tool failed") : undefined);
    return {
      tool: r.tool,
      args: r.args,
      rowCount: rows.length || (r.out.found === true ? 1 : 0),
      sample: rows
        .slice(0, 3)
        .map((x) => String(x.permit_key ?? x.parcel_identifier ?? label(x)))
        .filter(Boolean),
      ...(err ? { error: err.slice(0, 300) } : {}),
    };
  });

  const results = new Map<string, AgentAnswer["results"][number]>();
  const all = new Map<string, AgentAnswer["citations"][number]>();
  const mentioned = new Map<string, AgentAnswer["citations"][number]>();
  for (const r of payloads) {
    for (const row of rowsOf(r.out)) {
      const pid = typeof row.parcel_identifier === "string" ? row.parcel_identifier : undefined;
      if (
        pid &&
        typeof row.lat === "number" &&
        typeof row.lon === "number" &&
        !results.has(pid) &&
        results.size < 200
      )
        results.set(pid, { propertyId: pid, lat: row.lat, lon: row.lon, label: label(row) });
      const url = str(row.source_url) ?? str(objs(row.provenance)[0]?.source_url);
      if (!url) continue;
      const permitKey = str(row.permit_key);
      const key = permitKey ?? pid ?? url;
      const c = {
        ...(pid ? { propertyId: pid } : {}),
        ...(permitKey ? { permitId: permitKey } : {}),
        sourceUrl: url,
      };
      if (!all.has(key)) all.set(key, c);
      const permitNumber = str(row.permit_number);
      const address = str(row.address);
      if (
        (pid && text.includes(pid)) ||
        (permitNumber && text.includes(permitNumber)) ||
        (permitKey && text.includes(permitKey)) ||
        (address && address.length >= 8 && upperText.includes(address.toUpperCase()))
      )
        mentioned.set(key, c);
    }
  }
  // Citations are the records the answer names (folio, permit number or key, or address). When it
  // names none (a count or a summary), the first records the tools returned are cited, and the
  // answer says so in its assumptions.
  const citations = (mentioned.size ? [...mentioned.values()] : [...all.values()].slice(0, 10)).slice(0, 25);

  const assumptions: string[] = [];
  if (!mentioned.size && citations.length)
    assumptions.push(
      "The answer names no individual record, so the citations are the first records the tools returned.",
    );
  const missing = new Set<string>();
  let context: AgentContext = previous ?? {};
  let resolved: { name: string; lat: number; lon: number } | null = null;
  let unresolved: string | null = null;
  for (const r of payloads) {
    const o = r.out;
    if (r.tool === "resolve_place") {
      const place = isObj(o.place) ? o.place : undefined;
      const name = str(place?.name);
      const lat = numOf(place?.lat);
      const lon = numOf(place?.lon);
      if (o.found && name && lat !== undefined && lon !== undefined) {
        resolved = { name, lat, lon };
        assumptions.push(`"${r.args.name}" was resolved to ${name} (${fmt(resolved)}).`);
      } else {
        unresolved = String(r.args.name ?? "the place");
        assumptions.push(
          `"${unresolved}" is not a Broward County place; no coordinates were guessed for it.`,
        );
      }
    }
    for (const n of Array.isArray(o.notes) ? o.notes : []) if (typeof n === "string") missing.add(n);
    if (RADIUS_TOOLS.has(r.tool) && typeof r.args.lat === "number" && typeof r.args.lon === "number") {
      const center = { lat: r.args.lat as number, lon: r.args.lon as number };
      const radiusMiles = typeof r.args.radiusMiles === "number" ? (r.args.radiusMiles as number) : 5;
      let placeName: string | undefined;
      if (resolved && near(resolved, center)) placeName = resolved.name;
      else if (near(previous?.center, center)) {
        placeName = previous?.placeName;
        if (!resolved)
          assumptions.push(
            `Reused the previous search area: ${placeName ?? fmt(center)}, ${radiusMiles} miles.`,
          );
      } else if (mapContext && near(mapContext.center, center)) {
        placeName = "map center";
        assumptions.push(
          unresolved
            ? `Searched around the CRM map center (${fmt(center)}) instead of "${unresolved}".`
            : `Searched around the CRM map center (${fmt(center)}).`,
        );
      }
      context = { center, radiusMiles, ...(placeName ? { placeName } : {}) };
    }
  }
  const radiusTold = /\bmi(le)?s?\b|\bradius\b/i.test(message);
  const ageTold = /\d+\s*(\+\s*)?(years?|yrs?|y)\b/i.test(message);
  if (
    runs.some((r) => RADIUS_TOOLS.has(r.tool) && r.args.radiusMiles === 5) &&
    !radiusTold &&
    !assumptions.some((a) => a.startsWith("Reused"))
  )
    assumptions.push("Radius 5 miles (default; not stated in the question).");
  if (runs.some((r) => r.tool === "find_aged_roofs" && r.args.minRoofAgeYears === 15) && !ageTold)
    assumptions.push("Roof age threshold 15 years (default; not stated in the question).");
  if (!runs.length) missing.add("No tool was called, so this answer contains no property data.");

  return {
    steps,
    results: [...results.values()],
    citations,
    assumptions: [...new Set(assumptions)],
    missingData: [...missing],
    context,
  };
}
