const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const htmlPath = path.join(__dirname, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1].trim())
  .filter(Boolean);

if (inlineScripts.length === 0) {
  throw new Error("No inline application script found in web/index.html");
}

for (let index = 0; index < inlineScripts.length; index += 1) {
  new vm.Script(inlineScripts[index], { filename: "web/index.html:inline-script-" + (index + 1) });
}

console.log("Validated " + inlineScripts.length + " inline script(s) in web/index.html");
