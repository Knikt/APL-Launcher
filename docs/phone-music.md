# Phone Music

What plays on your phone, at the top of the screen for a few seconds, and its buttons in the Control Center. It needs APL Remote on the phone, on the same network. Off by default: Settings > Remote and Devices > Phone Music.

## For developers: the link

The screen listens on port 8770 only while Phone Music is on. The same server exists three times: `webos/service/phonemusic.js` (LG), `overlay/PhoneMusic.cs` (Samsung), `PhoneMusic.kt` (Android). Messages are JSON over a WebSocket, `ws://<screen>:8770/phone`.

| From | Message | |
| --- | --- | --- |
| screen | `challenge {n}` | a new random number for each connection |
| phone | `hello {v, name, proof}` | `proof` is HMAC-SHA256 of `n` with the phone's key, in hex: the key itself never travels |
| screen | `welcome {tv}` or `denied` | |
| phone | `art {id, jpg}`, `now {title, artist, album, app, appName, dur, pos, at, speed, playing, color, art}`, `stop` | |
| screen | `cmd {do, pos}` | `play`, `pause`, `playpause`, `next`, `prev`, `seek`, `vol+`, `vol-` |

Pairing works only while the screen shows Add a Phone, for 5 minutes at most. The QR code carries `aplremote://pair?h=<address>&p=<port>&k=<key>&n=<name>`. Without a camera: `pair {name}`, the screen shows 4 digits, `pair {code}` gives `key {key, tv}`. Six wrong codes end it. Each phone has its own key and can be forgotten alone in Settings.

`GET /info` gives the screen's name, for a phone that looks for it. A web page of another site is refused (its `Origin`), every message is bounded, and turning Phone Music off closes the port.

In the PC preview, `window.APL_PHONE_MUSIC_URL` gives the page the address of a real server.
