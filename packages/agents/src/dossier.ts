import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";

export interface AgentDossier {
  callsign: string;
  role: string;
  team: string;
  missionAuthority: string;
  personalityTraits: string[];
  allowedTools: string[];
  allowedSkills: string[];
  domainExpertise: string[];
  memorySnapshotReferences: string[];
  currentDirectives: string[];
  body: string;
}

export interface MemoryState {
  shortTerm: string[];
  mediumTerm: string[];
  longTerm: string[];
}

export async function loadDossier(path: string): Promise<AgentDossier> {
  const content = await readFile(path, "utf8");
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    throw new Error(`Invalid dossier format: ${path}`);
  }

  const frontMatter = parseYaml(match[1]) as Record<string, unknown>;
  return {
    callsign: stringField(frontMatter, ["callsign"]),
    role: stringField(frontMatter, ["role"]),
    team: stringField(frontMatter, ["team"]),
    missionAuthority: stringField(frontMatter, ["missionAuthority", "mission_authority"]),
    personalityTraits: stringArrayField(frontMatter, ["personalityTraits", "personality_traits"]),
    allowedTools: stringArrayField(frontMatter, ["allowedTools", "allowed_tools"]),
    allowedSkills: stringArrayField(frontMatter, ["allowedSkills", "allowed_skills"]),
    domainExpertise: stringArrayField(frontMatter, ["domainExpertise", "domain_expertise"]),
    memorySnapshotReferences: stringArrayField(frontMatter, [
      "memorySnapshotReferences",
      "memory_snapshot_references"
    ]),
    currentDirectives: stringArrayField(frontMatter, ["currentDirectives", "current_directives"]),
    body: match[2].trim()
  };
}

export function compactMemory(state: MemoryState): MemoryState {
  const shortTerm = [...state.shortTerm];
  const mediumTerm = [...state.mediumTerm];
  const longTerm = [...state.longTerm];

  if (shortTerm.length > 8) {
    const rolledUp = shortTerm.splice(0, 5);
    mediumTerm.push(summarize("short", rolledUp));
  }

  if (mediumTerm.length > 5) {
    const rolledUp = mediumTerm.splice(0, 5);
    longTerm.push(summarize("medium", rolledUp));
  }

  return {
    shortTerm,
    mediumTerm,
    longTerm
  };
}

function stringField(record: Record<string, unknown>, keys: string[]): string {
  const value = firstDefined(record, keys);
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Expected one of ${keys.join(", ")} to be a non-empty string`);
  }

  return value;
}

function stringArrayField(record: Record<string, unknown>, keys: string[]): string[] {
  const value = firstDefined(record, keys);
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is string => typeof entry === "string");
}

function firstDefined(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (key in record) {
      return record[key];
    }
  }

  return undefined;
}

function summarize(tier: "short" | "medium", values: string[]): string {
  return `${tier}-term summary: ${values.join(" | ")}`;
}
