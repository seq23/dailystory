/**
 * Reads every source file reachable from src/App.tsx and lists the English a
 * screen would draw without going through the phrase catalog. It parses the
 * code (TypeScript AST); src/test/guards/screen-phrases.test.ts decides what
 * fails.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, relative } from 'node:path';

const ts = createRequire(import.meta.url)('typescript');

const ATTRS = /^(placeholder|title|aria-label|alt|label|aria-description|aria-valuetext|description|heading|subtitle|tooltip|helperText|emptyText|ctaLabel|message|content)$/;
const PROPS = /^(title|description|label|message|subtitle|heading|hint|helpText|emptyText|cta|ctaText|tooltip|question|body|detail|buttonText|text)$/;
const SINKS = /^(toast(\.\w+)?|sonnerToast(\.\w+)?|alert|confirm|window\.(alert|confirm)|set\w*(Error|Message|Status|Notice|Feedback)\w*)$/;
// HTML entities and email addresses are spelled the same in every language.
const words = (s) => /\p{Script=Latin}{2,}/u.test(s.replace(/&[a-z]+;|[\w.+-]+@[\w-]+(\.[\w-]+)+/g, ''));
const prose = (s) => words(s) && (/\p{L}\s+\p{L}/u.test(s) || /^[A-Z]\p{Ll}+[.!?…]*$/u.test(s.trim()));
const textOf = (n) => (ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((s, i) => `{{v${i}}}` + s.literal.text).join('') : n.text);
const isStr = (n) => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n));

/** The literal values an expression can evaluate to. */
const leaves = (n, out = []) => {
  if (!n) return out;
  if (isStr(n)) out.push(n);
  else if (ts.isConditionalExpression(n)) { leaves(n.whenTrue, out); leaves(n.whenFalse, out); }
  else if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) leaves(n.expression, out);
  else if (ts.isBinaryExpression(n)) {
    const k = n.operatorToken.kind;
    if (k === ts.SyntaxKind.AmpersandAmpersandToken) leaves(n.right, out);
    else if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.PlusToken) { leaves(n.left, out); leaves(n.right, out); }
  }
  return out;
};

const parse = (f) => ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/**
 * @param {string} root repo root
 * @param {(rel: string) => boolean} skip files that are neither read nor followed
 * @returns {{ files: string[], hits: { file: string, line: number, kind: string, text: string }[] }}
 */
export function scanScreenPhrases(root, skip = () => false) {
  const resolveImport = (from, spec) => {
    let base;
    if (spec.startsWith('@/')) base = join(root, 'src', spec.slice(2));
    else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else return null;
    return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((c) => /\.tsx?$/.test(c) && existsSync(c)) ?? null;
  };
  const graph = new Set();
  const visitFile = (file) => {
    if (graph.has(file) || skip(relative(root, file))) return;
    graph.add(file);
    const walk = (n) => {
      if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && !n.importClause?.isTypeOnly) {
        const d = resolveImport(file, n.moduleSpecifier.text);
        if (d) visitFile(d);
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(n.arguments[0])) {
        const d = resolveImport(file, n.arguments[0].text);
        if (d) visitFile(d);
      }
      ts.forEachChild(n, walk);
    };
    walk(parse(file));
  };
  visitFile(join(root, 'src/App.tsx'));

  const hits = [];
  const files = [...graph].map((f) => relative(root, f)).sort();
  for (const rel of files) {
    const src = parse(join(root, rel));
    const seen = new Set();
    const add = (node, kind, text, exact = false) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (seen.has(node) || !words(clean.replace(/\{\{v\d\}\}/g, ''))) return;
      seen.add(node);
      hits.push({ file: rel, line: src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1, kind, text: exact ? text : clean });
    };
    const walk = (node) => {
      if (ts.isJsxText(node)) add(node, 'jsx', node.text);
      else if (ts.isJsxAttribute(node) && ATTRS.test(node.name.getText(src)) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) add(node.initializer, 'attr', node.initializer.text);
        else if (ts.isJsxExpression(node.initializer)) for (const l of leaves(node.initializer.expression)) add(l, 'attr', textOf(l));
      } else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
        for (const l of leaves(node.expression)) add(l, 'expr', textOf(l));
      } else if (ts.isCallExpression(node)) {
        const name = node.expression.getText(src);
        // uiText() returns its English argument unchanged when the catalog lacks it
        if (name === 'uiText') for (const l of leaves(node.arguments[0])) add(l, 'uiText', textOf(l), true);
        else if (SINKS.test(name)) for (const a of node.arguments) for (const l of leaves(a)) if (prose(textOf(l))) add(l, 'call', textOf(l));
      } else if (ts.isPropertyAssignment(node) && PROPS.test(node.name.getText(src))) {
        for (const l of leaves(node.initializer)) if (prose(textOf(l))) add(l, 'prop', textOf(l));
      }
      ts.forEachChild(node, walk);
    };
    walk(src);
  }
  return { files, hits };
}
