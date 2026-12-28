// Les textes du code du site : chaque chaîne, et si elle passe par la traduction.
import { readdirSync, readFileSync } from "node:fs";

const ROOT = new URL("../../site/js/", import.meta.url);
export const files = ["", "pages/"].flatMap((folder) => readdirSync(new URL(folder || ".", ROOT)).filter((name) => name.endsWith(".js")).map((name) => folder + name));

// Un lecteur de JavaScript réduit à ce qu'emploie le site : commentaires,
// expressions régulières, chaînes et gabarits imbriqués.
export function texts(source) {
  const found = [];
  const scan = (from, nested) => {
    let at = from;
    let last = "";
    while (at < source.length) {
      const letter = source[at];
      if (nested && letter === "}") return at;
      if (letter === "{") { at = scan(at + 1, true) + 1; last = "}"; continue; }
      if (source.startsWith("//", at)) { at = source.indexOf("\n", at); if (at < 0) return source.length; continue; }
      if (source.startsWith("/*", at)) { at = source.indexOf("*/", at) + 2; continue; }
      if (letter === "/" && ("(,=:[!&|?{};>".includes(last) || /return\s*$/.test(source.slice(at - 9, at)))) {
        for (let inside = false, open = true; open;) {
          at += source[at] === "\\" ? 2 : 1;
          if (source[at] === "[") inside = true;
          if (source[at] === "]") inside = false;
          open = source[at] !== "/" || inside;
        }
        at += 1; last = "/"; continue;
      }
      if (letter === '"' || letter === "'" || letter === "`") {
        const start = at;
        let key = "";
        let values = 0;
        for (at += 1; source[at] !== letter;) {
          if (source[at] === "\\") { key += source.slice(at, at + 2); at += 2; } else if (letter === "`" && source.startsWith("${", at)) { at = scan(at + 2, true) + 1; key += `{${values}}`; values += 1; } else { key += source[at]; at += 1; }
        }
        at += 1;
        const before = source.slice(Math.max(0, start - 200), start);
        found.push({ key, spoken: /\bt\(?$/.test(before) || /\b(count|fact)\([^;]*$/.test(before) });
        last = letter;
        continue;
      }
      if (/\S/.test(letter)) last = letter;
      at += 1;
    }
    return at;
  };
  scan(0, false);
  return found;
}
export const read = (name) => texts(readFileSync(new URL(name, ROOT), "utf8"));
