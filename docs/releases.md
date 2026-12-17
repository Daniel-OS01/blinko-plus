# Blinko Plus releases

Run workflows from `main` in GitHub Actions. The Docker jobs use the **main** GitHub environment and its `DOCKER_USERNAME` and `DOCKER_PASSWORD` secrets. The account needs write access to [daniel3252/blinko-plus](https://hub.docker.com/r/daniel3252/blinko-plus).

## First Docker release

1. Run **Docker build** with preview publishing off to build both Linux architectures without pushing. Enable preview publishing only to test a `preview-<short SHA>` image.
2. Run **Publish Blinko Plus to Docker Hub**. Select **current** for the package version or **minor** for the next patch. Check **set_latest** to make the image available to the included Compose files.
3. The workflow publishes a versioned image, checks for amd64 and arm64, then records the Git tag. **trigger_app_release** optionally starts an app draft from the same commit.
4. To promote a tested version later, run **Mark Docker image stable**. This updates `stable` without rebuilding. Publishing a regular GitHub release also builds Docker and updates `latest`. GitHub prereleases with numeric tags such as v2.9.0 only get a version tag. Tags with suffixes such as 2.9.0-rc.1 are rejected.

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

- **App Release** defaults to a desktop draft for Windows, macOS and Linux. Use **is-test** for artifacts only. **Windows Test Build** produces a standalone executable. Neither test mode publishes a release.
- Android requires a base64 `UPLOAD_KEYSTORE` and `UPLOAD_KEYSTORE_PASSWORD` in the main environment. Set `UPLOAD_KEY_ALIAS` if the alias differs from `upload`. Flatpak is optional with desktop builds.
- Desktop updater signing is off by default. To sign, set the repository variable `TAURI_SIGNING_PUBLIC_KEY` and main environment secrets `TAURI_SIGNING_PRIVATE_KEY` and, if needed, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Stamped builds disable in-app update checks because the draft workflow does not generate an updater feed.
- Telegram tests default to a dry run. Translation runs only for new human-authored issues and discussions when the repository variable `ENABLE_TRANSLATOR` is `true`.
