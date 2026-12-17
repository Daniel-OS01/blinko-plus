# Blinko Plus upstream review, 2026-12-17

Compared local bdb1f83e to [upstream main](https://github.com/blinkospace/blinko/commit/328ab1074eaffe9aac2ce54b48f05b5cf53f4820). The two later origin/main commits only change version metadata and were left outside this work.

## Coverage

GitHub returned 808 accessible forks (810 reported by the repository counter), 44 open PRs and 405 open issues. Screening used paginated metadata, PR titles and change sizes, issue titles and body text, and fork tip ancestry. Detailed code review focused on shortlisted items. Seven forks exposed releases. Two had a most recently created release published after [upstream 1.8.9](https://github.com/blinkospace/blinko/releases/tag/1.8.9). Publication date is the comparison criterion because forks use different version schemes. The Android release from [lyizhuo](https://github.com/lyizhuo/blinko/releases/tag/android-1.8.10) needs native keyboard and safe-area testing.

## Ranked changes

| Rank | Change and source | Impact | Effort | Risk |
| --- | --- | --- | --- | --- |
| 1 | [pattoneirc](https://github.com/pattoneirc/blinko/commit/3e5169286b32946e923425ffa7309b39b01446d0) advances All Notes through filtered pages and stops after the last page | High | Small | Low |
| 2 | [agresja #1255](https://github.com/blinkospace/blinko/pull/1255) unmounts idle animated dots, also in the patch fork | High | Small | Low |
| 3 | [cycsmail #1228](https://github.com/blinkospace/blinko/pull/1228) allows fullscreen source and split view to scroll | High | Small | Low |
| 4 | [#1241](https://github.com/blinkospace/blinko/issues/1241) keeps reference dialogs above fullscreen editors | High | Small | Medium |
| 5 | [Aniketchavan7 #1290](https://github.com/blinkospace/blinko/pull/1290) includes each active retrieved note once in chat. Other vector consumers retain existing visibility | High | Small | Low |
| 6 | [jay23606 #1293](https://github.com/blinkospace/blinko/pull/1293) uses the backend endpoint for reopened desktop shares | High | Small | Low |
| 7 | [#1262](https://github.com/blinkospace/blinko/issues/1262) removes duplicate gallery images. Inspired by [luoliguang](https://github.com/luoliguang/blinko/commit/b5a1c05d63dab6f8695828956e8676bd8f63ce3d), matches rendered image paths only. Ordinary links, code samples and other files stay available | Medium | Small | Low |
| 8 | [pattoneirc](https://github.com/pattoneirc/blinko/releases/tag/v1.8.9-patch1) closes the mobile drawer for leaf tags while keeping branches accessible | Medium | Small | Low |
| 9 | [#476](https://github.com/blinkospace/blinko/issues/476) shows branch carets on touch screens and mirrors them in RTL | Medium | Small | Low |
| 10 | [#1124](https://github.com/blinkospace/blinko/issues/1124) repairs Spanish and Arabic provider placeholders. German already worked | Medium | Small | Low |
| 11 | [fei33fei #1266](https://github.com/blinkospace/blinko/pull/1266) probes the local Alpine service with wget instead of requiring curl | Medium | Small | Low |
| 12 | [fei33fei #1272](https://github.com/blinkospace/blinko/pull/1272) keeps shell scripts LF on Windows checkouts | Medium | Small | Low |

All six selected PRs had no unresolved review threads. Four showed successful checks. Security checks required action on #1290 and #1293. The changes were adapted locally. No PR was merged.

## Checks from repository root

- In app, bun run build:web passed including service worker generation.
- node app/tests/hebrew-rtl.mjs, node app/tests/loading.mjs, node app/tests/inline-attachments.mjs, node app/tests/provider-labels.mjs, node app/tests/tag-navigation.mjs and bun app/tests/all-notes-pagination.mjs passed. Run tag navigation after the build. The scroll and idle animation tests failed before their fixes. No CPU reduction was measured.
- bun run prisma:generate generated the missing client. In server, with DATABASE_URL set to postgresql://127.0.0.1:1/blinko_test, bun test __tests__/unit/lib passed 17 tests. bun test shared/lib/__tests__ passed 15 and bun test server/__tests__/security/file-urls.test.ts passed 9. Run separately because the file URL suite mocks the helper used by upload tests and a combined invocation failed on generateToken.
- node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2020 --moduleResolution bundler --module ESNext server/aiServer/ragContext.ts app/src/lib/blinkoEndpoint.ts passed. Full app checking previously exceeded 8 GB and was not repeated.
- docker compose -f docker-compose.prod.yml config --quiet, git diff --check and git ls-files --eol '*.sh' passed. The three working scripts were normalized after verifying byte equality to HEAD apart from line endings.
- Edge fixtures covered RTL and LTR at 375 and 1280 pixels, with simulated services and an isolated fullscreen wrapper. No live authenticated session, model, native device or running Docker engine was used.

## Follow-up

Prioritize [failed draft saves](https://github.com/blinkospace/blinko/pull/1281) with offline retry and duplicate-submission tests, then [resource folder operations](https://github.com/blinkospace/blinko/pull/1169) with disposable storage. Keep native permission changes, database volume changes and authentication policy changes separate. The intermittent drag-and-drop exception mentioned in #1241 remains unverified.
