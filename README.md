<p align="center">
  <b>English</b> · <a href="./README.ru.md">Русский</a>
</p>

<h1 align="center">
  Tandem<br />
  <small>Your memory. Your AI. Your control.</small>
</h1>

<p align="center">
  <img src="public/logo.png" alt="Tandem" width="140" height="140" />
</p>

<h3 align="center">
  An open personal AI memory and tools system that brings your ideas, conversations,<br />
  documents, and knowledge into one place to store, search, and work with information.
</h3>

---

### About

Save materials from different sources, ask questions against your knowledge base, and return to important thoughts, decisions, and ideas. AI helps uncover non-obvious connections and extract useful information even from long-forgotten notes.

### What it does

- **Ask** — memory graph, search, and AI chat
- **Memory** — folders with photos, music, files, and notes; each file is marked with a tag for the graph and easier search
- **Timeline** — save history in time order
- **Tools** — photo and video conversion to other formats; conversion to MP3, WAV, FLAC, AAC, OGG, M4A; PDF to DOCX, JPG, PNG, TXT, and DOCX to PDF; QR code, password, and UUID generators
- **AI** — connect your own AI via API
- **S3** — connect your own bucket for file storage

### Download

Ready installers are on the [GitHub releases](https://github.com/nacosof/Tandem/releases/latest) page.

- Mac with Apple silicon: the `.dmg` file with `aarch64` in the name
- Mac with an Intel processor: the `.dmg` file with `x64` in the name
- Windows 64-bit: the `-setup.exe` file with `x64` in the name
- Windows 32-bit: the `-setup.exe` file with `x86` in the name
- Windows ARM64: the `-setup.exe` file with `arm64` in the name

On Mac, open the `.dmg` and drag Tandem into Applications. On Windows, run the installer.

### Run from source

```bash
npm install
npm run tauri dev
```

### Stack

| Layer | Tech |
| :--- | :--- |
| Core | Rust |
| Desktop | Tauri 2 |
| UI | TypeScript + React |
| Database | SQLite |
