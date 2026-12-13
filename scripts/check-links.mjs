#!/usr/bin/env node
/**
 * Validates that all relative page, asset, and fragment references inside
 * public/ resolve to existing files and IDs within public/.
 */

import fs from "node:fs";
import path from "node:path";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const SKIP_PROTOCOLS = /^(?:https?:|mailto:|tel:|data:|javascript:|blob:|about:|\/\/)/i;

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripCommentsPreserveLines(content, regex) {
  return content.replace(regex, (match) => match.replace(/[^\n]/g, " "));
}

function lineNumberAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function extractHtmlIds(html) {
  const ids = new Set();
  const idRegex = /\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  for (const match of html.matchAll(idRegex)) {
    const id = match[1] ?? match[2];
    if (id) ids.add(id);
  }
  return ids;
}

function extractCssUrls(css, baseOffset = 0, fullContent = css) {
  const refs = [];
  const cleaned = stripCommentsPreserveLines(css, /\/\*[\s\S]*?\*\//g);
  const urlRegex = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)/gi;
  for (const match of cleaned.matchAll(urlRegex)) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    refs.push({
      raw,
      line: lineNumberAt(fullContent, baseOffset + match.index),
    });
  }
  return refs;
}

function extractHtmlRefs(html) {
  const refs = [];
  const cleaned = stripCommentsPreserveLines(html, /<!--[\s\S]*?-->/g);

  // Extract inline <style> url(...) references
  const styleBlockRegex = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (const match of cleaned.matchAll(styleBlockRegex)) {
    const bodyStart = match.index + match[0].indexOf(">") + 1;
    refs.push(...extractCssUrls(match[1], bodyStart, cleaned));
  }

  // Extract local asset path literals in <script> blocks (e.g. "./assets/foo.gif")
  const scriptBlockRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of cleaned.matchAll(scriptBlockRegex)) {
    const bodyStart = match.index + match[0].indexOf(">") + 1;
    const assetLiteralRegex = /(["'])((?:\.\.?\/|\/)assets\/[^"'\s]+)\1/g;
    for (const lit of match[1].matchAll(assetLiteralRegex)) {
      refs.push({
        raw: lit[2],
        line: lineNumberAt(cleaned, bodyStart + lit.index),
      });
    }
  }

  // Remove <style> and <script> contents before scanning HTML tags
  const htmlOnly = cleaned
    .replace(styleBlockRegex, (m) => m.replace(/[^\n]/g, " "))
    .replace(scriptBlockRegex, (m) => m.replace(/[^\n]/g, " "));

  // href, src, poster attributes
  const attrRegex = /\b(?:href|src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of htmlOnly.matchAll(attrRegex)) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    refs.push({
      raw,
      line: lineNumberAt(htmlOnly, match.index),
    });
  }

  // srcset attributes
  const srcsetRegex = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of htmlOnly.matchAll(srcsetRegex)) {
    const value = (match[1] ?? match[2] ?? "").trim();
    const line = lineNumberAt(htmlOnly, match.index);
    for (const candidate of value.split(",")) {
      const urlPart = candidate.trim().split(/\s+/)[0];
      if (urlPart) refs.push({ raw: urlPart, line });
    }
  }

  // <meta ... content="./assets/..."> relative asset references
  const metaTagRegex = /<meta\b[^>]*>/gi;
  for (const match of htmlOnly.matchAll(metaTagRegex)) {
    const tag = match[0];
    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (!contentMatch) continue;
    const raw = (contentMatch[1] ?? contentMatch[2] ?? "").trim();
    if (/^(?:\.\.?\/|\/assets\/)/.test(raw)) {
      refs.push({
        raw,
        line: lineNumberAt(htmlOnly, match.index),
      });
    }
  }

  return refs;
}

function isInsidePublic(targetPath) {
  const relative = path.relative(PUBLIC_DIR, targetPath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function resolveTargetFile(sourceFile, rawPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    decodedPath = rawPath;
  }

  const candidate = decodedPath.startsWith("/")
    ? path.resolve(PUBLIC_DIR, `.${decodedPath}`)
    : path.resolve(path.dirname(sourceFile), decodedPath);

  if (!isInsidePublic(candidate)) {
    return { error: "resolves outside public/" };
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) return { file: candidate };
    if (stat.isDirectory()) {
      const indexFile = path.join(candidate, "index.html");
      if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
        return { file: indexFile };
      }
      return { error: "directory has no index.html" };
    }
  }

  // Cloudflare Workers Static Assets clean URL handling (auto-trailing-slash)
  if (!path.extname(candidate)) {
    const htmlCandidate = `${candidate}.html`;
    if (
      isInsidePublic(htmlCandidate) &&
      fs.existsSync(htmlCandidate) &&
      fs.statSync(htmlCandidate).isFile()
    ) {
      return { file: htmlCandidate };
    }
  }

  return { error: "target file does not exist" };
}

function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    console.error(`Error: public directory not found at ${PUBLIC_DIR}`);
    process.exit(1);
  }

  const allFiles = walk(PUBLIC_DIR);
  const htmlFiles = allFiles.filter((f) => f.endsWith(".html"));
  const cssFiles = allFiles.filter((f) => f.endsWith(".css"));

  const idsByFile = new Map();
  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, "utf8");
    const cleaned = stripCommentsPreserveLines(content, /<!--[\s\S]*?-->/g);
    idsByFile.set(file, extractHtmlIds(cleaned));
  }

  const errors = [];
  let checkedCount = 0;

  const checkFile = (file, refs) => {
    const relSource = path.relative(process.cwd(), file);
    for (const { raw, line } of refs) {
      if (raw === "") {
        errors.push(`${relSource}:${line} — empty link/asset reference`);
        continue;
      }
      if (SKIP_PROTOCOLS.test(raw)) continue;

      checkedCount += 1;
      const hashIndex = raw.indexOf("#");
      const beforeHash = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
      const fragment = hashIndex === -1 ? "" : raw.slice(hashIndex + 1);
      const queryIndex = beforeHash.indexOf("?");
      const pathPart = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);

      let targetFile = file;
      if (pathPart !== "") {
        const resolved = resolveTargetFile(file, pathPart);
        if (resolved.error) {
          errors.push(`${relSource}:${line} — broken reference "${raw}" (${resolved.error})`);
          continue;
        }
        targetFile = resolved.file;
      }

      if (fragment !== "" && targetFile.endsWith(".html")) {
        const targetIds = idsByFile.get(targetFile);
        if (fragment !== "top" && (!targetIds || !targetIds.has(fragment))) {
          const relTarget = path.relative(process.cwd(), targetFile);
          errors.push(
            `${relSource}:${line} — missing fragment "#${fragment}" in ${relTarget} (from "${raw}")`,
          );
        }
      }
    }
  };

  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, "utf8");
    checkFile(file, extractHtmlRefs(content));
  }

  for (const file of cssFiles) {
    const content = fs.readFileSync(file, "utf8");
    checkFile(file, extractCssUrls(content));
  }

  if (errors.length > 0) {
    console.error(`Link/asset check failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Link/asset check passed: validated ${checkedCount} local reference(s) across ${htmlFiles.length} HTML and ${cssFiles.length} CSS file(s).`,
  );
}

main();
