# Blinko Plus releases

## Personal release

In **Actions → Personal release - ARM64 and Android**, select **Run workflow** on **main**. Leave **publish** enabled for normal use. Prechecks run before the ARM64 image and signed Android APK build in parallel. Publication requires both builds to succeed.

- Download the APK or the offline Docker ZIP from **Releases**. Extract the ZIP and run `docker load -i blinko-arm64.tar` for a local image.
- Pull the current personal image with `docker pull ghcr.io/daniel-os01/blinko-plus:personal`. Pin a version with a tag such as `2.9.3-arm64`.
- Leave **version** blank for the next patch above the highest numeric tag or package version. Personal tags use the form `personal-2.9.3` to keep desktop triggers separate. Existing release tags are protected.
- Disable **publish** for Actions artifacts only. To publish a successful personal build later, provide its **previous_run** ID and exact **version** while both artifacts remain available. The Docker artifact expires after seven days.

Personal releases use the workflow token and leave Docker Hub, multi-platform tags, desktop builds and live deployments alone. The full release workflows remain available separately.

## Docker storage and upgrades

**Existing installations** — Before any recreation or `docker compose down`, back up PostgreSQL and `/app/.blinko` separately and verify both backups. Record the Compose project name and current mounts. For each container, use this read-only command with its actual name.

```sh
docker inspect --format '{{range .Mounts}}{{println .Destination .Type .Name .Source}}{{end}}' CONTAINER
```

Keep the original project name, bind paths and volume names. For a pre-existing Docker volume, including an anonymous one, use its exact name with `external: true` and `name:` in the corresponding top-level volume declaration. If files are inside a container, or the storage identity is uncertain, stop and plan a separate migration before replacing anything. A new volume can hide existing data. These defaults do not migrate data. Avoid `down -v` and volume pruning.

**New installations** — Choose one method and keep using it.

- `docker-compose.yml` uses project-scoped `postgres_data` for PostgreSQL 14 at `/var/lib/postgresql/data` and `blinko_data` for files at `/app/.blinko`.
- `docker-compose.prod.yml` uses `blinko_data` and requires an external PostgreSQL database. Supply the full connection URI as `DATABASE_URL` in the environment or a private, untracked Compose environment file before running the commands below. Use `config --quiet` to validate without printing credentials.
- `install.sh` uses `blinko-postgres-data` and `blinko-data`. Run the downloaded script with Bash to choose a local directory for files instead. An existing PostgreSQL container is left alone. Use `update.sh` only for the script installation with its original network and database settings. It reuses the file volume by name or the bind directory by path.

## Use GitHub Packages in Docker Compose

Production Compose defaults to `daniel3252/blinko-plus:latest` on Docker Hub. To use the [GitHub package](https://github.com/Daniel-OS01?tab=packages&repo_name=blinko-plus), add these lines to the Compose project's `.env` after the image has been published.

```dotenv
BLINKO_IMAGE=ghcr.io/daniel-os01/blinko-plus
BLINKO_TAG=latest
```

Use a published numeric tag such as `2.8.9` to pin a version, or `stable` after promotion. Remove both overrides to return to the Docker Hub default. The development Compose file still builds locally.

```sh
docker compose -f docker-compose.prod.yml config --images
docker compose -f docker-compose.prod.yml pull blinko-website
docker compose -f docker-compose.prod.yml up -d blinko-website
```

New GitHub packages default to private. For private pulls, use `docker login ghcr.io` with a GitHub username and a classic personal access token with `read:packages` and package access. Public images allow anonymous pulls. See [GitHub's Container Registry guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry).

## First Docker release

Run workflows from `main`. Choose `dockerhub` (manual default), `ghcr` (GitHub Packages), or `both`. Docker Hub uses the **main** environment secrets `DOCKER_USERNAME` and `DOCKER_PASSWORD` with write access to [daniel3252/blinko-plus](https://hub.docker.com/r/daniel3252/blinko-plus). GHCR uses the workflow's built-in GitHub token with package write access. An existing package must grant the repository access.

1. Run **Docker build** with preview publishing off to build both Linux architectures without pushing. Enable preview publishing only to test a `preview-<short SHA>` image.
2. Run **Publish Blinko Plus container images**. Select **current** for the package version or **minor** for the next patch. Check **set_latest** to update `latest`.
3. The workflow publishes a versioned image, checks for amd64 and arm64 in each selected registry, then records the Git tag. **trigger_app_release** optionally starts an app draft from the same commit.
4. To promote a tested version later, run **Mark Docker image stable** once per desired registry. This updates `stable` without rebuilding.

Manually publishing a regular GitHub release outside the personal workflow targets both registries and updates `latest`. GitHub prereleases with numeric tags such as v2.9.0 only get a version tag. Tags with suffixes such as 2.9.0-rc.1 are rejected.

## Troubleshoot Docker Hub sign-in

In **Settings → Environments → main → Environment secrets**, set `DOCKER_USERNAME` to your Docker ID and `DOCKER_PASSWORD` to a [Docker Hub personal access token](https://docs.docker.com/security/access-tokens/) with Read & Write access. Keep the token out of Compose and GitHub Variables.

- **Missing or blank** means the job did not receive a usable value. Check the exact secret name. The environment secret overrides a repository secret of the same name. Start a new workflow run after saving.
- **Unauthorized at login** means you should check the Docker ID, token owner, expiration and revocation status.
- **Denied during push** means you should check token write permissions and the account's access to `daniel3252/blinko-plus`.

Choose `ghcr` for GitHub Packages alone. This skips Docker Hub credentials entirely.

## Choosing a version

| Level | Starting at 2.2.2 |
| --- | --- |
| current | 2.2.2 |
| minor | 2.2.3 |
| small | 2.3.0 |
| major | 2.10.0 |
| version | 3.0.0 |

**major** advances the middle number to the next multiple of ten, including 2.10.0 to 2.20.0. Bumps start from the highest numeric Git tag or root package version, whichever is higher. **current** uses the package version. Builds stamp their own workspace and leave the branch unchanged.

For a retry, enter an explicit version such as `2.8.9` or `v2.8.9`. This overrides the level. Existing tags pin the build to their commit. A missing tag is fetched when available. Otherwise the build uses the supplied dispatch commit or the checked-out commit. Conflicting commits fail without moving a tag. Test builds always use the selected checkout.

## App and optional jobs

- **App Release** defaults to a Windows and Linux draft. To add macOS, run **macos** against the same tag before publishing. It queues independently so a shortage of Apple runners cannot block the default build. **all** explicitly waits for every requested platform, including macOS. Use **is-test** for artifacts only. **Windows Test Build** produces a standalone executable. Neither test mode publishes a release.
- Set `UPLOAD_KEYSTORE` (base64 of the existing Android upload keystore) and `UPLOAD_KEYSTORE_PASSWORD` in **Settings → Environments → main → Environment secrets**. Set the environment variable `UPLOAD_KEY_ALIAS` if the alias differs from `upload`. With missing secrets, **all** warns and continues with desktop only. **android** fails before building. Invalid credentials still fail signing. Flatpak is optional with desktop builds.
- Desktop updater signing is off by default. To sign, set the repository variable `TAURI_SIGNING_PUBLIC_KEY` and main environment secrets `TAURI_SIGNING_PRIVATE_KEY` and, if needed, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Stamped builds disable in-app update checks because the draft workflow does not generate an updater feed.
- Telegram tests default to a dry run. Translation runs only for new human-authored issues and discussions when the repository variable `ENABLE_TRANSLATOR` is `true`.
