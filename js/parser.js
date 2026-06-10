/**
 * Parses LLM output in AppForge's file-block format:
 *
 *   ===FILE: path/to/file===
 *   <contents>
 *   ===ENDFILE===
 *   ===DELETE: path/to/file===
 *
 * Safe to call repeatedly on a growing buffer during streaming — a file block
 * that hasn't seen its ===ENDFILE=== yet is returned with partial: true so the
 * UI can render it live.
 */
const FILE_START_RE = /^===FILE:\s*(.+?)\s*===\s*$/;
const FILE_END_RE = /^===ENDFILE===\s*$/;
const DELETE_RE = /^===DELETE:\s*(.+?)\s*===\s*$/;

function parseGeneratedOutput(text) {
  const files = {};        // path -> { content, partial }
  const deletions = [];    // paths
  const notesParts = [];   // chat-visible text outside file blocks

  const lines = text.split("\n");
  let currentPath = null;
  let currentLines = [];

  for (const line of lines) {
    if (currentPath === null) {
      const start = line.match(FILE_START_RE);
      if (start) {
        currentPath = sanitizePath(start[1]);
        currentLines = [];
        continue;
      }
      const del = line.match(DELETE_RE);
      if (del) {
        deletions.push(sanitizePath(del[1]));
        continue;
      }
      notesParts.push(line);
    } else {
      if (FILE_END_RE.test(line)) {
        if (currentPath) files[currentPath] = { content: currentLines.join("\n"), partial: false };
        currentPath = null;
        currentLines = [];
      } else {
        currentLines.push(line);
      }
    }
  }

  // Unterminated block at end of buffer = still streaming.
  if (currentPath) {
    files[currentPath] = { content: currentLines.join("\n"), partial: true };
  }

  return {
    files,
    deletions,
    notes: notesParts.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
}

/** Normalize paths and refuse anything that escapes the project root. */
function sanitizePath(path) {
  const cleaned = path
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..")
    .join("/");
  return cleaned || "unnamed";
}
