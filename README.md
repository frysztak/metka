# Metka

A self-hosted label maker for thermal printers. It runs as a single container or a single executable, keeps everything in one SQLite file and prints from the browser over Bluetooth or USB.

## Run with Docker

```sh
docker compose up -d --build
```

Open http://localhost:3000. Labels are stored in the `metka-data` volume.

Or run a published image (x64 only) without building it:

```sh
docker run -d --name metka --restart unless-stopped -p 3000:3000 -v metka-data:/data ghcr.io/frysztak/metka:latest
```

`latest` is the newest release, `1.2.3` a certain one, and `dev` the current state of `main`. Pushing a tag such as `v1.2.3` publishes a release.

If Compose says that it requires a newer buildx, update the buildx plugin of Docker, or build the image without Compose: `docker build -t metka . && docker compose up -d`.

To store them in a directory of the host instead, replace the volume by a bind mount such as `./data:/data`. Metka runs as uid and gid 65532 in the container and must be able to write there:

```sh
mkdir -p data && sudo chown -R 65532:65532 data
```

Do the same after copying or restoring files there as root. Metka does not start with a database that it cannot write.

The container health check turns "unhealthy" if Metka has failed to write to the database, for example because the disk is full, and "healthy" again once writing works and at least 64 MiB are free.

On x64, the image needs a processor with SSE4.2: Intel Nehalem, AMD Bulldozer or anything newer. AVX2 is not needed.

## HTTPS

Browsers allow Bluetooth, USB and installing the app only on `http://localhost` or over HTTPS. To use Metka from another device, do one of the following:

- put it behind a reverse proxy that terminates HTTPS (Caddy, Traefik, nginx), or
- set `TLS_CERT_FILE` and `TLS_KEY_FILE`; Metka then serves HTTPS itself. `compose.yaml` has an example. The certificate must be trusted by the device, and the key must not have a passphrase.

If a file is missing, unreadable or does not fit the other one, Metka says which and does not start.

## Host names and reverse proxies

Metka has no accounts, so it makes sure that other web pages cannot use it through your browser. It answers only requests for these host names:

- `localhost`, IP addresses and names without a dot, such as `metka` or `nas`
- names that end in `.local`, `.lan`, `.home.arpa`, `.internal` or `.localhost`
- names listed in `METKA_ALLOWED_HOSTS`

For any other name, for example `labels.example.com`, set the variable; otherwise you get a page that says "403 Forbidden":

```sh
METKA_ALLOWED_HOSTS=labels.example.com           # several are separated by commas
METKA_ALLOWED_HOSTS=.example.com                 # example.com and every name below it
METKA_ALLOWED_HOSTS=*                            # any host: turns this protection off
```

If you used Metka under such a name before, the installed app may only say that the server cannot be reached. The log of the server names rejected hosts.

Behind a reverse proxy:

- What counts is the `Host` header that reaches Metka. `X-Forwarded-Host` is ignored, because anyone can send it.
- The proxy must pass on the original `Host`. Otherwise pages load, but nothing can be saved, because the origin of the request does not match. Caddy and Traefik do this by default. nginx needs two settings; the second one allows labels with pictures:

  ```nginx
  location / {
    proxy_pass http://metka:3000;
    proxy_set_header Host $http_host;
    client_max_body_size 64m;
  }
  ```

A request may have at most 64 MiB.

The API accepts changes only as `application/json` and only from its own pages, or from programs that are no browsers. Pages of other sites cannot show Metka in a frame.

Metka has no user accounts. Do not expose it to the internet without access control in front of it.

## Printers and browsers

There are drivers for these printers. **Only the M220 has been tried on a real printer so far, over USB**, so expect to adjust settings.

| Printer                                      | Connection     | Notes                                                            |
| -------------------------------------------- | -------------- | ---------------------------------------------------------------- |
| Phomemo M110 (M110S), M120, M220, M221, M421 | Bluetooth, USB | Head width of the M421 is a guess                                |
| Phomemo M220 (alternative commands)          | Bluetooth      | For an M220 that does not react to the normal ones               |
| Phomemo M02, M02S, M02 Pro, T02              | Bluetooth, USB | Head width of the M02S is assumed                                |
| Phomemo D30                                  | Bluetooth      | Density and maximum tape width are unverified                    |
| ESC/POS printer                              | Bluetooth, USB | Generic; set the width and resolution of the print head yourself |

