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
stop the server and delete `.local/registry.sqlite`. Deleting the entire
`.local` directory also clears the saved map keys and name order.

## Search

Open **Карта участков** to see the selected plot in orange and nearby plots in
blue. Select a boundary to view the plot number and indexed inscriptions. Zoom
in to see individual outlines. **К выбранному участку** returns to the original
result. **Границы участков** switches the overlay on and off.

This layer uses the local registry. Older databases show the indexed plots.
Reimport the workbook or JSON to include plots with boundaries but no searchable
inscriptions. These additional plots appear only on the map. Opening the map
requests background tiles for the visible area from the selected provider.
The outlines and inscriptions remain available offline.

Use the radio buttons beside **Границы участков** to switch backgrounds while
keeping the same plot, zoom and boundaries.

- **OpenStreetMap** is the default and works without a key.
- **Google Maps** uses satellite imagery. Enable the
  [Map Tiles API](https://developers.google.com/maps/documentation/tile/get-api-key)
  on a Google Cloud project with billing enabled.
- **Яндекс Карты** uses the street map from the
  [Yandex Tiles API](https://yandex.ru/maps-api/docs/tiles-api/quickstart.html).

For Google or Yandex, select the provider, enter your own browser API key and
click **Сохранить и применить**. MEGA stores the key in plain text in
`.local/config.yaml` and retrieves it when you select that provider. Use
**Удалить ключ** to remove the selected provider's saved key. Restrict keys to their
respective APIs and the app origin (by default `http://127.0.0.1:3030`).

The **G**, **Y**, **O**, **E** links open Google Maps, Yandex Maps,
OpenStreetMap and E-poisk in separate tabs. They work without API keys.

## Name order

The selector above each name field controls both search rows, results, copied
text and map popups. Select either **Имя Отчество Фамилия** (default), for
example `Иван Петрович Сидоров`, or **Фамилия Имя Отчество**, for example
`Сидоров Иван Петрович`. You can leave off the patronymic in either case.
MEGA saves this choice in `.local/config.yaml` as `nameOrder: iof` or
`nameOrder: fio`. Existing `ifo` preferences migrate to `iof` on startup.
In either order, one word searches surnames. Choose **Без фамилии** to search
by given name or patronymic. The plot details preserve the original inscription.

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
