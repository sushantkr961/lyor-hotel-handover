/**
 * Who is allowed to do what, taken from the client email:
 *  - "Dev, our QA lead, can release a blocking defect."
 *  - "Meera in site stores has confirmed receipt of the full kit"
 *  - QA inspections are QA's record, so only Dev can record one in chat.
 *
 * Authority is checked here, in code, never by the AI. The AI only records who said what.
 */

export interface Person {
  name: string;
  role: string;
  title: string;
}

export const QA_LEAD: Person = { name: "Dev", role: "QA", title: "Dev (QA lead)" };
export const SITE_STORES: Person = { name: "Meera", role: "Site stores", title: "Meera (site stores)" };
export const HOTEL_OPENING_TEAM: Person = { name: "Anika", role: "Hotel opening team", title: "Anika (hotel opening team)" };

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function isQaLead(name: string | null | undefined): boolean {
  return norm(name) === norm(QA_LEAD.name);
}

export function isSiteStores(name: string | null | undefined): boolean {
  return norm(name) === norm(SITE_STORES.name);
}

export const canReleaseDefect = isQaLead;
export const canIdentifyDefectRoom = isQaLead;
export const canDowngradeDefect = isQaLead;
export const canRecordInspection = isQaLead;
export const canConfirmKit = isSiteStores;
