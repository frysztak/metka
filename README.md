# Metka

Self-hosted label maker for thermal printers. Design labels in the browser and
print them over Bluetooth or USB. Runs as a single container and stores
everything in one SQLite file.

Metka has no accounts: anyone who can reach it can change and delete
everything. Do not expose it to the internet without access control in front.

## Install

```yaml
services:
  metka:
    image: ghcr.io/frysztak/metka:dev
    restart: unless-stopped
    ports:
      - '3000:3000'
    volumes:
      - metka-data:/data
    # environment:
    #   METKA_ALLOWED_HOSTS: labels.example.com

volumes:
  metka-data:
```

```bash
docker compose up -d
```

Open http://localhost:3000.

Image tags: `dev` follows `main`; `latest` and `1.2.3` are published for `v*`
release tags. Images are x64 only and need a CPU with SSE4.2. To build from
source instead, clone the repository and run `docker compose up -d --build`.

To use a bind mount such as `./data:/data`, make it writable for the container
user first:

```bash
mkdir -p data && sudo chown -R 65532:65532 data
```

## Configuration

| Variable                        | Default                      | Meaning                                |
| ------------------------------- | ---------------------------- | -------------------------------------- |
| `METKA_DATA_DIR`                | `./data` (`/data` in Docker) | Database directory                     |
| `METKA_ALLOWED_HOSTS`           | unset                        | Additional host names, comma-separated |
| `PORT`                          | `3000`                       | Production server port                 |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | unset                        | PEM files; set both to serve HTTPS     |

### HTTPS

Browsers allow Bluetooth, USB and PWA installation only on `http://localhost`
or over HTTPS. To print from another device, put Metka behind a reverse proxy
that terminates TLS, or have it serve HTTPS itself:

```yaml
services:
  metka:
    environment:
      TLS_CERT_FILE: /certs/cert.pem
      TLS_KEY_FILE: /certs/key.pem
    volumes:
      - metka-data:/data
      - ./certs:/certs:ro
```

The files must be readable by uid 65532, the key must not have a passphrase,
and the device must trust the certificate.

### Host names and reverse proxies

As protection against DNS rebinding, Metka answers only to known host names and
returns 403 for the rest. Allowed by default: `localhost`, IP addresses, names
without a dot, and names ending in `.local`, `.lan`, `.home.arpa`, `.internal`
or `.localhost`. Add others with `METKA_ALLOWED_HOSTS`:

```dotenv
METKA_ALLOWED_HOSTS=labels.example.com
METKA_ALLOWED_HOSTS=.example.com  # example.com and all subdomains
METKA_ALLOWED_HOSTS=*             # disables the check
```

The proxy must pass on the original `Host` header, otherwise saving fails;
`X-Forwarded-Host` is ignored. Caddy and Traefik do this by default. nginx needs
it set, along with a larger body limit:

```nginx
location / {
  proxy_pass http://metka:3000;
  proxy_set_header Host $http_host;
  client_max_body_size 64m;
}
```

## Printers

| Printer                                      | Connection     |
| -------------------------------------------- | -------------- |
| Phomemo M110 (M110S), M120, M220, M221, M421 | Bluetooth, USB |
| Phomemo M02, M02S, M02 Pro, T02              | Bluetooth, USB |
| Phomemo D30                                  | Bluetooth      |
| Generic ESC/POS                              | Bluetooth, USB |

⚠ **Only the M220 over USB has been tested on real hardware.** The other drivers
are based on existing documentation and open-source projects; see
[what is confirmed](src/lib/printing/README.md#what-is-confirmed).

Direct printing needs Chrome or Edge. In other browsers, add a "System printer",
which uses the browser's print dialog. A virtual printer is available for trying
Metka without hardware.

On Linux, Chrome may need
`chrome://flags/#enable-experimental-web-platform-features` for Bluetooth. USB
may need a udev rule or `sudo rmmod usblp`.

### Troubleshooting

Print a test label first. It shows a ruler for checking the roll position. The
remaining options are in the printer's settings, mostly under "Advanced":

- **Label is offset**: adjust "Position of the roll" and "Shift".
- **Too light or too dark**: adjust "Print density", where the printer supports it.
- **M220 prints nothing or garbage over Bluetooth**: set the model to "Phomemo
  M220 (alternative commands)", or use USB.
- **Shifted or missing rows over Bluetooth**: set "Pause after a packet (ms)" to
  30–40.
- **Only the first of several copies is right**: increase "Pause between copies
  (ms)".
- **Printing pauses although the printer is ready**: turn on "Ignore cover and
  label reports".
- **Extra or missing label after a lost connection**: turn off "Complete
  interrupted labels"
  ([details](src/lib/printing/README.md#after-an-interrupted-label)).

## Offline

The app is an installable PWA. Without the server, you can still open, edit,
export and print labels that this browser has loaded before. Edits exist only in
the open page until the server is back, so keep it open. Everything else,
including creating and deleting labels, needs the server.

## Backups and upgrades

_Settings → Export all_ saves labels, folders, sizes and settings, but not
printers, to a JSON file. Importing it only adds what is missing. For a full
backup, stop Metka and copy the data directory.

The database is migrated at startup. Back it up before upgrading: downgrading is
not supported, and an older version refuses to open a newer database.

## Development

Needs [Bun](https://bun.com) 1.5.

```bash
bun install
bun run dev     # http://localhost:3000
bun run test
bun run build   # standalone executable: dist/metka
bun run start
```
