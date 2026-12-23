import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ContainerBuilder,
  FileBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SlashCommandBuilder,
  TextDisplayBuilder,
} from "discord.js";
import { ROBLOX_CHANNELS, RDD_BASE } from "../lib/constants";
import config from "../lib/config";
import {
  fetchExternalDump,
  dumpToFiles,
  formatDumpSummary,
  type DumpSource,
} from "../lib/externalData";

const DUMP_BASE = "https://offsets.ntgetwritewatch.workers.dev";

export const data = new SlashCommandBuilder()
  .setName("dump")
  .setDescription("Fetch offsets/fflags/structs/encryptions for a Roblox version")
  .addStringOption((option) =>
    option
      .setName("channel")
      .setDescription("Roblox channel to pull the current version from (Default: LIVE)")
      .setRequired(false)
      .addChoices(
        ...ROBLOX_CHANNELS.map((channel) => ({
          name: channel,
          value: channel,
        })),
      ),
  )
  .addStringOption((option) =>
    option
      .setName("version")
      .setDescription("Specific version hash (overrides channel lookup)")
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("source")
      .setDescription("Dump source to fetch from (Default: external)")
      .setRequired(false)
      .addChoices(
        { name: "External (ntgetwritewatch)", value: "external" },
        { name: "Internal (Roblox client settings)", value: "internal" },
      ),
  );

async function getVersion(channel: string): Promise<string | null> {
  const response = await fetch(
    `${config.CLIENTSETTINGS_BASE}/v2/client-version/WindowsPlayer/channel/${channel}`,
  );
  if (!response.ok) return null;
  const json = (await response.json()) as { clientVersionUpload?: string };
  return json?.clientVersionUpload ?? null;
}

function link(label: string, url: string) {
  return `[${label}](${url})`;
}

export async function execute(interaction: ChatInputCommandInteraction) {
  const channel = interaction.options.getString("channel") || "LIVE";
  const versionOverride = interaction.options.getString("version");
  const source = (interaction.options.getString("source") ?? "external") as DumpSource;

  await interaction.deferReply();

  const version = versionOverride || (await getVersion(channel));
  if (!version) {
    await interaction.editReply({
      content: `Could not resolve a version for channel \`${channel}\`.`,
    });
    return;
  }

  const dump = await fetchExternalDump(source, version);
  const files = dumpToFiles(dump, version).map(
    (f) => new AttachmentBuilder(Buffer.from(f.data, "utf8"), { name: f.name }),
  );

  const sourceLines: string[] = [];
  if (dump.sources.offsets) sourceLines.push(`Offsets: \`${dump.sources.offsets}\``);
  if (dump.sources.shuffles) sourceLines.push(`Shuffles/Encryptions: \`${dump.sources.shuffles}\``);
  if (dump.sources.structs) sourceLines.push(`Structs: \`${dump.sources.structs}\``);
  if (dump.sources.fflags) sourceLines.push(`FFlags: \`${dump.sources.fflags}\``);

  const statusLines = ["## Dump Status", formatDumpSummary(dump)];
  if (sourceLines.length > 0) {
    statusLines.push("", "**Sources pulled**", ...sourceLines.map((l) => `- ${l}`));
  }
  if (dump.errors.length > 0) {
    statusLines.push("", `⚠️ ${dump.errors.length} source(s) unavailable: ${dump.errors.join("; ")}`);
  }
  statusLines.push("", "_Full JSON dumps attached (offsets, shuffles/encryptions, structs, fflags, manifest)._");

  const offsetsLinks = [
    link("C++", `${DUMP_BASE}/offsets.hpp`),
    link("C#", `${DUMP_BASE}/offsets.cs`),
    link("json", `${DUMP_BASE}/offsets.json`),
    link("json (hex)", `${DUMP_BASE}/offsets.json?format=hex`),
    link("txt", `${DUMP_BASE}/offsets.txt`),
  ].join(" • ");

  const fflagsLinks = [
    link("C++", `${DUMP_BASE}/fflags.hpp`),
    link("C#", `${DUMP_BASE}/fflags.cs`),
    link("json", `${DUMP_BASE}/fflags.json`),
    link("json (hex)", `${DUMP_BASE}/fflags.json?format=hex`),
    link("txt", `${DUMP_BASE}/fflags.txt`),
  ].join(" • ");

  const container = new ContainerBuilder()
    .setAccentColor([88, 226, 166])
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent("### ☁️⬆️ New Offset Dump"),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          "An offset dump has been uploaded",
          `Channel: \`${channel}\``,
        ].join("\n"),
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(["## Version", `\`${version}\``].join("\n")),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(statusLines.join("\n")),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          "## Links",
          `**Offsets:** ${offsetsLinks}`,
          `**FFlags:** ${fflagsLinks}`,
        ].join("\n"),
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent("-# Roblox Update Tracker • external dump"),
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Download Client")
      .setStyle(ButtonStyle.Link)
      .setURL(`${RDD_BASE}/?channel=${channel}&binaryType=WindowsPlayer&version=${version}`),
    new ButtonBuilder()
      .setLabel("Offsets (json)")
      .setStyle(ButtonStyle.Link)
      .setURL(`${DUMP_BASE}/offsets.json`),
    new ButtonBuilder()
      .setLabel("FFlags (json)")
      .setStyle(ButtonStyle.Link)
      .setURL(`${DUMP_BASE}/fflags.json`),
  );

  await interaction.editReply({
    // Components V2 only shows attachments that a component points to.
    components: [
      container,
      ...files.map((f) => new FileBuilder().setURL(`attachment://${f.name}`)),
      row,
    ],
    files: files.length > 0 ? files : undefined,
    flags: MessageFlags.IsComponentsV2,
  });
}
