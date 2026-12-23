import db from "../lib/db";
import { client } from "../lib/client";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import type { MessageCreateOptions, RGBTuple } from "discord.js";
import { RDD_BASE } from "../lib/constants";
import {
  fetchExternalDump,
  dumpToFiles,
  formatDumpSummary,
  type ExternalDump,
} from "../lib/externalData";

type Alert = {
  channelId: string | null;
  userId: string | null;
  customContent: string;
  type: "channel" | "dm";
};

const colors = {
  dump: [88, 226, 166] as RGBTuple, // mint green (matches reference card)
  preUpdate: [88, 226, 166] as RGBTuple,
  update: [88, 226, 166] as RGBTuple,
  revert: [229, 115, 22] as RGBTuple,
};

const DUMP_BASE = "https://offsets.ntgetwritewatch.workers.dev";

function getAlerts(channel: string) {
  return db
    .prepare(
      `
      SELECT channelId, customContent, NULL AS userId, 'channel' AS type
      FROM alerts
      WHERE robloxChannel = ?
      AND enabled = 1

      UNION ALL

      SELECT NULL AS channelId, customContent, userId, 'dm' AS type
      FROM dmAlerts
      WHERE robloxChannel = ?
      AND enabled = 1
      `,
    )
    .all(channel, channel) as Alert[];
}

async function sendAlert(alert: Alert, originalPayload: MessageCreateOptions) {
  if (!originalPayload?.components)
    throw new Error("Payload is missing components");

  const originalContainer = originalPayload.components[0] as ContainerBuilder;
  const container = new ContainerBuilder(originalContainer.toJSON());

  const payload: MessageCreateOptions = {
    ...originalPayload,
    components: originalPayload.components.map((component) =>
      component === originalContainer ? container : component,
    ),
  };

  // Custom content placeholder (kept for backward compat with saved messages)
  const index = container.components.findIndex(
    (component) =>
      component instanceof TextDisplayBuilder &&
      component.data.content === "[CUSTOM CONTENT PLACEHOLDER]",
  );

  if (index !== -1) {
    const textDisplay = container.components[index] as TextDisplayBuilder;

    if (!alert.customContent.trim()) {
      container.spliceComponents(index, 1);
    } else {
      textDisplay.setContent(alert.customContent.trim());
    }
  }

  if (alert.type === "dm") {
    const user = await client.users.fetch(alert.userId!);
    await user.send(payload);
    return;
  }

  const channel = await client.channels.fetch(alert.channelId!);
  if (!channel?.isTextBased() || !channel.isSendable()) {
    return;
  }

  await channel.send(payload);
}

function createText(content: string) {
  return new TextDisplayBuilder().setContent(content);
}

function createSeparator() {
  return new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(SeparatorSpacingSize.Small);
}

function createTimestamp() {
  return `<t:${Math.floor(Date.now() / 1000)}:R>`;
}

function link(label: string, url: string) {
  return `[${label}](${url})`;
}

function createLinksSection() {
  // Matches the reference layout: Links -> Offsets / FFlags with format links.
  // URLs target the ntgetwritewatch external dump endpoints (common public source).
  const offsets = [
    link("C++", `${DUMP_BASE}/offsets.hpp`),
    link("C#", `${DUMP_BASE}/offsets.cs`),
    link("json", `${DUMP_BASE}/offsets.json`),
    link("json (hex)", `${DUMP_BASE}/offsets.json?format=hex`),
    link("txt", `${DUMP_BASE}/offsets.txt`),
  ].join(" • ");

  const fflags = [
    link("C++", `${DUMP_BASE}/fflags.hpp`),
    link("C#", `${DUMP_BASE}/fflags.cs`),
    link("json", `${DUMP_BASE}/fflags.json`),
    link("json (hex)", `${DUMP_BASE}/fflags.json?format=hex`),
    link("txt", `${DUMP_BASE}/fflags.txt`),
  ].join(" • ");

  return createText(
    [
      "## Links",
      `**Offsets:** ${offsets}`,
      `**FFlags:** ${fflags}`,
    ].join("\n"),
  );
}

function createVersionSection(version: string) {
  return createText(["## Version", `\`${version}\``].join("\n"));
}

function createExternalDataSection(dump: ExternalDump) {
  const sourceLines: string[] = [];
  if (dump.sources.offsets) sourceLines.push(`Offsets: \`${dump.sources.offsets}\``);
  if (dump.sources.shuffles) sourceLines.push(`Shuffles/Encryptions: \`${dump.sources.shuffles}\``);
  if (dump.sources.structs) sourceLines.push(`Structs: \`${dump.sources.structs}\``);
  if (dump.sources.fflags) sourceLines.push(`FFlags: \`${dump.sources.fflags}\``);

  const body = ["## Dump Status", formatDumpSummary(dump)];
  if (sourceLines.length > 0) {
    body.push("", "**Sources pulled**", ...sourceLines.map((l) => `- ${l}`));
  }
  if (dump.errors.length > 0) {
    body.push("", `⚠️ ${dump.errors.length} source(s) unavailable: ${dump.errors.join("; ")}`);
  }
  body.push("", "_Full JSON dumps attached (offsets, shuffles/encryptions, structs, fflags, manifest)._");
  return createText(body.join("\n"));
}

