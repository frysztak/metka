# Metka

A self-hosted label maker for thermal printers. It runs as a single container or a single executable, keeps everything in one SQLite file and prints from the browser over Bluetooth or USB.

## Run with Docker

```sh
docker compose up -d --build
```

Open http://localhost:3000. Labels are stored in the `metka-data` volume.

If Compose says that it requires a newer buildx, update the buildx plugin of Docker, or build the image without Compose: `docker build -t metka . && docker compose up -d`.

To store them in a directory of the host instead, replace the volume by a bind mount such as `./data:/data`. Metka runs as uid and gid 65532 in the container and must be able to write there:

```sh
mkdir -p data && sudo chown -R 65532:65532 data
```

Do the same after copying or restoring files there as root. Metka does not start with a database that it cannot write.

The container health check turns "unhealthy" if Metka has failed to write to the database, for example because the disk is full, and "healthy" again once writing works.

On x64, the image needs a processor with SSE4.2: Intel Nehalem, AMD Bulldozer or anything newer. AVX2 is not needed.

## HTTPS

Browsers allow Bluetooth, USB and installing the app only on `http://localhost` or over HTTPS. To use Metka from another device, do one of the following:

- put it behind a reverse proxy that terminates HTTPS (Caddy, Traefik, nginx), or
- set `TLS_CERT_FILE` and `TLS_KEY_FILE`; Metka then serves HTTPS itself. `compose.yaml` has an example. The certificate must be trusted by the device.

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

If you used Metka under such a name before, the installed app may only say that the server cannot be reached. The log of the server names each rejected host.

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

The API accepts changes only as `application/json` and only from its own pages, or from programs that are no browsers. Pages of other sites cannot show Metka in a frame.

Metka has no user accounts. Do not expose it to the internet without access control in front of it.

## Run locally

Needs [Bun](https://bun.com) 1.4.5 or newer.

```sh
bun install
bun run dev      # development server on http://localhost:3000

bun run build    # builds the standalone executable dist/metka
bun run start
```

## Configuration

| Variable                        | Default                      | Meaning                            |
| ------------------------------- | ---------------------------- | ---------------------------------- |
| `METKA_DATA_DIR`                | `./data` (`/data` in Docker) | Directory of the database          |
| `METKA_ALLOWED_HOSTS`           | unset                        | Additional host names, see above   |
| `PORT`                          | `3000`                       | Port of the production server      |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | unset                        | PEM files; set both to serve HTTPS |

## Backups

Settings > Export all saves labels, folders, sizes and settings to one `.json` file of any size. Importing it adds what is missing and never overwrites anything, so an import that was interrupted can simply be repeated. Printers are not part of a backup.

## Upgrading

A new version upgrades the database when it starts. Before that, stop Metka and copy the data directory, or at least export a backup in the settings.

Downgrading is not supported. A version that finds a database of a newer one does not start and leaves the database as it is; start the newer version again, or restore the copy from before the upgrade.
