import type { LeadInput } from "@crm/leads-db";
import type { OracleData } from "@crm/oracle-data";
import { leadInputFor } from "./snapshot.ts";

/**
 * Demo leads every new workspace starts with: real single-family homes of the pinned run (run 3)
 * with an issued re-roof permit open 5+ years, a DBPR-licensed contractor and a roof of 30+ years
 * (18241 NW 19 ST and 1520 SW 85 AVE, Pembroke Pines; 6601 SW 5 ST, Pembroke Pines).
 */
export const SEED_PROPERTY_IDS = ["514007080720", "514121170160", "514114104820"];

export async function seedLeads(oracle: OracleData, ids: string[] = SEED_PROPERTY_IDS): Promise<LeadInput[]> {
  const out: LeadInput[] = [];
  for (const id of ids) {
    // A property the pinned run lacks is skipped, not invented.
    const input = await leadInputFor(oracle, id).catch(() => null);
    if (input) out.push(input);
  }
  return out;
}
