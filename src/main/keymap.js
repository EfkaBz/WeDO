// KeyboardEvent.code → [scancode Windows, keycode macOS, code evdev Linux]
const rows = `
Escape 1 53 1|Digit1 2 18 2|Digit2 3 19 3|Digit3 4 20 4|Digit4 5 21 5|Digit5 6 23 6|Digit6 7 22 7|Digit7 8 26 8|Digit8 9 28 9|Digit9 a 25 10|Digit0 b 29 11
Minus c 27 12|Equal d 24 13|Backspace e 51 14|Tab f 48 15|KeyQ 10 12 16|KeyW 11 13 17|KeyE 12 14 18|KeyR 13 15 19|KeyT 14 17 20|KeyY 15 16 21|KeyU 16 32 22
KeyI 17 34 23|KeyO 18 31 24|KeyP 19 35 25|BracketLeft 1a 33 26|BracketRight 1b 30 27|Enter 1c 36 28|ControlLeft 1d 59 29|KeyA 1e 0 30|KeyS 1f 1 31|KeyD 20 2 32
KeyF 21 3 33|KeyG 22 5 34|KeyH 23 4 35|KeyJ 24 38 36|KeyK 25 40 37|KeyL 26 37 38|Semicolon 27 41 39|Quote 28 39 40|Backquote 29 50 41|ShiftLeft 2a 56 42
Backslash 2b 42 43|KeyZ 2c 6 44|KeyX 2d 7 45|KeyC 2e 8 46|KeyV 2f 9 47|KeyB 30 11 48|KeyN 31 45 49|KeyM 32 46 50|Comma 33 43 51|Period 34 47 52|Slash 35 44 53
ShiftRight 36 60 54|NumpadMultiply 37 67 55|AltLeft 38 58 56|Space 39 49 57|CapsLock 3a 57 58|F1 3b 122 59|F2 3c 120 60|F3 3d 99 61|F4 3e 118 62|F5 3f 96 63
F6 40 97 64|F7 41 98 65|F8 42 100 66|F9 43 101 67|F10 44 109 68|NumLock 45 71 69|ScrollLock 46 107 70|Numpad7 47 89 71|Numpad8 48 91 72|Numpad9 49 92 73
NumpadSubtract 4a 78 74|Numpad4 4b 86 75|Numpad5 4c 87 76|Numpad6 4d 88 77|NumpadAdd 4e 69 78|Numpad1 4f 83 79|Numpad2 50 84 80|Numpad3 51 85 81|Numpad0 52 82 82
NumpadDecimal 53 65 83|IntlBackslash 56 10 86|F11 57 103 87|F12 58 111 88|NumpadEnter e01c 76 96|ControlRight e01d 62 97|NumpadDivide e035 75 98|PrintScreen e037 105 99
AltRight e038 61 100|Home e047 115 102|ArrowUp e048 126 103|PageUp e049 116 104|ArrowLeft e04b 123 105|ArrowRight e04d 124 106|End e04f 119 107|ArrowDown e050 125 108
PageDown e051 121 109|Insert e052 114 110|Delete e053 117 111|MetaLeft e05b 55 125|MetaRight e05c 54 126|ContextMenu e05d 110 127|Pause e11d 113 119
AudioVolumeMute e020 74 113|AudioVolumeDown e02e 73 114|AudioVolumeUp e030 72 115|MediaTrackNext e019 -1 163|MediaPlayPause e022 -1 164|MediaTrackPrevious e010 -1 165|MediaStop e024 -1 166
F13 64 105 183|F14 65 107 184|F15 66 113 185`;

export const KEYS = new Map(rows.trim().split(/[|\n]/).map(r => {
  const [code, win, mac, linux] = r.trim().split(' ');
  return [code, { win: parseInt(win, 16), mac: +mac, linux: +linux }];
}));
