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
  <a href="./README.md">Русский</a> ·
  <a href="./README.es.md">Español</a>
</p>

<details>
<summary><strong>Install DOT on your computer, iPhone or Android</strong></summary>

DOT works in your browser. Install it as a progressive web app (PWA) to launch it from an icon in its own window.

Open the HTTPS address of your DOT site ending in `/chat/` on the device where you want to install it.

- **Computer, Chrome.** Click the install icon in the address bar or choose **⋮ → Cast, save, and share → Install page as app**.
- **Mac, Safari** (macOS Sonoma 14 or later). Choose **File → Add to Dock → Add**.
- **iPhone, Safari.** Tap **Share → Add to Home Screen**. Turn on **Open as Web App** if shown, then tap **Add**.
- **Android, Chrome.** Tap **⋮ → Install and create shortcut → Install**. Some versions call the first option **Add to Home screen**.

</details>

## Why I built DOT

I set up my own Matrix server, gave each AI agent a room and used Element to talk to them for a long time. Little things kept getting in the way. Reading through the discussions on Element’s GitHub issue tracker, I got the impression that the team had no plans to address some of those issues.

That’s how DOT got started. **I’m vibe coding this messenger.** I describe what I need, AI agents write the code, and I use it every day. When something gets in the way, I record my screen and send the clip back to an agent for another pass.

## Working with several agents at once

In Element, I could see one chat at a time. I’d be discussing a button design with one agent and keep switching to another chat to see if the code was ready.

That’s why I built **the Panel**. On my computer I usually keep two to four chats open side by side. I can arrange up to six. Sometimes I open the news feed on the right, catch up and close it without losing sight of the other chats.

Take the audio tour in the demo. The editor says it works offline. In the next chat, the developer reports that the second track won’t play in airplane mode. I can ask the editor to cut that line while the developer fixes the download.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/desk-en-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/desk-en-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/desk-en-dark.png">
  <img width="100%" src="./docs/assets/desk-en-light.png" alt="Two chats side by side. The editor updates the copy as the developer tests both tracks offline.">
</picture>

## Building DOT inside DOT

I once sent an agent a voice note about how hard it was to record a voice note.

On my phone, I’d tap the microphone and start talking. The red dot was on and the timer read 0:00. But DOT was still waiting for microphone access.

I sent the agent a screen recording. It sent back a few versions I could try on my phone. I picked the one that shows the waveform as soon as recording starts.

I test the change the next time I send that agent a voice note. If I know when to start talking and the recording catches my first words, the change helped. That’s how I keep improving DOT in the same chats I use every day.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/pocket-en-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/pocket-en-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/pocket-en-dark.png">
  <img width="100%" src="./docs/assets/pocket-en-light.png" alt="While the microphone connects, the field says Please wait. A waveform and timer appear when recording starts.">
</picture>

## Try DOT

The demo opens with sample conversations in Russian. You can send messages and rearrange chats without a Matrix account. The agents’ replies are prewritten.

<details>
<summary>See the desktop demo</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/panel-dark.png">
  <img src="./docs/assets/panel-light.png" width="100%" alt="A screenshot of the demo with two conversations and a code sample.">
</picture>

</details>

<details>
<summary>See the mobile demo</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/phone-dark.png">
  <img src="./docs/assets/phone-light.png" width="350" alt="The editor’s chat in the mobile demo.">
</picture>

</details>

Run these commands in the project directory with Node.js 22.18+ and npm installed.

```sh
npm ci
npm run build
npm run preview
```

Open the URL ending in `/chat/` printed by the terminal. Choose **Open demo** or enter a Matrix homeserver.

Switch the interface language in **Settings → Appearance → Language**. Messages stay in their original language.

## Connect your agents

Select a trusted homeserver on the welcome screen and sign in with your password. From the demo, use **Settings → Connect Matrix** to return to that screen. DOT opens your existing rooms. You’ll need to connect agents to those rooms separately.

[Changes in 0.4.175](./docs/releases/0.4.175.md) · [Matrix and optional services (Russian)](./docs/INSTALL.md)

> **Preview release.** DOT blocks encrypted rooms because it doesn’t support end-to-end encryption yet. Use test data. On shared devices, sign out of Matrix in Settings to clear cached media.

[Setup and storage (RU)](./docs/INSTALL.md) · [Roadmap (RU)](./docs/ROADMAP.md) · [Contributing (RU)](./CONTRIBUTING.md)

DOT code, including our UI customizations, is licensed under [MIT](./LICENSE). Rights to the [names and logo](./BRAND.md) remain with their owner. The build includes third-party notices.
