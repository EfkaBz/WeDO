<p align="center">
  <a href="https://github.com/EfkaBz/WeDO/releases/latest"><img src="docs/hero.png" alt="WeDO, showing the screen of another computer"></a>
</p>

<p align="center">
  <b>Free, simple and encrypted remote desktop for Windows, macOS and Linux.</b><br>
  No account. No subscription. Just an ID and a password.
</p>

<p align="center">
  <a href="https://github.com/EfkaBz/WeDO/releases/latest"><img src="https://img.shields.io/github/v/release/EfkaBz/WeDO?label=version&color=ff7d5c&labelColor=0b4a45" alt="Latest version"></a>
  <a href="https://github.com/EfkaBz/WeDO/releases"><img src="https://img.shields.io/github/downloads/EfkaBz/WeDO/total?color=ff7d5c&labelColor=0b4a45" alt="Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-ff7d5c?labelColor=0b4a45" alt="GPL 3.0 license"></a>
</p>

<p align="center">
  <a href="https://github.com/EfkaBz/WeDO/releases/latest"><img src="https://img.shields.io/badge/Download-Windows-0b4a45?style=for-the-badge" alt="Download for Windows"></a>
  <a href="https://github.com/EfkaBz/WeDO/releases/latest"><img src="https://img.shields.io/badge/Download-macOS-0b4a45?style=for-the-badge" alt="Download for macOS"></a>
  <a href="https://github.com/EfkaBz/WeDO/releases/latest"><img src="https://img.shields.io/badge/Download-Linux-0b4a45?style=for-the-badge" alt="Download for Linux"></a>
</p>

<br>

## All your screens, one click away

Three screens on the other computer? Click **1**, **2** or **3** to switch, or show them all side by side.

<p align="center"><img src="docs/all.png" alt="Three remote screens shown at the same time"></p>

## Files go both ways

Browse both computers and send or fetch what you need. You can also drop a file straight onto the remote screen.

<p align="center"><img src="docs/files.png" width="860" alt="File transfer between two computers"></p>

## And also

| | |
| :-- | :-- |
| 🌍 **Near or far** | Works on the same Wi-Fi or over the Internet |
| 🎞️ **Smooth or sharp** | Up to 60 fps, or a crisper image for reading text |
| 📋 **Shared clipboard** | Copy text on one computer, paste it on the other |
| ⚡ **One-click reconnect** | WeDO remembers the computers you choose |
| 🔊 **Sound** | When the controlled computer runs Windows |
| 🔒 **Encrypted** | Screen, input and files are protected end to end |

## Get started

<p align="center"><img src="docs/home.png" width="700" alt="WeDO home window with the ID and password"></p>

1. **Open WeDO on both computers.**
2. **Read the ID and password** (*Identifiant*, *Mot de passe*) on the computer to control.
3. **Enter them on the other one** and click *Se connecter*. That's it.

> [!NOTE]
> The interface is in French for now.

<details>
<summary><b>What the buttons mean</b></summary>
<br>

| Button | Action |
| :-- | :-- |
| **1**, **2**, **3** | Choose the screen |
| **Tous** | Show all screens |
| **+** | Pick several screens (three screens or more) |
| **Fichiers** | Transfer files |
| **Fluide** / **Net** | Smooth or sharp image |
| **Plein écran** | Full screen |
| **Quitter** | Disconnect |
| **Réglages** | Settings |
| **Arrêter** | On the controlled computer, end the session at any time |

</details>

## Which file do I need?

| System | File |
| :-- | :-- |
| Windows | `Windows-Installation.exe`, or `Windows-Portable.exe` (no install) |
| Mac with Apple chip (M1 and later) | `Mac-Apple-Silicon.dmg` |
| Mac with Intel chip | `Mac-Intel.dmg` |
| Ubuntu, Debian | `Linux-Ubuntu-Debian.deb` |
| Other Linux (x64) | `Linux.AppImage` |

> [!IMPORTANT]
> The app is not signed, so your system shows a warning on first launch.
> - **Windows**: click *More info*, then *Run anyway*.
> - **macOS**: try to open the app once, then go to *System Settings > Privacy & Security* and click *Open Anyway*.

<details>
<summary><b>Controlling a Mac</b></summary>
<br>

Allow WeDO under *Screen Recording* and *Accessibility* when it asks, then restart it.

</details>

<details>
<summary><b>Limits and tips</b></summary>
<br>

- WeDO must be open on the controlled computer. To start it at login, turn on *Démarrer WeDO avec l'ordinateur* in *Réglages*.
- Some networks (mobile, corporate) block direct connections. You can add your own TURN relay in *Réglages*; none is provided.
- On Windows, programs running as administrator cannot be controlled.
- On Linux, control may be limited with Wayland. An X11 session gives full control.

</details>

<details>
<summary><b>Privacy and security</b></summary>
<br>

Screen, input and files travel over an encrypted WebRTC connection, directly between the two computers unless you set up a relay. Public MQTT servers only put the computers in touch, and public STUN servers (Google, Cloudflare) help find a direct path. The password itself is never sent.

Anyone with your ID and password can control your computer, so share them only with people you trust.

</details>

<details>
<summary><b>Build from source</b></summary>
<br>

Requires [Node.js](https://nodejs.org) 24.

```sh
npm ci
npm start      # run the app
npm test       # unit tests
npm run dist   # build installers for your system, in dist/
```

</details>

<br>

<p align="center">
  Free software under the <a href="LICENSE">GNU GPL v3.0</a>.
</p>
