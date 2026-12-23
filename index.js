const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function run(cmd, args) {
  const r = spawnSync(cmd, args, {
    stdio: "inherit",
    cwd: __dirname,
    shell: process.platform === "win32",
  });
  if (r.status !== 0) {
    console.error(`Command failed: ${cmd} ${args.join(" ")}`);
    process.exit(r.status ?? 1);
  }
}

const root = __dirname;

if (!fs.existsSync(path.join(root, "node_modules"))) {
  console.log("node_modules missing — installing dependencies...");
  run("npm", ["install", "--omit=dev"]);
}

const dist = path.join(root, "dist", "index.js");
if (!fs.existsSync(dist)) {
  console.log("dist missing — building...");
  if (!fs.existsSync(path.join(root, "node_modules", "typescript"))) {
    run("npm", ["install"]);
  }
  run("npm", ["run", "build"]);
}

require(dist);
