/**
 * AppForge — main application logic.
 * State, settings persistence, chat + streaming orchestration, file tree,
 * code viewer, ZIP export, and the GitHub deploy flow.
 */
(() => {
  "use strict";

  // ---------- State ----------
  const state = {
    project: {},        // path -> content (the merged, current project)
    history: [],        // [{role, content}] raw chat history sent to the LLM
    platform: "android",
    selectedFile: null,
    streaming: false,
    abortController: null,
    followStream: true, // auto-open the file being written, until the user clicks one
    deletedPaths: new Set(), // paths deleted since the last deploy, to sync on push
  };

  const SETTINGS_KEY = "appforge.settings.v1";
  const defaultSettings = {
    provider: "anthropic",
    model: PROVIDERS.anthropic.defaultModel,
    customModel: "",
    apiKeys: { anthropic: "", openai: "", gemini: "" },
    githubToken: "",
  };
  let settings = loadSettings();

  // ---------- Element refs ----------
  const $ = (id) => document.getElementById(id);
  const els = {
    chatMessages: $("chatMessages"),
    chatEmpty: $("chatEmpty"),
    promptInput: $("promptInput"),
    sendBtn: $("sendBtn"),
    stopBtn: $("stopBtn"),
    streamStatus: $("streamStatus"),
    streamStatusText: $("streamStatusText"),
    platformSelect: $("platformSelect"),
    fileTree: $("fileTree"),
    fileCount: $("fileCount"),
    editorTab: $("editorTab"),
    editorEmpty: $("editorEmpty"),
    codeView: $("codeView"),
    codeContent: $("codeContent"),
    modelBadge: $("modelBadge"),
    downloadBtn: $("downloadBtn"),
    deployBtn: $("deployBtn"),
    newProjectBtn: $("newProjectBtn"),
    settingsBtn: $("settingsBtn"),
    settingsModal: $("settingsModal"),
    providerSelect: $("providerSelect"),
    modelSelect: $("modelSelect"),
    customModelField: $("customModelField"),
    customModelInput: $("customModelInput"),
    apiKeyInput: $("apiKeyInput"),
    apiKeyHint: $("apiKeyHint"),
    githubTokenInput: $("githubTokenInput"),
    saveSettingsBtn: $("saveSettingsBtn"),
    deployModal: $("deployModal"),
    repoNameInput: $("repoNameInput"),
    commitMsgInput: $("commitMsgInput"),
    repoPrivateInput: $("repoPrivateInput"),
    startDeployBtn: $("startDeployBtn"),
    deployLog: $("deployLog"),
  };

  // ---------- Settings ----------
  function loadSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      if (stored) {
        return {
          ...defaultSettings,
          ...stored,
          apiKeys: { ...defaultSettings.apiKeys, ...(stored.apiKeys || {}) },
        };
      }
    } catch { /* corrupted storage — fall through to defaults */ }
    return { ...defaultSettings, apiKeys: { ...defaultSettings.apiKeys } };
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function activeModel() {
    return settings.model === "__custom__"
      ? settings.customModel.trim()
      : settings.model;
  }

  function updateModelBadge() {
    const provider = PROVIDERS[settings.provider];
    els.modelBadge.textContent = `${provider.label.split(" ")[0]} · ${activeModel() || "no model"}`;
  }

  // ---------- Settings modal ----------
  function populateModelSelect() {
    const provider = PROVIDERS[els.providerSelect.value];
    els.modelSelect.innerHTML = "";
    for (const m of provider.models) {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label;
      els.modelSelect.appendChild(opt);
    }
    const custom = document.createElement("option");
    custom.value = "__custom__";
    custom.textContent = "Custom model ID…";
    els.modelSelect.appendChild(custom);
  }

  function openSettings() {
    els.providerSelect.value = settings.provider;
    populateModelSelect();
    const provider = PROVIDERS[settings.provider];
    els.modelSelect.value = settings.model;
    if (!els.modelSelect.value) els.modelSelect.value = provider.defaultModel;
    els.customModelInput.value = settings.customModel;
    els.customModelField.classList.toggle("hidden", els.modelSelect.value !== "__custom__");
    els.apiKeyInput.value = settings.apiKeys[settings.provider] || "";
    els.apiKeyHint.textContent = provider.keyHint;
    els.githubTokenInput.value = settings.githubToken;
    els.settingsModal.classList.remove("hidden");
  }

  els.providerSelect.addEventListener("change", () => {
    const provider = PROVIDERS[els.providerSelect.value];
    populateModelSelect();
    els.modelSelect.value = provider.defaultModel;
    els.customModelField.classList.add("hidden");
    els.apiKeyInput.value = settings.apiKeys[els.providerSelect.value] || "";
    els.apiKeyHint.textContent = provider.keyHint;
  });

  els.modelSelect.addEventListener("change", () => {
    els.customModelField.classList.toggle("hidden", els.modelSelect.value !== "__custom__");
  });

  els.saveSettingsBtn.addEventListener("click", () => {
    settings.provider = els.providerSelect.value;
    settings.model = els.modelSelect.value;
    settings.customModel = els.customModelInput.value.trim();
    settings.apiKeys[settings.provider] = els.apiKeyInput.value.trim();
    settings.githubToken = els.githubTokenInput.value.trim();
    saveSettings();
    updateModelBadge();
    els.settingsModal.classList.add("hidden");
  });

  // ---------- Chat ----------
  function addMessage(role, text) {
    els.chatEmpty?.classList.add("hidden");
    const wrap = document.createElement("div");
    wrap.className = `message ${role}`;
    const roleEl = document.createElement("div");
    roleEl.className = "msg-role";
    roleEl.textContent = role === "user" ? "You" : role === "error" ? "Error" : "AppForge";
    const body = document.createElement("div");
    body.className = "msg-body";
    body.textContent = text;
    wrap.append(roleEl, body);
    els.chatMessages.appendChild(wrap);
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
    return body;
  }

  function addFilesSummary(msgBody, parsed) {
    const written = Object.keys(parsed.files);
    const summary = [];
    if (written.length) summary.push(`${written.length} file${written.length === 1 ? "" : "s"} written`);
    if (parsed.deletions.length) summary.push(`${parsed.deletions.length} deleted`);
    if (!summary.length) return;
    const el = document.createElement("div");
    el.className = "msg-files";
    el.textContent = `📁 ${summary.join(", ")}`;
    msgBody.parentElement.appendChild(el);
  }

  async function handleSend() {
    const prompt = els.promptInput.value.trim();
    if (!prompt || state.streaming) return;

    const provider = PROVIDERS[settings.provider];
    const model = activeModel();
    const apiKey = settings.apiKeys[settings.provider];
    if (!apiKey) {
      openSettings();
      addMessage("error", `No ${provider.label} API key configured. Add one in Settings.`);
      return;
    }
    if (!model) {
      openSettings();
      addMessage("error", "No model selected. Pick one in Settings.");
      return;
    }

    // Lock platform once a project exists — mixing platforms mid-project
    // would produce an incoherent codebase.
    if (Object.keys(state.project).length === 0) {
      state.platform = els.platformSelect.value;
    } else {
      els.platformSelect.value = state.platform;
    }

    els.promptInput.value = "";
    const userBody = addMessage("user", prompt);
    state.history.push({ role: "user", content: prompt });

    const assistantBody = addMessage("assistant", "");
    setStreaming(true);
    state.followStream = true;

    let raw = "";
    let lastRender = 0;
    let aborted = false;
    let failed = false;
    state.abortController = new AbortController();

    const renderProgress = () => {
      const parsed = parseGeneratedOutput(raw);
      assistantBody.textContent = parsed.notes || "Generating project files…";
      renderLiveTree(parsed);
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
    };

    try {
      await provider.stream({
        apiKey,
        model,
        system: getSystemPrompt(state.platform),
        messages: state.history,
        signal: state.abortController.signal,
        onText: (delta) => {
          raw += delta;
          const now = Date.now();
          if (now - lastRender > 150) { // throttle DOM work while streaming
            lastRender = now;
            renderProgress();
          }
        },
      });
    } catch (err) {
      if (err.name === "AbortError") {
        aborted = true;
      } else {
        failed = true;
        addMessage("error", err.message);
      }
    } finally {
      setStreaming(false);
      state.abortController = null;
    }

    // An interrupted stream may end mid-file. Drop that unterminated trailing
    // block so we never persist a half-written file or feed malformed output
    // back to the model on the next turn.
    const clean = aborted || failed ? stripPartialTail(raw) : raw;

    if (clean.trim()) {
      const parsed = parseGeneratedOutput(clean);
      state.history.push({ role: "assistant", content: clean });
      applyToProject(parsed);
      assistantBody.textContent =
        (parsed.notes || "Project updated.") + (aborted ? "\n[stopped]" : "");
      addFilesSummary(assistantBody, parsed);
      renderTree();
      // Auto-open the most useful entry point.
      const open =
        state.selectedFile && state.project[state.selectedFile]
          ? state.selectedFile
          : pickDefaultFile();
      if (open) selectFile(open);
    } else {
      // Nothing usable came back — roll the turn back and clear the half-rendered
      // bubbles so chat and history stay consistent, and let the user retry.
      state.history.pop();
      assistantBody.parentElement?.remove();
      userBody.parentElement?.remove();
      if (!els.promptInput.value.trim()) els.promptInput.value = prompt;
      if (!els.chatMessages.querySelector(".message")) {
        els.chatEmpty.classList.remove("hidden");
      }
    }
    updateActionButtons();
  }

  function applyToProject(parsed) {
    for (const [path, file] of Object.entries(parsed.files)) {
      state.project[path] = file.content;
      state.deletedPaths.delete(path); // re-created — no longer a pending deletion
    }
    for (const path of parsed.deletions) {
      if (path in state.project) {
        delete state.project[path];
        state.deletedPaths.add(path); // remember to remove it from the repo on deploy
      }
    }
  }

  /**
   * Remove an unterminated trailing ===FILE: block (no matching ===ENDFILE===)
   * from an interrupted stream, so only complete files are kept.
   */
  function stripPartialTail(raw) {
    const lines = raw.split("\n");
    let openAt = -1;
    for (let i = 0; i < lines.length; i++) {
      if (openAt === -1) {
        if (/^===FILE:\s*(.+?)\s*===\s*$/.test(lines[i])) openAt = i;
      } else if (/^===ENDFILE===\s*$/.test(lines[i])) {
        openAt = -1;
      }
    }
    return openAt === -1 ? raw : lines.slice(0, openAt).join("\n");
  }

  function pickDefaultFile() {
    const paths = Object.keys(state.project);
    return (
      paths.find((p) => /MainActivity\.kt$/.test(p)) ||
      paths.find((p) => /App\.swift$/.test(p)) ||
      paths.find((p) => /README\.md$/i.test(p)) ||
      paths[0] ||
      null
    );
  }

  function setStreaming(on) {
    state.streaming = on;
    els.sendBtn.disabled = on;
    els.streamStatus.classList.toggle("hidden", !on);
    els.streamStatusText.textContent = "Generating…";
  }

  els.stopBtn.addEventListener("click", () => state.abortController?.abort());
  els.sendBtn.addEventListener("click", handleSend);
  els.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  });

  document.querySelectorAll(".example-chip").forEach((chip) =>
    chip.addEventListener("click", () => {
      els.promptInput.value = chip.textContent;
      els.promptInput.focus();
    })
  );

  // ---------- File tree ----------
  function buildTree(paths) {
    const root = {};
    for (const path of paths) {
      let node = root;
      const parts = path.split("/");
      parts.forEach((part, i) => {
        const isFile = i === parts.length - 1;
        if (isFile) {
          (node.__files ??= []).push({ name: part, path });
        } else {
          node[part] ??= {};
          node = node[part];
        }
      });
    }
    return root;
  }

  function renderTreeNode(node, container, streamingPaths) {
    const dirs = Object.keys(node).filter((k) => k !== "__files").sort();
    for (const dir of dirs) {
      const dirEl = document.createElement("div");
      dirEl.className = "tree-dir";
      const label = document.createElement("span");
      label.className = "tree-label";
      label.textContent = `📂 ${dir}`;
      const children = document.createElement("div");
      children.className = "tree-children";
      label.addEventListener("click", () => children.classList.toggle("hidden"));
      dirEl.append(label, children);
      container.appendChild(dirEl);
      renderTreeNode(node[dir], children, streamingPaths);
    }
    for (const file of (node.__files || []).sort((a, b) => a.name.localeCompare(b.name))) {
      const fileEl = document.createElement("div");
      fileEl.className = "tree-file";
      if (file.path === state.selectedFile) fileEl.classList.add("active");
      if (streamingPaths?.has(file.path)) fileEl.classList.add("streaming");
      const label = document.createElement("span");
      label.className = "tree-label";
      label.textContent = `📄 ${file.name}`;
      label.title = file.path;
      label.addEventListener("click", () => selectFile(file.path));
      fileEl.appendChild(label);
      container.appendChild(fileEl);
    }
  }

  function renderTree() {
    const paths = Object.keys(state.project);
    els.fileTree.innerHTML = "";
    els.fileCount.textContent = paths.length ? `(${paths.length})` : "";
    if (!paths.length) {
      els.fileTree.innerHTML = '<div class="tree-empty">No project yet</div>';
      return;
    }
    renderTreeNode(buildTree(paths), els.fileTree, null);
  }

  /** During streaming: show committed project + in-flight files together. */
  function renderLiveTree(parsed) {
    const merged = { ...state.project };
    const streamingPaths = new Set();
    for (const [path, file] of Object.entries(parsed.files)) {
      merged[path] = file.content;
      if (file.partial) {
        streamingPaths.add(path);
        // Live-follow the file currently being written, unless the user has
        // clicked a different file to inspect during this stream.
        if (state.followStream) showFile(path, file.content, true);
      }
    }
    const paths = Object.keys(merged);
    els.fileTree.innerHTML = "";
    els.fileCount.textContent = `(${paths.length})`;
    renderTreeNode(buildTree(paths), els.fileTree, streamingPaths);
  }

  // ---------- Code viewer ----------
  function selectFile(path) {
    // A manual selection during streaming opts out of auto-following the writer.
    if (state.streaming) state.followStream = false;
    state.selectedFile = path;
    showFile(path, state.project[path] ?? "", false);
    renderTree();
  }

  function showFile(path, content, isStreaming) {
    els.editorEmpty.classList.add("hidden");
    els.editorTab.classList.remove("hidden");
    els.codeView.classList.remove("hidden");
    els.editorTab.textContent = isStreaming ? `${path} ●` : path;
    els.codeContent.textContent = content;
    els.codeContent.className = languageClass(path);
    if (!isStreaming && window.hljs && content.length < 200000) {
      els.codeContent.removeAttribute("data-highlighted");
      try { hljs.highlightElement(els.codeContent); } catch { /* plain text is fine */ }
    }
    if (isStreaming) els.codeView.scrollTop = els.codeView.scrollHeight;
  }

  function languageClass(path) {
    const ext = path.split(".").pop().toLowerCase();
    const map = {
      kt: "language-kotlin", kts: "language-kotlin", swift: "language-swift",
      xml: "language-xml", json: "language-json", md: "language-markdown",
      toml: "language-ini", properties: "language-ini", yml: "language-yaml",
      yaml: "language-yaml", gradle: "language-groovy", pro: "language-ini",
    };
    return map[ext] || "language-plaintext";
  }

  // ---------- New project ----------
  els.newProjectBtn.addEventListener("click", () => {
    if (Object.keys(state.project).length &&
        !confirm("Start a new project? The current project and chat will be cleared (download it first if you want to keep it).")) {
      return;
    }
    state.project = {};
    state.history = [];
    state.selectedFile = null;
    state.deletedPaths = new Set();
    state.followStream = true;
    els.chatMessages.innerHTML = "";
    els.chatMessages.appendChild(els.chatEmpty);
    els.chatEmpty.classList.remove("hidden");
    els.editorTab.classList.add("hidden");
    els.codeView.classList.add("hidden");
    els.editorEmpty.classList.remove("hidden");
    renderTree();
    updateActionButtons();
  });

  // ---------- Download ZIP ----------
  els.downloadBtn.addEventListener("click", async () => {
    const zip = new JSZip();
    const name = guessProjectName();
    for (const [path, content] of Object.entries(state.project)) {
      zip.file(`${name}/${path}`, content);
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  function guessProjectName() {
    const manifest = state.project["app/src/main/AndroidManifest.xml"];
    const gradle = state.project["app/build.gradle.kts"];
    const idMatch = gradle?.match(/applicationId\s*=\s*"([\w.]+)"/) ||
                    manifest?.match(/package="([\w.]+)"/);
    if (idMatch) return idMatch[1].split(".").pop();
    const yml = state.project["project.yml"];
    const ymlMatch = yml?.match(/^name:\s*(\S+)/m);
    if (ymlMatch) return ymlMatch[1];
    return "appforge-project";
  }

  // ---------- Deploy ----------
  els.deployBtn.addEventListener("click", () => {
    if (!settings.githubToken) {
      openSettings();
      addMessage("error", "Add a GitHub personal access token in Settings to deploy.");
      return;
    }
    els.repoNameInput.value = els.repoNameInput.value || guessProjectName();
    els.deployLog.classList.add("hidden");
    els.deployLog.innerHTML = "";
    els.deployModal.classList.remove("hidden");
  });

  els.startDeployBtn.addEventListener("click", async () => {
    const repoName = els.repoNameInput.value.trim();
    if (!repoName) return;
    els.startDeployBtn.disabled = true;
    els.deployLog.classList.remove("hidden");
    els.deployLog.innerHTML = "";
    const log = (text, cls = "ok") => {
      const line = document.createElement("div");
      line.className = cls;
      line.textContent = text;
      els.deployLog.appendChild(line);
      els.deployLog.scrollTop = els.deployLog.scrollHeight;
    };
    try {
      const url = await deployToGitHub({
        token: settings.githubToken,
        repoName,
        files: state.project,
        deletions: [...state.deletedPaths],
        commitMessage: els.commitMsgInput.value.trim() || "Generated with AppForge",
        isPrivate: els.repoPrivateInput.checked,
        onLog: (m) => log(m),
      });
      state.deletedPaths.clear(); // deletions are now reflected in the repo
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.textContent = `→ Open ${url}`;
      link.style.color = "var(--primary)";
      els.deployLog.appendChild(link);
    } catch (err) {
      log(err.message, "err");
    } finally {
      els.startDeployBtn.disabled = false;
    }
  });

  // ---------- Misc UI ----------
  function updateActionButtons() {
    const hasProject = Object.keys(state.project).length > 0;
    els.downloadBtn.disabled = !hasProject;
    els.deployBtn.disabled = !hasProject;
    // The platform is locked once a project exists — switching mid-project would
    // produce an incoherent codebase, so disable the selector to match.
    els.platformSelect.disabled = hasProject;
  }

  els.settingsBtn.addEventListener("click", openSettings);
  document.querySelectorAll(".modal-close").forEach((btn) =>
    btn.addEventListener("click", () => $(btn.dataset.close).classList.add("hidden"))
  );
  document.querySelectorAll(".modal-overlay").forEach((overlay) =>
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.classList.add("hidden");
    })
  );

  // ---------- Init ----------
  updateModelBadge();
  updateActionButtons();
  if (!settings.apiKeys[settings.provider]) {
    // First run: take the user straight to setup.
    openSettings();
  }
})();