Only the commands of the M110 to M421 family have been compared byte for byte with a reference, the filter of [phomemo-tools](https://github.com/vivier/phomemo-tools). Details: [What is confirmed](src/lib/printing/README.md#what-is-confirmed).

- **Chrome or Edge** can print directly, over Web Bluetooth or WebUSB, on `http://localhost` or over HTTPS.
- **Chrome on Linux** may hide Bluetooth: enable `chrome://flags/#enable-experimental-web-platform-features` and restart the browser. USB may need a udev rule or `sudo rmmod usblp`; Metka says so if access fails.
- **Firefox and Safari** support neither. Add a "System printer" there: it opens the print dialog of the browser, for any printer that is set up on the device. Choose the paper size of the roll, no margins and 100% scale; density and speed are set in that dialog, too.
- **Without a printer**, choose "Add a virtual one for testing" under Printers > Add printer. Its labels appear on the Printers page, and it can simulate an empty roll, an open cover or a lost connection.

## First print on a new printer

1. Add the printer on the Printers page. Over USB, Metka asks the printer for its model. Over Bluetooth most report only a serial number, so Metka may ask you. Then choose the label roll in the printer's settings.
2. Choose "Print test label". It prints a ruler over the print head. Under "Position of the roll", the settings say which numbers mean Left, Centre or Right; correct a small offset with "Shift". For the M220, which holds the roll at the right, this is under "Advanced" and should not need a change.
3. Print one label before you print many. Owners of an M220 report blank labels beyond a length of 100 mm.
4. Adjust "Print density". The scale is 1 to 10, starting at 4 for the M220 and at 6 for the other M110 to M421 models and the D30. The alternative M220 commands use 1 to 8, starting at 6. The M02 models, the T02 and ESC/POS printers have no such setting.
5. If an M220 prints nothing or garbage over Bluetooth, set "Model" to "Phomemo M220 (alternative commands)". Changing the model resets density, speed and position.
6. If Bluetooth still prints nothing, try USB. The D30 and the alternative M220 commands work only over Bluetooth.

Under "Advanced" in the printer's settings:

- "Pause after a packet (ms)": try 30 to 40 if rows come out shifted or parts are missing over Bluetooth. The other setting for this is "Bluetooth packet (bytes)".
- "Pause between copies (ms)": make it longer if only the first of several labels comes out right.
- "Ignore cover and label reports": turn it on if printing pauses although the cover is closed and labels are loaded. The readout of battery, labels and cover is unverified, so do not rely on it.

## After an interrupted label

If the connection drops in the middle of a label, the printer may still be waiting for the rest of the image. Metka therefore fills it up with blank data before the next print, or when you choose "Complete it now" on the Printers page. Depending on the printer, this costs up to one blank label. If you then continue with "Reconnect and print", the interrupted label is printed again from its beginning; if it was nearly finished, it may come out twice.

This is based on an assumption about the printers, not on tests. If an extra label comes out, or none at all, when you print again, turn off "Complete interrupted labels" under "Advanced". See [the details for each printer](src/lib/printing/README.md#after-an-interrupted-label).

## Without the server, and saving

Labels are saved on the server shortly after each change. A browser that has opened Metka before, on `http://localhost` or over HTTPS, can also start it while the server is away.

What works then:

- viewing and exporting labels that this browser has loaded before
- opening such a label. A notice says that the server has not confirmed yet that this is the newest version. Once it answers, a newer version replaces yours if you have changed nothing.
- editing. **Keep the page open**: changes exist only there until the server is back, and are then saved by themselves.
- printing to a printer that is already added. The time of the last print is not recorded.

These need the server: creating, renaming, moving and deleting labels, adding printers, changing their settings, backups and imports.

If the label was also changed in another tab or on another device, Metka shows both versions and asks which one to keep. If it was deleted there, you can save yours as a new label.

"The server cannot save anything right now" means that Metka runs but cannot write its database. Check the disk space and the file permissions of the data directory. Open editors save what is waiting as soon as writing works again.

## Run locally

Needs [Bun](https://bun.com) 1.4.5 or newer.

```sh
bun install
bun run dev      # development server on http://localhost:3000

bun run build    # builds the standalone executable dist/metka
bun run start
```

## Configuration

| Variable                        | Default                      | Meaning                                                                |
| ------------------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| `METKA_DATA_DIR`                | `./data` (`/data` in Docker) | Directory of the database                                              |
| `METKA_ALLOWED_HOSTS`           | unset                        | Additional host names, see above                                       |
| `PORT`                          | `3000`                       | Port of the production server; the development server always uses 3000 |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | unset                        | PEM files; set both to serve HTTPS                                     |

## Backups

Settings > Export all saves labels, folders, sizes and settings to one `.json` file of any size. Importing it adds what is missing and never overwrites anything, so an import that was interrupted can simply be repeated. A label that differs from the one in the backup is added a second time. Printers are not part of a backup.

## Upgrading

A new version upgrades the database when it starts. Before that, stop Metka and copy the data directory, or at least export a backup in the settings.

Over HTTPS and on `localhost`, browsers may keep showing the old version until you choose "Reload" in the message "A new version of Metka is ready".

Downgrading is not supported. A version that finds a database upgraded by a newer one does not start and leaves the database as it is; start the newer version again, or restore the copy from before the upgrade.

## Limits and known gaps

- No accounts and no authentication. Everybody who can reach Metka can change and delete everything.
- Only the Phomemo M220 has been verified on a real printer, over USB.
- The image has not been built or tested for arm64.
- Safari and Firefox have not been tested.
- Processors without AVX2 should work, but have not been tested.
