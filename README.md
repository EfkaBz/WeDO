<img src="build/icon.png" width="96" alt="WeDO icon">

# WeDO

Free, simple and encrypted remote desktop for Windows, macOS and Linux. No account needed.

## Download

Get the latest version from the **[download page](https://github.com/EfkaBz/WeDO/releases/latest)**.

| System | File |
| --- | --- |
| Windows | `Windows-Installation.exe`, or `Windows-Portable.exe` (no install) |
| Mac with Apple chip (M1 and later) | `Mac-Apple-Silicon.dmg` |
| Mac with Intel chip | `Mac-Intel.dmg` |
| Ubuntu, Debian | `Linux-Ubuntu-Debian.deb` |
| Other Linux (x64) | `Linux.AppImage` |

The app is not signed, so your system shows a warning on first launch:

- **Windows**: click *More info*, then *Run anyway*.
- **macOS**: try to open the app once, then go to *System Settings > Privacy & Security* and click *Open Anyway*.

## Features

- Control another computer with your mouse and keyboard, on the same network or over the Internet
- Multiple screens: show one, several or all of them at once
- File transfer in both directions, with a two-pane browser or drag and drop
- Shared text clipboard
- Smooth mode (up to 60 fps) or sharp mode for reading text
- Remembers your computers for one-click connection
- Sound, when the controlled computer runs Windows

## How to use

The interface is in French for now. Button names are given as they appear in the app.

1. Install and open WeDO on both computers.
2. On the computer to control, read the ID (**Identifiant**) and password (**Mot de passe**) on the left.
3. On the other computer, enter them on the right and click **Se connecter**.
4. Use the bar at the top:
   - **1**, **2**, **3**: choose the screen
   - **Tous**: show all screens
   - **+**: pick several screens (with three screens or more)
   - **Fichiers**: transfer files
   - **Fluide** / **Net**: smooth or sharp image
   - **Plein écran**: full screen
   - **Quitter**: disconnect

Files dropped on the remote screen go to its Downloads folder. The person at the controlled computer can end the session at any time with **Arrêter**.

**On a Mac you want to control**, allow WeDO under *Screen Recording* and *Accessibility* when it asks, then restart it.

## Good to know

- WeDO must be open on the controlled computer. To start it at login, turn on **Démarrer WeDO avec l'ordinateur** in **Réglages**.
- Some networks (mobile, corporate) block direct connections. You can then add your own TURN relay in **Réglages**; none is provided.
- On Windows, programs running as administrator cannot be controlled.
- On Linux, control may be limited with Wayland. An X11 session gives full control.

## Privacy

Screen, input and files travel over an encrypted WebRTC connection, directly between the two computers unless you set up a relay. Public MQTT servers are used only to put the computers in touch, and public STUN servers (Google, Cloudflare) to find a direct path. The password itself is never sent.

Anyone with your ID and password can control your computer, so share them only with people you trust.

## Build from source

Requires [Node.js](https://nodejs.org) 24.

```sh
npm ci
npm start      # run the app
npm test       # unit tests
npm run dist   # build installers for your system, in dist/
```

## License

[GNU GPL v3.0](LICENSE)
