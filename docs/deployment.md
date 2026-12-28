# Release and Production Deployment

Central production deploys from tested container images, not from source code on the server.

## Release flow

CI in `.github/workflows/ci.yml` owns release creation:

1. Pull requests run validation and build disposable GHCR images tagged `pr-<number>-<sha12>`.
2. Pushes to `main` run validation, build GHCR images tagged `sha-<sha12>`, and smoke-test that exact image set with the production Compose file.
3. Git tags matching `v*.*.*` also run validation, build `sha-<sha12>` images, and smoke-test the image set.
4. After smoke tests pass on a tag push, CI publishes version tags from the tested SHA images.
5. Exact stable tags such as `v1.2.3` also move the `stable` tag.
6. Prerelease tags such as `v1.3.0-rc.1` publish only that version tag and do not move `stable`.
7. Tag releases package a deploy bundle artifact containing:
   - `docker-compose.prod.yml`
   - `central-update`
   - `central-backup`, `central-backup.service`, and `central-backup.timer`
   - `.env.prod.example`

The release tag must point at a commit reachable from `main`; CI rejects release tags outside `main`.

## Images

Production Compose pulls these images from GHCR:

- `ghcr.io/themattcode/central/app-cockpit:${CENTRAL_VERSION}`
- `ghcr.io/themattcode/central/service-backend:${CENTRAL_VERSION}`
- `ghcr.io/themattcode/central/i12e-postgres:${CENTRAL_VERSION}`
- `ghcr.io/themattcode/central/i12e-gateway:${CENTRAL_VERSION}`

`CENTRAL_VERSION` defaults to `stable`. Use exact release tags for pinned deployments and rollbacks.

## Create a release

From a clean `main` commit:

```bash
git tag v1.2.3
git push origin v1.2.3
```

Then wait for CI to pass. The tag push publishes the versioned image set, updates `stable` for exact stable SemVer tags, and uploads the deploy bundle artifact.

For a prerelease:

```bash
git tag v1.3.0-rc.1
git push origin v1.3.0-rc.1
```

Deploy prereleases by exact version. `stable` remains unchanged.

## Server setup

Install Docker and Tailscale on the production host. Tailscale is host-managed; the Compose stack binds the gateway to `127.0.0.1:4000` by default so Tailscale Serve can expose it over the tailnet.

Unpack the deploy bundle on the server, then create the environment file once:

```bash
cp .env.prod.example .env.prod
```

Set production values in `.env.prod`:

- `POSTGRES_PASSWORD`
- `BACKEND_DATABASE_URL`
- `BACKEND_CORS_ALLOW_ORIGIN`
- `CENTRAL_ORIGIN`
- optional `CENTRAL_VERSION`
- optional `BACKEND_SENTRY_DSN` and `COCKPIT_SENTRY_DSN` (see [error monitoring](./service-catalog.md#error-monitoring))
- optional `SENTRY_AUTH_TOKEN` to record deploys in Sentry

If GHCR packages are private, log in on the host:

```bash
docker login ghcr.io
```

Expose the gateway over the tailnet:

```bash
tailscale serve --bg http://127.0.0.1:4000
```

Containers need a nameserver in the host's `/etc/resolv.conf`. If the host uses `systemd-resolved` and that file lists none, container DNS fails and the backend cannot reach Open-Meteo. Link the file to the resolver, then restart the stack:

```bash
sudo ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf
```

## Deploy or update

Run from the unpacked deploy bundle:

```bash
./central-update
```

The script prompts for a version and defaults to `stable`.

Deploy an exact version:

```bash
./central-update v1.2.3
```

Deploy a prerelease:

```bash
./central-update v1.3.0-rc.1
```

Major version jumps require explicit approval:

```bash
./central-update v2.0.0 --allow-major
```

The update script:

1. pulls the selected image set,
2. writes `CENTRAL_VERSION` to `.env.prod`, so a failed pull keeps the previous version recorded,
3. starts PostgreSQL and waits for health,
4. creates a PostgreSQL backup unless `--skip-backup` is passed, and stops if the backup fails,
5. runs migrations,
6. starts `service-backend`, `app-cockpit`, and `i12e-gateway`,
7. checks gateway and backend health,
8. records a Sentry deploy for `central-backend` and `central-cockpit` on each image's own release when
   `SENTRY_AUTH_TOKEN` is set (named after the version only when it is a pinned `vX.Y.Z` tag),
9. prints Compose status.

Backups are written to `backups/central-<timestamp>.dump` next to the deploy bundle unless `BACKUP_DIR` overrides it, and are not deleted automatically. Use `--skip-backup` only when an external backup already exists.

## Daily backups

`central-backup` writes `backups/central-daily-<timestamp>.dump` and deletes daily dumps older than 14 days (`BACKUP_KEEP_DAYS`). The systemd units expect the bundle in `/opt/central`. Install them once, after the first deploy, as the user that runs Docker:

```bash
sudo loginctl enable-linger "$USER"
mkdir -p ~/.config/systemd/user
cp central-backup.service central-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now central-backup.timer
```

The timer runs at 03:00 server time. Check it with `systemctl --user list-timers` and `journalctl --user -u central-backup`.

The dumps are on the same disk as the database, so they do not protect against losing the host. To restore a dump, stop the services that use the database first:

```bash
docker compose --env-file .env.prod --file docker-compose.prod.yml stop service-backend app-cockpit
docker compose --env-file .env.prod --file docker-compose.prod.yml exec -T i12e-postgres \
  pg_restore -U central -d central --clean --if-exists --exit-on-error < backups/<file>.dump
docker compose --env-file .env.prod --file docker-compose.prod.yml up --detach --wait service-backend app-cockpit
```

## Rollback

Rollback by deploying an older exact release tag:

```bash
./central-update v1.2.2
```

Database rollback is not automatic. If migrations are not backward-compatible, restore from a backup before starting the older version.

## Inspect production

Use the same env and Compose file as the update script:

```bash
docker compose --env-file .env.prod --file docker-compose.prod.yml ps
docker compose --env-file .env.prod --file docker-compose.prod.yml logs
```

Stop the stack:

```bash
docker compose --env-file .env.prod --file docker-compose.prod.yml down
```
