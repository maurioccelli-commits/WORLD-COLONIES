const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const htmlPath = path.join(__dirname, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const scriptSources = [...html.matchAll(/<script\s+src=["']([^"']+)["']/gi)]
  .map(match => match[1]);
const localScripts = scriptSources
  .filter(source => source.startsWith("./"))
  .map(source => path.resolve(__dirname, source));

if (localScripts.length === 0) {
  throw new Error("No local application scripts found in web/index.html");
}

for (const scriptPath of localScripts) {
  if (!fs.existsSync(scriptPath)) {
    throw new Error("Missing local application script: " + path.relative(__dirname, scriptPath));
  }
  const source = fs.readFileSync(scriptPath, "utf8");
  new vm.Script(source, { filename: path.relative(process.cwd(), scriptPath) });
}

require(path.join(__dirname, "modules", "refresh-coordinator.test.js"));
console.log("Validated " + localScripts.length + " local application scripts loaded by web/index.html.");
