/** Reads an app's stylesheet the way the bundler does: local imports inlined, in order. */
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export interface Stylesheet {
  css: string;
  /** Where a 1-based line of `css` came from, as `file.css:line`. */
  locate: (line: number) => string;
}

export function readStylesheet(path: string): Stylesheet {
  const lines: string[] = [];
  const origins: string[] = [];
  const add = (file: string): void => {
    for (const [i, text] of readFileSync(file, "utf8").split("\n").entries()) {
      const local = /^@import "(\.[^"]+)";$/.exec(text)?.[1];
      if (local) {
        add(join(dirname(file), local));
        continue;
      }
      lines.push(text);
      origins.push(`${basename(file)}:${i + 1}`);
    }
  };
  add(path);
  return { css: lines.join("\n"), locate: (line) => origins[line - 1] ?? `line ${line}` };
}
