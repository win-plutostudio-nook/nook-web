# Deploy Nook Web

The browser app and [Nook Server](https://github.com/win-plutostudio-nook/nook-server) are versioned and built independently. Publish the app at the root of the **same private HTTPS origin** as the server. Requests go to `/api/v1/` on that origin. Personal data, authentication tokens and API keys do not belong in the build or in Vite environment variables.

## Build and verify

Use Node 24 and a Chromium installation supported by Playwright.

```sh
npm ci
npm test
npm run build
npm run test:ui
```

Set `CHROMIUM_PATH` to use an existing Chromium binary. Browser tests use fictional data and an isolated test service. For a clean static artifact with Docker, run the following command with a new output directory.

```sh
docker buildx build --output type=local,dest=dist .
```

## Web releases

Before publishing a new Web build, bump the version in both package files with `npm version patch --no-git-tag-version` (or specify a minor or major release). Build, test and publish Web, then pin that commit in Nook Server’s `web.revision`. Desktop and Server versions are independent.

Settings → This device shows the version of the running page. Check for updates contacts the paired server. A new version is offered once the service worker has cached the build. Applying it reloads the page without clearing local records. Opening the app or returning to it also checks for updates.

## Install

1. Copy the contents of the verified `dist` directory to the server's `NOOK_WEB_DIR`. Mount the directory read-only. Nook Server serves the app and its own API. If you use a separate web server, keep the API on the same origin and enforce the same authentication at the edge.
2. On upgrades copy the hashed assets and icons first, then replace `index.html` and `sw.js`. Keep the hostname stable for passkeys and offline edits. Never cache API responses at the proxy.
3. Check that anonymous API access is denied and that the manifest, icons and service worker load on an authorized network. Never expose the server's loopback port.
4. Open the site on a trusted device. For a phone, add it to the home screen and pair from the installed app. The browser tab and installed app may have separate cookie stores.
5. Compare the displayed device name and code. For the first permanent device use `docker exec nook-server node nook.mjs approve CODE admin` on the server. Manage later requests from Settings → Devices. A QR invitation starts a request. It never grants access by itself.

## AI

Chat uses the same [Nook AI Core](https://github.com/win-plutostudio-nook/nook-ai-core) as desktop. A paired editing device sends streaming requests through the server. Tools run against the device snapshot and local clock. Confirmed changes use the existing sync queue. The default is review before saving. Automatic creation still asks before a conversion that removes the source. Direct mode also applies edits and deletions.

Administrators choose services, models and allowed modules. Each device can narrow access. Chat access to repayments and meetings starts off. Explicit prompts, attachments and conversation history are sent as chat content. Chat attachments follow chat sync preferences. Old servers without the AI configuration endpoint support text chat only.

## Today

The saved brief supports Markdown headings, lists, emphasis and tables. Long briefs open as a formatted preview. Expand to read the rest and scroll wide tables horizontally. Viewing, expanding and collapsing a brief do not request a new generation.

## Local data

Personal devices store records and pending edits in IndexedDB. Wait for pending changes to reach the server before clearing website data. Temporary sessions use memory for records and expire after eight hours. Sign out explicitly on shared hardware. A local PIN only hides the screen. Device revocation cannot erase existing offline copies. Models and secrets belong to the server, where an administrator can configure Today and Web chat separately.

### Meetings

Paired devices can read and search meeting text from Nook Desktop 3.1 with the matching server. The browser requests meeting rows explicitly and does not edit them, capture audio, or request recordings.
