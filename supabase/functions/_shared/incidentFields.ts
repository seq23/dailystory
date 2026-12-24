// What a personal-information incident may record. The text a child typed is never sent,
// stored or logged: only the kind of information found and the form field it was in, each
// taken from these lists. Whatever else a caller sends is dropped, so an old cached page
// that still sends the text is safe too. Guard: src/test/edge/log-signin.test.ts.

export const INCIDENT_KINDS = [
  "address",
  "birth_date",
  "contact",
  "email",
  "full_name",
  "number_sequence",
  "personal_detail",
  "phone_number",
  "school",
  "personal_info", // found, kind not told
] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/** The story and profile form fields, by their names in the code. */
export const INCIDENT_FIELDS = [
  "specialRequest",
  "targetVocabulary",
  "composed",
  "name",
  "age",
  "grade",
  "gradeLevel",
  "readingGrade",
  "schoolGrade",
  "nativeLanguage",
  "learningGoal",
  "avatar",
  "favoriteColor",
  "favoriteAnimal",
  "favoriteFood",
  "hobbies",
  "interests",
  "difficultyLevel",
  "readingLevel",
  "storyLanguagePreference",
  "storyLanguagePreferences",
  "expertGradeLevel",
] as const;

const KINDS: readonly string[] = INCIDENT_KINDS;
const FIELDS: readonly string[] = INCIDENT_FIELDS;

/** "address, phone_number" -> the listed kinds in it. Nothing listed -> "personal_info". */
export function incidentKinds(value: unknown): IncidentKind[] {
  const asked = typeof value === "string" ? value.split(",").map((part) => part.trim()) : [];
  const kinds = [...new Set(asked.filter((part): part is IncidentKind => KINDS.includes(part)))];
  return kinds.length ? kinds : ["personal_info"];
}

export function incidentField(value: unknown): string {
  return typeof value === "string" && FIELDS.includes(value) ? value : "other";
}

/** personal_info_incidents.detected_content is NOT NULL: this stands where the text would. */
export function incidentPlaceholder(kinds: IncidentKind[]): string {
  return `[not stored] ${kinds.join(", ")}`;
}

/**
 * The details a browser may add to a security event. Every value is one of ours: a listed
 * word, a number or a time. Error messages, addresses of pages and free text are dropped.
 */
export function eventDetails(value: unknown): Record<string, string | number> {
  const sent = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const kept: Record<string, string | number> = {};
  if (sent.violationType !== undefined) kept.violationType = incidentKinds(sent.violationType).join(", ");
  if (sent.contextField !== undefined) kept.contextField = incidentField(sent.contextField);
  if (["low", "medium", "high", "critical"].includes(sent.riskLevel as string)) kept.riskLevel = sent.riskLevel as string;
  if (Number.isSafeInteger(sent.inputLength)) kept.inputLength = sent.inputLength as number;
  const at = typeof sent.client_timestamp === "string" ? Date.parse(sent.client_timestamp) : NaN;
  if (!Number.isNaN(at)) kept.client_timestamp = new Date(at).toISOString();
  return kept;
}
