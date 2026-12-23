# Metka

A self-hosted label maker for thermal printers. It runs as a single container or a single executable, keeps everything in one SQLite file and prints from the browser over Bluetooth or USB.

## Run with Docker

```sh
docker compose up -d --build
```

Open http://localhost:3000. Labels are stored in the `metka-data` volume.

## HTTPS

Browsers allow Bluetooth, USB and installing the app only on `http://localhost` or over HTTPS. To use Metka from another device, do one of the following:

- put it behind a reverse proxy that terminates HTTPS (Caddy, Traefik, nginx), or
- set `TLS_CERT_FILE` and `TLS_KEY_FILE`; Metka then serves HTTPS itself. `compose.yaml` has an example. The certificate must be trusted by the device.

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
| `PORT`                          | `3000`                       | Port of the production server      |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | unset                        | PEM files; set both to serve HTTPS |
