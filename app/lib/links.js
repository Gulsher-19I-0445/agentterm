// Finds URLs and existing files in a line of terminal output.

const fsp = require('fs').promises;
const { nativeCandidates } = require('./paths');

const URL_PATTERN = /https?:\/\/[^\s"'`<>│]+/g;
const QUOTED = /(["'`])((?:(?!\1).)+)\1/g;
const TOKEN = /[^\s"'`<>|│*?()[\]{},;]+/g;
const TRAILING = new Set('.,;:!?)]}\'"`');
const MAX_TEXT = 4000; // a hovered line can be the whole scrollback
const MAX_EXTRA_WORDS = 5; // how far an unquoted path may stretch over spaces

function trimTrailing(text) {
  let end = text.length;
  while (end && TRAILING.has(text[end - 1])) end--;
  return text.slice(0, end);
}

// "src/a.js:12:3", "src\a.js(12,3)" and "a.md#L12"
function splitLocation(text) {
  const m = /^(.*?)(?::(\d+)(?::(\d+))?|\((\d+)(?:,\s*(\d+))?\)|#L(\d+))$/.exec(text);
  if (!m) return { path: text, line: null, col: null };
  return { path: m[1], line: Number(m[2] || m[4] || m[6]), col: Number(m[3] || m[5]) || null };
}

const looksLikePath = text => /[\\/]/.test(text) || /[^.]\.\w{1,10}([:(#]|$)/.test(text) || /^\.\w/.test(text);

async function isFile(p) {
  try { return (await fsp.stat(p)).isFile(); } catch { return false; }
}

async function resolveFile(printed, context) {
  for (const candidate of nativeCandidates(printed, context)) if (await isFile(candidate)) return candidate;
  return null;
}

async function matchFile(raw, start, context) {
  const text = trimTrailing(raw);
  // "(12,3)" ends in a bracket that is part of the location, so try the raw text as well.
  for (const form of new Set([raw, text])) {
    if (!form || !looksLikePath(form)) continue;
    const { path: printed, line, col } = splitLocation(form);
    const file = printed && await resolveFile(printed, context);
    if (file) return { type: 'file', start, end: start + form.length, path: file, line, col };
  }
  return null;
}

function urlLinks(text) {
  return [...text.matchAll(URL_PATTERN)].map(m => {
    const trimmed = trimTrailing(m[0]);
    const url = trimmed.includes('(') && m[0][trimmed.length] === ')' ? `${trimmed})` : trimmed;
    return { type: 'url', start: m.index, end: m.index + url.length, url };
  });
}

// Longest reading first, so "docs/my plan.md" wins over "docs/my".
function readings(text, start, end) {
  const ends = [end];
  const more = /\s+\S+/y;
  more.lastIndex = end;
  while (ends.length <= MAX_EXTRA_WORDS && more.exec(text)) ends.push(more.lastIndex);
  return ends.reverse().map(e => text.slice(start, e));
}

async function findLinks(line, context) {
  const text = line.slice(0, MAX_TEXT);
  const links = urlLinks(text);
  const free = (start, end) => links.every(l => end <= l.start || start >= l.end);

  for (const m of text.matchAll(QUOTED)) {
    const start = m.index + 1;
    if (!free(start, start + m[2].length)) continue;
    const link = await matchFile(m[2], start, context);
    if (link) links.push(link);
  }
  for (const m of text.matchAll(TOKEN)) {
    if (!free(m.index, m.index + m[0].length)) continue;
    const tokenEnd = m.index + m[0].length;
    // Only a token that already has a separator may stretch over spaces or a "(12,3)" suffix.
    const position = /^\(\d+(,\s*\d+)?\)/.exec(text.slice(tokenEnd));
    const end = position ? tokenEnd + position[0].length : tokenEnd;
    const options = /[\\/]/.test(m[0]) ? readings(text, m.index, end) : [text.slice(m.index, end)];
    for (const option of options) {
      const link = await matchFile(option, m.index, context);
      if (link && free(link.start, link.end)) { links.push(link); break; }
    }
  }
  return links.sort((a, b) => a.start - b.start);
}

module.exports = { findLinks, splitLocation, resolveFile };
