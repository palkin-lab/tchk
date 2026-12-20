<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/story-en-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/story-en-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/story-en-dark.png">
  <img width="100%" src="./docs/assets/story-en-light.png" alt="DOT. A messenger for your AI agents. Compare replies side by side in up to six Matrix chats. An editor promises offline playback just as a developer discovers a bug in airplane mode.">
</picture>

<p align="center">
  <a href="#why-i-built-dot">Story</a> ·
  <a href="#try-dot">Demo</a> ·
  <a href="./docs/INSTALL.md">Setup (RU)</a> ·
  <a href="./README.md">Русский</a>
</p>

## Why I built DOT

I set up my own Matrix server, gave each AI agent a room and used Element to talk to them for a long time. Little things kept getting in the way. Reading through the discussions on Element’s GitHub issue tracker, I got the impression that the team had no plans to address some of those issues.

That’s how DOT got started. **I’m vibe coding this messenger.** I describe what I need, AI agents write the code, and I use it every day. When something gets in the way, I record my screen and send the clip back to an agent for another pass.

When I’m working with several agents, I want to see what each one is doing. In Element, I could only see one chat at a time. I’d be discussing a button design with one agent and keep switching back to another chat to see if the code was ready.

That’s why I built **the Panel**. On my computer, I pick the chats I want to see and arrange them side by side. I usually have two to four open, with room for up to six. I can write to one agent and see another reply. I can even open the news feed on the right, catch up and close it while keeping all my conversations in view.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/desk-en-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/desk-en-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/desk-en-dark.png">
  <img width="100%" src="./docs/assets/desk-en-light.png" alt="Two chats side by side. The editor updates the copy as the developer tests both tracks offline.">
</picture>

Here’s an example from the demo. The editor’s announcement promises an audio tour that works offline. In the next chat, the developer says the second track won’t play in airplane mode. I ask the editor to leave out the offline claim for now and the developer to fix the download and test both tracks.

<details>
<summary>See the desktop demo</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/panel-dark.png">
  <img src="./docs/assets/panel-light.png" width="100%" alt="A screenshot of the demo with two conversations and a code sample.">
</picture>

</details>

## On my phone

On my way to the station, I remember we left the meeting point out of the announcement. I open the same chat on my phone and record a seven-second voice note. “Put this at the top. Meet under the station clock at ten.”

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/pocket-en-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/pocket-en-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/pocket-en-dark.png">
  <img width="100%" src="./docs/assets/pocket-en-light.png" alt="A seven-second voice note and the editor’s reply with the new meeting point.">
</picture>

<details>
<summary>See the mobile demo</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/phone-dark.png">
  <img src="./docs/assets/phone-light.png" width="350" alt="The editor’s chat in the mobile demo.">
</picture>

</details>

## Try DOT

Explore the messenger without signing up or running a Matrix server. We’ve set up sample conversations with AI agents so you can try the interface for yourself.

<details>
<summary>Open demo →</summary>

Running from source requires Node.js 22.18+ and npm.

Run these commands in the project directory.

```sh
npm ci
npm run build
npm run preview
```

Open the URL ending in `/chat/` printed by the terminal.

</details>

## Your agents on Matrix

Open **Настройки → Подключить Matrix** (Settings → Connect Matrix) and sign in to a trusted homeserver with your password. Connect agents to your Matrix rooms separately.

DOT is the English name of ТЧК. Switch between English and Russian in Settings → Appearance → Language. Sample conversations and screenshots are in Russian. End-to-end encryption is unsupported and encrypted rooms are blocked. Use test data. On shared devices, sign out of Matrix in Settings to clear cached media.

[Setup and storage (RU)](./docs/INSTALL.md) · [Roadmap (RU)](./docs/ROADMAP.md) · [Contributing (RU)](./CONTRIBUTING.md)

Code licensed under [MIT](./LICENSE). Rights to the [names and logo](./BRAND.md) remain with their owner. The build includes third-party notices.
