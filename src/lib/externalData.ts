import fetch from "node-fetch";

export type DumpSource = "external" | "internal";

export type ExternalDump = {
  offsets: unknown | null;
  shuffles: unknown | null;
  structs: unknown | null;
  fflags: Record<string, unknown> | null;
  fflagCount: number;
  offsetCount: number;
  shuffleCount: number;
  structCount: number;
  version: string | null;
  sources: {
    offsets?: string;
    shuffles?: string;
    structs?: string;
    fflags?: string;
  };
  errors: string[];
};

const TIMEOUT_MS = 6000;

async function fetchJson(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal as any,
      headers: { "user-agent": "RobloxUpdateTracker/1.0" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function countEntries(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  if (Array.isArray(value)) return value.length;
  return Object.keys(value as Record<string, unknown>).length;
}

function pickOffsetsRoot(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  // common shapes: { offsets: {...} } or flat map
  if (obj.offsets && typeof obj.offsets === "object") return obj.offsets;
  return obj;
}

function pickShufflesRoot(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  if (obj.shuffles && typeof obj.shuffles === "object") return obj.shuffles;
  if (obj.encryptions && typeof obj.encryptions === "object") return obj.encryptions;
  return obj;
}

function extractVersion(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const v = obj.version ?? obj.robloxVersion ?? obj.clientVersionUpload;
  return typeof v === "string" ? v : null;
}

export async function fetchExternalDump(source: DumpSource = "external", _version?: string): Promise<ExternalDump> {
  const errors: string[] = [];
  const sources: ExternalDump["sources"] = {};

  let offsets: unknown | null = null;
  let shuffles: unknown | null = null;
  let structs: unknown | null = null;
  let fflags: Record<string, unknown> | null = null;
  let version: string | null = null;

  if (source === "external") {
    // Offsets - ntgetwritewatch (Theo ecosystem). Prioritize "external" tab endpoints, then general.
    const offsetsCandidates = [
      "https://offsets.ntgetwritewatch.workers.dev/external/offsets.json",
      "https://offsets.ntgetwritewatch.workers.dev/offsets.json",
    ];

    for (const url of offsetsCandidates) {
      const data = await fetchJson(url);
      if (data) {
        version = extractVersion(data) ?? version;
        offsets = pickOffsetsRoot(data);
        sources.offsets = url;
        break;
      }
    }
    if (!offsets) errors.push("offsets: no source responded");

    // Shuffles / encryptions
    const shuffleCandidates = [
      "https://offsets.ntgetwritewatch.workers.dev/external/shuffles.json",
      "https://offsets.ntgetwritewatch.workers.dev/shuffles.json",
    ];
    for (const url of shuffleCandidates) {
      const data = await fetchJson(url);
      if (data) {
        version = extractVersion(data) ?? version;
        shuffles = pickShufflesRoot(data);
        sources.shuffles = url;
        break;
      }
    }
    if (!shuffles) {
      // Some APIs bundle shuffles inside offsets
      if (offsets && typeof offsets === "object") {
        const o = offsets as Record<string, unknown>;
        if (o.shuffles || o.encryptions) {
          shuffles = (o.shuffles ?? o.encryptions) as unknown;
          sources.shuffles = "embedded-in-offsets";
        }
      }
    }
    if (!shuffles) errors.push("shuffles/encryptions: no source responded");

    // Structs
    const structCandidates = [
      "https://offsets.ntgetwritewatch.workers.dev/external/structs.json",
      "https://offsets.ntgetwritewatch.workers.dev/structs.json",
    ];
    for (const url of structCandidates) {
      const data = await fetchJson(url);
      if (data) {
        version = extractVersion(data) ?? version;
        structs = data;
        sources.structs = url;
        break;
      }
    }
    if (!structs) {
      if (offsets && typeof offsets === "object") {
        const o = offsets as Record<string, unknown>;
        if (o.structs || o.classes) {
          structs = (o.structs ?? o.classes) as unknown;
          sources.structs = "embedded-in-offsets";
        }
      }
    }
    if (!structs) errors.push("structs: no source responded");
  }

  // FFlags - live client settings (Roblox internal CDN, used for both sources)
  const fflagCandidates = [
    "https://clientsettingscdn.roblox.com/v2/settings/application/PCDesktopClient",
  ];
  for (const url of fflagCandidates) {
    const data = await fetchJson(url);
    if (data && typeof data === "object") {
      const obj = data as Record<string, unknown>;
      const app = (obj.applicationSettings ?? obj) as Record<string, unknown>;
      if (app && typeof app === "object" && Object.keys(app).length > 0) {
        fflags = app;
        sources.fflags = url;
        break;
      }
    }
  }
  if (!fflags) errors.push("fflags: no source responded");

  return {
    offsets,
    shuffles,
    structs,
    fflags,
    fflagCount: countEntries(fflags),
    offsetCount: countEntries(offsets),
    shuffleCount: countEntries(shuffles),
    structCount: countEntries(structs),
    version,
    sources,
    errors,
  };
}

export function dumpToFiles(dump: ExternalDump, version: string): { name: string; data: string }[] {
  const files: { name: string; data: string }[] = [];
  const stamp = version.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "version";

  const push = (label: string, value: unknown | null) => {
    if (value == null) return;
    const json = JSON.stringify(value, null, 2);
    // Discord file limit is 25MB per file on most setups; keep it sane.
    if (Buffer.byteLength(json, "utf8") > 8 * 1024 * 1024) {
      // Trim to top-level summary to avoid blowing the message
      const summary = {
        truncated: true,
        reason: "payload exceeded 8MB attachment cap",
        topLevelKeys: typeof value === "object" && value
          ? Object.keys(value as Record<string, unknown>).slice(0, 200)
          : [],
      };
      files.push({ name: `${label}-${stamp}.summary.json`, data: JSON.stringify(summary, null, 2) });
      return;
    }
    files.push({ name: `${label}-${stamp}.json`, data: json });
  };

  push("offsets", dump.offsets);
  push("shuffles-encryptions", dump.shuffles);
  push("structs", dump.structs);
  push("fflags", dump.fflags);

  // A combined manifest for convenience
  const manifest = {
    version: version,
    sourceVersion: dump.version,
    fetchedAt: new Date().toISOString(),
    counts: {
      offsets: dump.offsetCount,
      shuffles: dump.shuffleCount,
      structs: dump.structCount,
      fflags: dump.fflagCount,
    },
    sources: dump.sources,
    errors: dump.errors,
  };
  files.push({ name: `manifest-${stamp}.json`, data: JSON.stringify(manifest, null, 2) });

  return files;
}

export function formatDumpSummary(dump: ExternalDump): string {
  const line = (label: string, count: number, ok: boolean) =>
    `${ok ? "🟢" : "🔴"} **${label}:** ${ok ? count.toLocaleString("en-US") : "unavailable"}`;

  const parts = [
    line("Offsets", dump.offsetCount, dump.offsets != null),
    line("Shuffles/Encryptions", dump.shuffleCount, dump.shuffles != null),
    line("Structs", dump.structCount, dump.structs != null),
    line("FFlags", dump.fflagCount, dump.fflags != null),
  ];

  if (dump.version) {
    parts.push(`🏷️ **Dump version:** \`${dump.version}\``);
  }

  return parts.join("\n");
}

