# syntax=docker/dockerfile:1
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build && mkdir /data

# The x64 runtime of Bun 1.4 and newer needs SSE4.2, but no AVX2, and is the same as its "baseline" build.
# glibc only: the executable contains the Bun runtime, the server, client assets and migrations.
FROM gcr.io/distroless/base-debian13:nonroot
COPY --from=build /app/dist/metka /usr/local/bin/metka
# A new named volume inherits this ownership, so the non-root user can write to it.
COPY --from=build --chown=nonroot:nonroot /data /data
ENV METKA_DATA_DIR=/data PORT=3000
WORKDIR /data
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/usr/local/bin/metka", "healthcheck"]
ENTRYPOINT ["/usr/local/bin/metka"]
