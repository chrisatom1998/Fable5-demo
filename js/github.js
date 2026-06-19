/**
 * GitHub deployment via the REST API, called directly from the browser with
 * the user's personal access token. Creates the repository if it doesn't
 * exist, then writes every project file with the Contents API (updating
 * files in place when they already exist).
 */
const GH_API = "https://api.github.com";

async function deployToGitHub({ token, repoName, files, deletions = [], commitMessage, isPrivate, onLog }) {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };

  const userRes = await fetch(`${GH_API}/user`, { headers });
  if (!userRes.ok) throw new Error(`GitHub auth failed (${userRes.status}). Check your token in Settings.`);
  const { login } = await userRes.json();
  onLog(`Authenticated as ${login}`);

  // Find or create the repository.
  const repoRes = await fetch(`${GH_API}/repos/${login}/${repoName}`, { headers });
  if (repoRes.status === 404) {
    onLog(`Creating repository ${login}/${repoName}…`);
    const createRes = await fetch(`${GH_API}/user/repos`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        name: repoName,
        private: isPrivate,
        auto_init: false,
        description: "Generated with AppForge",
      }),
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      throw new Error(`Could not create repository: ${err.message || createRes.status}`);
    }
  } else if (!repoRes.ok) {
    throw new Error(`Could not access repository (${repoRes.status}).`);
  } else {
    onLog(`Repository ${login}/${repoName} exists — updating files.`);
  }

  const paths = Object.keys(files).sort();
  let pushed = 0;
  for (const path of paths) {
    const url = `${GH_API}/repos/${login}/${repoName}/contents/${encodePath(path)}`;

    // The Contents API needs the existing blob sha to update a file.
    let sha;
    const existing = await fetch(url, { headers });
    if (existing.ok) sha = (await existing.json()).sha;

    const putRes = await fetch(url, {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        message: `${commitMessage} (${path})`,
        content: toBase64(files[path]),
        ...(sha ? { sha } : {}),
      }),
    });
    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(`Failed to push ${path}: ${err.message || putRes.status}`);
    }
    pushed++;
    onLog(`  ✓ ${path} (${pushed}/${paths.length})`);
  }

  // Remove files deleted from the project since the last deploy, so the repo
  // stays in sync. Skip any path that's also being written this push.
  const toDelete = deletions.filter((path) => !(path in files));
  let removed = 0;
  for (const path of toDelete) {
    const url = `${GH_API}/repos/${login}/${repoName}/contents/${encodePath(path)}`;
    const existing = await fetch(url, { headers });
    if (!existing.ok) continue; // already gone (or never pushed) — nothing to do
    const sha = (await existing.json()).sha;
    const delRes = await fetch(url, {
      method: "DELETE",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ message: `${commitMessage} (delete ${path})`, sha }),
    });
    if (!delRes.ok) {
      const err = await delRes.json().catch(() => ({}));
      throw new Error(`Failed to delete ${path}: ${err.message || delRes.status}`);
    }
    removed++;
    onLog(`  ✕ ${path} (deleted)`);
  }

  const repoUrl = `https://github.com/${login}/${repoName}`;
  const removedNote = removed ? `, ${removed} removed` : "";
  onLog(`Done — ${pushed} files pushed${removedNote} to ${repoUrl}`);
  return repoUrl;
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** UTF-8 safe base64. */
function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  // Build the binary string one byte at a time — spreading large chunks into
  // String.fromCharCode(...) can overflow the argument-count limit on big files.
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
