# wiztree-mcp

[![npm version](https://img.shields.io/npm/v/wiztree-mcp.svg)](https://www.npmjs.com/package/wiztree-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Repository](https://img.shields.io/badge/GitHub-HSCN809%2Fwiztree--mcp-black)](https://github.com/HSCN809/wiztree-mcp)

> **Disk Analysis & Storage Cleanup MCP Server for AI Coding Assistants**  
> Powered by [WizTree](https://diskanalyzer.com/). This is an independent project, not affiliated with or endorsed by the makers of WizTree.

A Model Context Protocol (MCP) server that lets AI agents see what fills your disk, explore folders, and find what has not been used for a long time. It only reads file names, sizes and dates; it never opens, changes or deletes your files.

---

## ⚡ Highlights

- **One Scan, Many Questions:** The first scan of a large drive can take a few minutes. Its result is reused for 10 minutes, so follow-up questions about the same drive or its folders take seconds.
- **Optional Fast Scan:** With your approval in a Windows administrator prompt, WizTree reads the NTFS file table (MFT) directly.
- **Low Memory Use:** Scan results are streamed, so drives with millions of files are fine.
- **Zero Python Requirement:** Built on TypeScript + Node.js (v20+). Lightweight single bundle (`dist/index.js`).
- **One-Command Auto-Installer:** Connects across **8 AI clients** in seconds:
  * **Antigravity** (`~/.gemini/config/mcp_config.json`)
  * **Cursor** (`~/.cursor/mcp.json`)
  * **Claude Desktop** (`%APPDATA%\Claude\claude_desktop_config.json`)
  * **Claude Code** (`~/.claude.json`)
  * **OpenCode** (`~/.config/opencode/opencode.json`)
  * **Codex** (`~/.codex/config.toml`)
  * **Z Code** (`~/.zcode/cli/config.json`)
  * **Command Code** (`~/.commandcode/mcp.json`)
- **Unused Folders and Files (`wiztree_find_stale`):** Checks every file in every subfolder and reports folders that are entirely unused, folders with some unused files, and the largest unused files.
- **Evidence, Not Verdicts:** Results come from sizes and dates, not from a built-in list of folder names. Your AI interprets them and should ask you before anything is deleted.

---

## 📋 Prerequisites

- **Windows OS** (Windows 10 / 11 / Server)
- [WizTree](https://diskanalyzer.com/) installed (free for personal use, detected automatically at `C:\Program Files\WizTree\WizTree64.exe` or via `WIZTREE_EXE` env var).
- **Node.js** v20+

---

## 🚀 Quick Start & Installation

You have three ways to set up `wiztree-mcp`:

### Method 1: Instant Global Install via `npx` (Recommended)

No need to clone the repository. Run directly in any terminal (PowerShell / CMD):

```bash
npx wiztree-mcp install
```
*(Or with automatic prompt confirmation: `npx -y wiztree-mcp install`)*

This command finds the AI tools installed on your system and registers the server in each one's configuration. Before a file is changed, its previous version is saved next to it as `.bak`. A configuration file that cannot be read is left untouched and reported.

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
| **`wiztree_list_drives`** | – | Local drives with capacity, free space and the time of the last full scan. Does not scan. |
| **`wiztree_drill_down`** | `folderPath, depth=1, limit=20, daysOld=90` | Explore a drive or folder level-by-level with sizes, item counts and how much of each subfolder is unused. For a whole drive, also its capacity, free and used space. |
| **`wiztree_top_files`** | `targetPath, minSizeMb=50, filter, filterExclude, limit=25` | Pinpoint the heaviest files matching patterns (e.g. `*.iso\|*.mp4`). |
| **`wiztree_extension_stats`**| `targetPath, limit=15` | Breakdown of disk consumption by file extension. |
| **`wiztree_find_stale`** | `targetPath, minSizeMb=100, daysOld=90, limit=25, filterExclude` | Folders and files neither modified nor accessed for `daysOld` days. Folders count files of any size; `minSizeMb` applies only to the list of single files. |

Every scanning tool also accepts:

- `rescan=true`: scan again instead of reusing a result up to 10 minutes old, for example after deleting files.
- `fastScan=true`: read the file table of the whole NTFS drive as administrator. Windows asks for your approval. A fast scan cannot be stopped once it has started.

Notes:

- Only folders on local drives are scanned; network paths are rejected.
- A normal scan leaves out folders that Windows protects; a fast scan includes them.
- Results are sorted by the disk space they take, so files that exist only online come last.
- `limit` is 1–100. Totals always cover every match, including those not shown.
- `filter` and `filterExclude` take patterns separated by `|`, such as `*.iso|*\Backup\*`.
- The scan result is a temporary file that can reach several hundred MB on a large drive. It is deleted after 10 minutes or when the server exits.

### Upgrading from 1.x

- `wiztree_overview` was removed. Use `wiztree_drill_down` with the drive itself, such as `C:\`.
- `wiztree_clutter_hunt` was removed. Use `wiztree_find_stale`, which goes by dates instead of a built-in list of folder names.
- `wiztree_find_stale` now returns `folders` and `largeFiles` instead of `files`.

---

## 🤖 Example Prompts for Your AI

How deep your AI looks depends on your prompt. A detailed prompt covers more folders, but takes longer and uses more tokens.

- **Quick look:** *"Help me free up space on my C: drive."*
- **Full review:** *"Examine my C: drive from start to finish. Start with the folder that has the most unused data and go down through its subfolders one by one. Tell me what each thing is and what happens if I delete it. Ask me when you are not sure. Do not delete anything."*

More examples:

- *"Take an X-ray of my C: drive and show the top storage-consuming directories."*
- *"Find folders on my C: drive that I have not used for six months, and tell me what each one is."*
- *"Inspect my Downloads folder for files over 100 MB untouched for 90 days, and break down storage by file extension."*
- *"Go through C:\Users for things I no longer use, and ask me about each one before suggesting a cleanup."*

---

## 📄 License

MIT © [Hüseyin Berat Özen](https://github.com/HSCN809)
