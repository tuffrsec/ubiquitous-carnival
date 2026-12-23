# Roblox Update Tracker

A Discord bot that monitors Roblox client versions and sends notifications when new updates are detected.
The bot monitors Roblox client version channels, detects future releases through ZBeta.

## Add to your server

If you do not want to host your own instance of the bot, you can use the one hosted and managed by me! The bot should have 100% uptime so don't worry.

-> [Authorization Link](https://discord.com/oauth2/authorize?client_id=1526290601476231218)

## Features

- Monitors Roblox client version channels
- Detects upcoming updates through ZBeta
- Sends Discord embeds for new releases
- Detects version reverts
- Supports multiple Discord servers and alert channels
- Custom notification messages per alert channel
- Uses Discord slash commands for configuration

## Requirements

- Node.js 20+
- A Discord bot application

## Installation

Clone the repository:

```bash
git clone https://git.imtheo.lol/theo/RobloxUpdateTracker.git
cd RobloxUpdateTracker
```

1. Install dependencies:

```bash
npm install
```

2. Create your .env:

```bash
cp .env.example .env
```

3. Edit `.env`

4. Register slash commands:

```bash
npm run register-commands
```

5. Start the bot:

```bash
npm run build && npm run start
```

## Commands

### `/alert add`

Adds update alerts to the current channel.

Options:

- `channel`
  - The Roblox channel to monitor

- `message`
  - Optional custom message sent with the alert

Example:

```
/alert add channel:LIVE message:@everyone
```

### `/alert remove`

Removes alerts from the current channel.

Example:

```
/alert remove channel:LIVE
```

### `/alert list`

Lists configured alerts.

## Development

Run in development mode:

```bash
npm run dev
```

### Note

Pull requests and issues should be created on git.imtheo.lol, not GitHub.

## Deployment (e.g. ACLClouds)

The app entry point is `index.js` at the repository root: it installs missing
dependencies, builds `dist/` from `src/`, then starts the bot.

Recommended platform settings:

- Source / working directory: the repository root (the folder containing `package.json` — not a bare `/app/` folder unless your files are extracted directly there)
- Install command: `npm install`
- Build command: `npm run build`
- Start command: `node index.js`
- Environment: copy `.env.example` to `.env` and fill in a real Discord bot token and client ID

### "Cannot find module '/app/index.js'"

This error means the platform is looking for the app in `/app/` but the repository files were never placed there. Common causes and fixes:

1. **Wrong source directory** — point your platform at the repository root where `package.json` and `index.js` live, then set the install/build/start commands above.
2. **Zipped folder instead of contents** — if you upload an archive, zip the **contents** of the project folder, not the folder itself. Otherwise the files land in a subdirectory and `index.js`/`package.json` are not found at the expected path.
3. **Code not pushed** — `index.js` is not gitignored; make sure it is committed and pushed to the repository ACLClouds deploys from.

The platform must run its commands where `package.json` lives; the `index.js` bootstrapper itself resolves all paths relative to its own location, so it works from any working directory once started correctly.

## License

This project is licensed under the [MIT License](LICENSE).
