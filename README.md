# wiztree-mcp

> **Autonomous Disk Forensics & Storage Cleanup MCP Server for AI Coding Assistants**  
> Powered by [WizTree](https://diskanalyzer.com/) high-speed NTFS MFT engine.

An ultra-fast, zero-hassle Model Context Protocol (MCP) server that empowers AI agents to inspect, drill down, hunt for storage clutter, and recommend confident disk cleanup actions in seconds.

---

## ⚡ Highlights

- **MFT Speed:** Leverages WizTree's native C++ MFT scanner (scans millions of files in 1–2 seconds).
- **Zero Python Requirement:** Built on TypeScript + Node.js (v20+). Single bundled executable (`dist/index.js`, ~29 KB).
- **Multi-IDE Auto-Installer:** One-command registration across **8 AI clients** (Antigravity, Cursor, Claude Desktop, Claude Code, OpenCode, Codex, Z Code, Command Code).
- **Autonomous Clutter Hunter (`wiztree_clutter_hunt`):** Identifies rebuildable dev artifacts (`node_modules`, build caches), OS temp/crash dumps, and high-file-density cluster hogs.
- **AI-Driven Confidence Scoring:** Delivers rich metadata (age, category, file count, rebuildability) so your AI model dynamically assesses and suggests confidence-rated deletions.

---

## 🚀 Quick Start

### 1. Install to All AI Clients

Run directly from terminal:

```bash
# Clone or navigate to the repository
git clone https://github.com/username/wiztree-mcp.git
cd wiztree-mcp

# Install dependencies and build
npm install
npm run build

# Register across all installed AI clients
node dist/index.js install
```

Automatically detects and configures:
* **Antigravity:** `~/.gemini/config/mcp_config.json`
* **Cursor:** `~/.cursor/mcp.json`
* **Claude Desktop:** `%APPDATA%\Claude\claude_desktop_config.json`
* **Claude Code:** `~/.claude.json`
* **OpenCode:** `~/.config/opencode/opencode.json`
* **Codex:** `~/.codex/config.toml`
* **Z Code:** `~/.zcode/cli/config.json`
* **Command Code:** `~/.commandcode/mcp.json`

### 2. Uninstall

To completely unregister from all AI clients:

```bash
node dist/index.js uninstall
```

---

## 🛠️ MCP Tools

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| **`wiztree_overview`** | `drive="C:"` | High-level disk capacity, free space, and top-level root folders. |
| **`wiztree_drill_down`** | `folderPath, depth=1, limit=20` | Explore subfolders and files level-by-level with sizes and item counts. |
| **`wiztree_top_files`** | `targetPath, minSizeMb=50, filter, limit=25` | Pinpoint the heaviest files matching patterns (e.g. `*.iso\|*.mp4`). |
| **`wiztree_clutter_hunt`** | `targetPath, minSizeMb=20, limit=30` | Autonomous hunter for `node_modules`, package caches, build folders, and crash dumps. |
| **`wiztree_extension_stats`**| `targetPath, limit=15` | Breakdown of disk consumption by file extension. |
| **`wiztree_find_stale`** | `targetPath, minSizeMb=100, daysOld=90` | Identifies forgotten large files untouched for months. |

---

## 📄 License

MIT © Hüseyin Berat Özen
