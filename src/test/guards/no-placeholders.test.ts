// A page a person can open must not show a fill-in-the-blank. The California privacy page published
// "Privacy Request, [Address]" until 24 Dec 2026. Only the words a page renders are read (markup text
// and strings), so code such as a `[date]` dependency list is not mistaken for one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const PLACEHOLDER = /\[\s*(address|company|insert|date|tbd)\b[^\]]*\]/i;

const pages = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'admin' ? [] : pages(path);
  return path.endsWith('.tsx') ? [path] : [];
});

const blanks = (path: string): string[] => {
  const found: string[] = [];
  const read = (node: ts.Node) => {
    if ((ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node)
      || ts.isTemplateMiddleOrTemplateTail(node)) && PLACEHOLDER.test(node.text)) {
      found.push(`${path}: ${node.text.trim().slice(0, 80)}`);
    }
    ts.forEachChild(node, read);
  };
  read(ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
};

describe('public pages', () => {
  it('render no bracketed placeholder', () => {
    const files = pages('src/pages');
    expect(files.length).toBeGreaterThan(20);
    expect(files.flatMap(blanks)).toEqual([]);
  });
});
