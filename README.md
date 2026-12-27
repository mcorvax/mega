# MEGA — Make Epoisk Great Again

MEGA is designed for local use on your computer. The burial registry is not
included. To search, you’ll need to import your own copy of the Moscow registry
in XLSX or JSON format.

## Install and start

Open a terminal in the MEGA folder. Run the installer once with an internet
connection. It downloads Node.js 22.24.0 with npm, verifies the archive's SHA-256
checksum and installs the locked dependencies. The runtime and npm cache stay in
`.runtime` and the dependencies in `node_modules`. No system-wide installation
or administrator access is required.

| Platform | Install | Start |
| --- | --- | --- |
| Windows (PowerShell or Command Prompt) | `.\install.cmd` | `.\.runtime\node-v22.24.0-win-x64\node.exe server.js` |
| Linux | `./install.sh` | `./.runtime/node-v22.24.0-linux-x64/bin/node server.js` |
| macOS (Apple silicon) | `./install.sh` | `./.runtime/node-v22.24.0-darwin-arm64/bin/node server.js` |

If npm is already on your PATH, run `npm start` from the MEGA folder after
installation. Both `npm start` and `npm test` automatically use the local runtime,
even when your system Node.js is older.

The installer prints the start command for your machine. On ARM64 Windows or
Linux, replace `x64` with `arm64`. On Intel Macs, replace `arm64` with `x64`.
Windows uses PowerShell. Linux and macOS use curl, tar and sha256sum or shasum.

Open http://127.0.0.1:3030 in a browser. On first use, choose your own copy of
the Moscow burial registry (.xlsx or .json) and click **Импортировать**. Keep the terminal
open. To stop, press Ctrl+C. For subsequent launches repeat only the start command.

If you already have Node.js and npm installed, you can also use `npm ci` and
`npm start`. This route installs Node.js as an optional dependency for SQLite
support on older hosts.

Import and search run offline. The server binds to the loopback interface.
Keep your registry outside the repository. Share the tracked source files
only. Run `npm test` to check search behavior with synthetic inscriptions.

## Registry formats

**JSON** (up to 4 GiB). Extract the .json file first if you downloaded a ZIP.
MEGA reads the array of plots incrementally in Windows-1251 or UTF-8. The
17 October 2025 export (`data-64023-2025-10-17.json`) uses `PlaceNumber`,
`Cemetery`, `global_id`, an array of `Inscription` objects and `geoData` geometry.
The importer skips plots without searchable inscriptions and uses the same
date and duplicate handling as the workbook importer. Allow 4 GB of free disk
space to import the October 2025 file. Its SQLite database takes about 2 GiB.

**XLSX** (up to 512 MiB).

Tested with the 19 March 2024 edition of «Реестр мест (участков) захоронений
на городских кладбищах города Москвы». Each sheet needs the first-row headers
`PlaceNumber`, `Cemetery`, `Inscription` and `global_id`. The second row of Russian
column descriptions is skipped. Allow about 2 GB free for the temporary workbook,
index build and database replacement. The tested database takes about 652 MiB.

**Заменить базу** builds a separate database before replacing the current one.
The app deletes the temporary upload after processing. To clear the local data,
stop the server and delete the project's `.local` directory.

## Search

Use **Как искать** for examples. The controls follow the
[public burial search form](https://epoisk.ru/burmsk/). The local matcher uses
word prefixes, common surname endings, initials and patterns. The site's internal
matching rules are unavailable, so results can differ.

Each result represents a plot with at least one indexed inscription. Both sets
of search criteria must match distinct entries on the same plot when filled.
Dates use the first and second comma-separated fields after the name for birth
and death. Repeated entries with the same normalized name and birth date are
merged when the death dates agree or one is missing. Free-text notes can appear
as names. Expand **Сведения об участке** to check the original text.
