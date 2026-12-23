import { Events } from "discord.js";
import { startMonitoring } from "../monitoring";
import { registerCommands } from "../lib/registerCommands";

export const name = Events.ClientReady;
export const once = true;

export async function execute(...args: any[]) {
  console.log("Logged into Discord bot!");
  startMonitoring();
  await registerCommands();
}
