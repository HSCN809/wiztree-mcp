# wiztree-mcp

[![npm version](https://img.shields.io/npm/v/wiztree-mcp.svg)](https://www.npmjs.com/package/wiztree-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Repository](https://img.shields.io/badge/GitHub-HSCN809%2Fwiztree--mcp-black)](https://github.com/HSCN809/wiztree-mcp)

> **Autonomous Disk Forensics & Storage Cleanup MCP Server for AI Coding Assistants**  
> Powered by [WizTree](https://diskanalyzer.com/) high-speed NTFS MFT engine.

An ultra-fast Model Context Protocol (MCP) server that empowers AI agents to inspect, drill down, hunt for storage clutter, and recommend confident disk cleanup actions in seconds.

---

## ⚡ Highlights

- **MFT Speed:** Leverages WizTree's native C++ MFT scanner (scans millions of files in 1–2 seconds).
- **Zero Python Requirement:** Built on TypeScript + Node.js (v20+). Lightweight single bundle (`dist/index.js`, ~29 KB).
- **One-Command Auto-Installer:** Connects across **8 AI clients** in seconds:
  * **Antigravity** (`~/.gemini/config/mcp_config.json`)
  * **Cursor** (`~/.cursor/mcp.json`)
  * **Claude Desktop** (`%APPDATA%\Claude\claude_desktop_config.json`)
  * **Claude Code** (`~/.claude.json`)
  * **OpenCode** (`~/.config/opencode/opencode.json`)
  * **Codex** (`~/.codex/config.toml`)
  * **Z Code** (`~/.zcode/cli/config.json`)
  * **Command Code** (`~/.commandcode/mcp.json`)
- **Autonomous Clutter Hunter (`wiztree_clutter_hunt`):** Identifies rebuildable dev artifacts (`node_modules`, build caches), OS temp/crash dumps, and high-file-density cluster hogs.
- **AI-Driven Confidence Scoring:** Delivers rich metadata (age, category, file count, rebuildability) so your AI model dynamically assesses and suggests confidence-rated deletions.

---

## 📋 Prerequisites

- **Windows OS** (Windows 10 / 11 / Server)
- [WizTree](https://diskanalyzer.com/) installed (free for personal use, detected automatically at `C:\Program Files\WizTree\WizTree64.exe` or via `WIZTREE_EXE` env var).
- **Node.js** v20+

---

## 🚀 Quick Start & Installation

You have two easy ways to set up `wiztree-mcp`:

### Method 1: Instant Global Install via `npx` (Recommended)

No need to clone the repository. Run directly in any terminal (PowerShell / CMD):

```bash
npx wiztree-mcp install
```
*(Or with automatic prompt confirmation: `npx -y wiztree-mcp install`)*

This command automatically discovers all installed AI tools on your system and writes the appropriate configuration for each.

---

### Method 2: Manual Direct Configuration in Your AI Tool

If you prefer adding it directly to your tool's MCP configuration JSON:

```json
{
  "mcpServers": {
    "wiztree": {
      "command": "npx",
      "args": ["-y", "wiztree-mcp"]
    }
  }
}
```

---

### Method 3: Build from Source (Git Clone)

```bash
# 1. Clone the repo
git clone https://github.com/HSCN809/wiztree-mcp.git
cd wiztree-mcp

# 2. Install dependencies & compile
npm install
npm run build

# 3. Register across all local AI clients
node dist/index.js install
```

---

## 🗑️ Uninstallation

To cleanly unregister from all AI clients at once:

```bash
# Via npx
npx wiztree-mcp uninstall

# Or from local clone
node dist/index.js uninstall
```

---

## 🛠️ MCP Tools

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| **`wiztree_overview`** | `drive="C:"` | High-level disk capacity, free space, and largest top-level root folders. |
| **`wiztree_drill_down`** | `folderPath, depth=1, limit=20` | Explore subfolders and files level-by-level with sizes and item counts. |
| **`wiztree_top_files`** | `targetPath, minSizeMb=50, filter, limit=25` | Pinpoint the heaviest files matching patterns (e.g. `*.iso\|*.mp4`). |
| **`wiztree_clutter_hunt`** | `targetPath, minSizeMb=20, limit=30` | Autonomous hunter for `node_modules`, package caches, build folders, and crash dumps. |
| **`wiztree_extension_stats`**| `targetPath, limit=15` | Breakdown of disk consumption by file extension. |
| **`wiztree_find_stale`** | `targetPath, minSizeMb=100, daysOld=90` | Identifies forgotten large files untouched for months. |

---

## 🤖 Example Prompts for Your AI

- *"Take an X-ray of my C: drive and show the top storage-consuming directories."*
- *"Hunt down dormant node_modules and stale build artifacts across my projects, and rank them with confidence scores."*
- *"Inspect my Downloads folder for files over 100 MB untouched for 90 days, and break down storage by file extension."*
- *"Scan C:\Users for clutter and suggest safe cleanup targets with reclaimable space estimates."*

---

## 📄 License

MIT © [Hüseyin Berat Özen](https://github.com/HSCN809)