function createDumpContainer(opts: {
  title: string;
  intro: string;
  version: string;
  dump: ExternalDump | null;
  accent: RGBTuple;
  footer?: string;
}) {
  const container = new ContainerBuilder()
    .setAccentColor(opts.accent)
    .addTextDisplayComponents(createText(`### ☁️⬆️ ${opts.title}`))
    .addTextDisplayComponents(createText("[CUSTOM CONTENT PLACEHOLDER]"))
    .addTextDisplayComponents(createText(opts.intro))
    .addSeparatorComponents(createSeparator())
    .addTextDisplayComponents(createVersionSection(opts.version));

  if (opts.dump) {
    container
      .addSeparatorComponents(createSeparator())
      .addTextDisplayComponents(createExternalDataSection(opts.dump));
  }

  container
    .addSeparatorComponents(createSeparator())
    .addTextDisplayComponents(createLinksSection())
    .addSeparatorComponents(createSeparator())
    .addTextDisplayComponents(
      createText(
        [
          `🕒 **Detected:** ${createTimestamp()}`,
          opts.footer ?? "-# Roblox Update Tracker",
        ].join("\n"),
      ),
    );

  return container;
}

function createDownloadRow(channel: string, hash: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Download Client")
      .setStyle(ButtonStyle.Link)
      .setURL(`${RDD_BASE}/?channel=${channel}&binaryType=WindowsPlayer&version=${hash}`),
    new ButtonBuilder()
      .setLabel("Offsets (json)")
      .setStyle(ButtonStyle.Link)
      .setURL(`${DUMP_BASE}/offsets.json`),
    new ButtonBuilder()
      .setLabel("FFlags (json)")
      .setStyle(ButtonStyle.Link)
      .setURL(`${DUMP_BASE}/fflags.json`),
  );
}

async function sendComponentAlert(
  channel: string,
  components: (ContainerBuilder | ActionRowBuilder<ButtonBuilder>)[],
  files: AttachmentBuilder[] = [],
) {
  for (const alert of getAlerts(channel)) {
    try {
      await sendAlert(alert, {
        flags: MessageFlags.IsComponentsV2,
        components,
        files: files.length > 0 ? files : undefined,
      });
    } catch (e) {
      console.log(`Failed to send alert to ${alert.channelId}, error: ${e}`);
    }
  }
}

async function buildDumpAttachments(version: string): Promise<{ dump: ExternalDump | null; files: AttachmentBuilder[] }> {
  try {
    const dump = await fetchExternalDump("external", version);
    const files = dumpToFiles(dump, version).map(
      (f) => new AttachmentBuilder(Buffer.from(f.data, "utf8"), { name: f.name }),
    );
    return { dump, files };
  } catch (e) {
    console.error("Failed to fetch external dump:", e);
    return { dump: null, files: [] };
  }
}

export async function sendPreUpdate(hash: string, channel: string) {
  const { dump, files } = await buildDumpAttachments(hash);

  await sendComponentAlert(
    channel,
    [
      createDumpContainer({
        title: "New Offset Dump",
        intro: [
          "An offset dump has been uploaded",
          "This Roblox version is **NOT** published yet",
          "",
          `Channel: \`${channel}\` • Update will likely ship to \`LIVE\` within ~24 hours.`,
        ].join("\n"),
        version: hash,
        dump,
        accent: colors.preUpdate,
        footer: "-# Roblox Update Tracker • external dump attached",
      }),
      createDownloadRow(channel, hash),
    ],
    files,
  );
}

export async function sendUpdate(hash: string, channel: string) {
  const { dump, files } = await buildDumpAttachments(hash);

  const publishedLine =
    channel === "LIVE"
      ? "This Roblox version is **LIVE** (rolling out to most users)."
      : `This Roblox version is published on \`${channel}\` (not most users).`;

  await sendComponentAlert(
    channel,
    [
      createDumpContainer({
        title: "New Offset Dump",
        intro: [
          "An offset dump has been uploaded",
          publishedLine,
          "",
          `Channel: \`${channel}\``,
        ].join("\n"),
        version: hash,
        dump,
        accent: colors.update,
        footer: "-# Roblox Update Tracker • external dump attached",
      }),
      createDownloadRow(channel, hash),
    ],
    files,
  );
}

export async function sendRevert(
  hash: string,
  previousVersion: string,
  channel: string,
) {
  const container = new ContainerBuilder()
    .setAccentColor(colors.revert)
    .addTextDisplayComponents(createText("### ↩️ Version Reverted"))
    .addTextDisplayComponents(createText("[CUSTOM CONTENT PLACEHOLDER]"))
    .addTextDisplayComponents(
      createText(`The \`${channel}\` channel has reverted back to a previous version.`),
    )
    .addSeparatorComponents(createSeparator())
    .addTextDisplayComponents(
      createText(
        [
          "## Version",
          `\`${hash}\``,
          "",
          "**Previous Version**",
          `\`${previousVersion}\``,
        ].join("\n"),
      ),
    )
    .addSeparatorComponents(createSeparator())
    .addTextDisplayComponents(
      createText(`🕒 **Detected:** ${createTimestamp()}\n-# Roblox Update Tracker`),
    );

  await sendComponentAlert(channel, [container], []);
}
