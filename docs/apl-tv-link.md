# The link between APL Launcher and APL TV

Both apps on the same screen, each one better with the other. This page is the contract: what each app writes for the other, where, and how it is read. The same file is kept in both projects (`docs/apl-tv-link.md` in APL Launcher, `docs/launcher-link.md` in APL TV): change both together.

Rules that never move:

- **Local only.** Nothing here goes over the network.
- **Nothing personal.** Names, pictures and opaque ids only: never a provider's address, a login, a password, a MAC, the address of a stream or an account. An id is the playlist's own number on that screen and a hash, it says nothing of the provider. A picture kept on the provider's own server, or whose address has a login in it, goes as the picture itself (a small `data:image/webp` or `jpeg`) or not at all. The launcher checks again and drops what looks like a login.
- **By choice.** Profiles are shared, and the look is followed, only after one question answered yes.
- **Untrusted.** Each app treats what the other says as text to show and ids to check, never as HTML, a command or an address to open.
- **Bounded.** Every part has a size limit. A part over its limit is not written.
- **Both ways compatible.** Fields are only added. A reader ignores what it does not know, and does without what is missing. An APL TV that does not know this contract writes no `eco` in its shelf: the launcher then shows what it showed before (Continue Watching and the last channel on the Top Shelf), and nothing else, no row, no question, no setting. A launcher before 2.0 reads the shelf as before.

## 1. From APL TV to the launcher

Three parts, written by APL TV's page through its helper (Samsung, LG) or its app (Android).

| Part | Samsung | LG | Android | Limit | Written |
|---|---|---|---|---|---|
| `shelf` | `/tmp/apltv-shelf.json` | the same | `content://com.knikt.apltv.shelf/shelf` | 60,000 characters | when APL TV leaves the screen, every 5 minutes on it |
| `link` | `/tmp/apltv-link.json` | the same | `content://com.knikt.apltv.shelf/link` | 24,000 characters | with the shelf, and when what plays changes |
| `find` | `/opt/usr/home/owner/apps_rw/APLTVMedia/data/apltv-find.txt` | `/tmp/apltv-find.txt` | `content://com.knikt.apltv.shelf/find?q=…` | 3,000,000 characters | when the lists changed, and every 3 hours for the programs |

The launcher reads them as root through Vetro on Samsung, through its own service on LG, and through APL TV's provider on Android (which checks the launcher's package and signing certificate).

`link` and `find` are written only on a screen where a launcher that knows them opened APL TV in the last 60 days (section 2, `launcher`): nobody else pays for them.

### shelf

`{ v: 1, app, at, lang, continueWatching: [≤12], lastChannel, channels: [≤16], recentlyWatched: [≤12], favorites }`, as since APL TV 1.1. Added, all optional:

- `eco: 2`: this APL TV knows this contract.
- `who: { id, name, launcher, kid }`: the profile the lists belong to. `launcher` is the launcher's profile it goes with (`"p1"`…), `kid` the age 7, 12 or 15, or 0.
- `channels[].prog: [[start, end, title], …]`: up to 6 programs from now on (milliseconds), so the program on now is right hours later. `now`, `start` and `end` stay.
- `channels[].image`: for the first favorites, the picture of the program in `now`: good until `end`, then it is dropped.
- `continueWatching[].from`: the name of the other device of the same APL account where it was last watched ("iPhone", "Samsung S95C"). Absent when it was watched here, or by an APL TV that did not say.

### link

```json
{ "v": 2, "app": "APLTVMedia.TV", "ver": "3.8.8", "at": 0, "lang": "fr", "front": false, "profiles": 2,
  "who": { "id": "main", "name": "Alex", "launcher": "p1", "kid": 0 },
  "people": [ { "id": "p2", "name": "Mia", "color": "#ff375f", "kid": 7, "pic": "e:🦊", "launcher": "p3", "t": 0 } ],
  "playing": { "kind": "channel", "title": "Le Journal", "sub": "TF1", "logo": "", "image": "", "live": true,
               "state": "playing", "pos": 0, "dur": 0, "at": 0, "data": { "channel": "x:12" } },
  "sleepAt": 0, "sleepSet": 0,
  "alerts": [ { "id": "r:x:12:0", "kind": "program", "at": 0, "until": 0, "title": "", "text": "", "image": "", "open": { "channel": "x:12" } } ],
  "look": { "lang": "fr", "clock24": true, "reduceMotion": false },
  "find": { "at": 0, "chans": 0, "titles": 0 } }
```

- `front`: whether APL TV was on the screen when it wrote this. `profiles`: how many people it has, so that the launcher knows whether sharing them is worth asking.
- `people`: only when profiles are shared; `t` is when the profile was last changed.
- `playing`: null when nothing plays. `state` is `playing` or `paused`, `at` when it was said: the launcher moves the bar by itself. Nothing for adults, and nothing in a Private Session.
- `sleepAt`: when APL TV's sleep timer stops the picture (0: off); `sleepSet`: when that was chosen. The last choice made in either app is the one that counts.
- `alerts`: at most 12, for the next 36 hours, for the profile in `who`. `kind` is `program` (Remind Me), `match` (a team of your Favorites), `party` (an invitation to watch together, known while APL TV is open behind the launcher) or `handoff` (the movie or episode left on another screen of the same APL account in the last 3 hours, that screen's name in `from`). `id` begins with `r:`, `m:`, `p:` or `h:`; a `kind` the launcher does not know is not shown; the same alert always has the same one. `at` is when to show it, `until` when it is no longer worth it, `open` the data of section 2.

### find

A text file, one thing a line, the most useful first (favorites, recents, My List, then the lists in their order; at most 6,000 channels and 20,000 titles, fewer on a small TV). The first line describes it, the others are `words|{json}`, where `words` is the name as it is searched: lower case, no accents, no punctuation.

```
#|{"v":2,"app":"APLTVMedia.TV","at":0,"who":{…},"chans":1200,"titles":15000}
tf1|{"k":"c","i":"x:12","n":"TF1","x":"1","p":"https://…/tf1.png","g":[[1766990000000,1766993600000,"Le Journal"]]}
le parrain the godfather|{"k":"m","i":"x:m:77","n":"Le Parrain","x":"1972","p":"https://…/poster.jpg"}
```

`k`: `c` a channel, `m` a movie, `s` a series. `i`: its id, for section 2. `x`: the channel's number or the year. `p`: its logo or poster. `g`: a channel's next programs (up to 4). Nothing for adults, nothing hidden, and for a kids profile only what that profile sees. A channel or title past the limits is still found: the launcher's results end with "Search in APL TV", which opens APL TV's own Search on the same words.

Every word asked must begin a word of the line. On Samsung the launcher asks `grep` for them, on LG its service, on Android APL TV's provider: the file itself never enters the launcher's page.

## 2. From the launcher to APL TV

Everything goes with the opening of APL TV: app control data on Samsung (`APLTVMedia.TV`), launch parameters on LG, Intent extras on Android (`com.knikt.apltv`). Each value is text of 120 characters at most, except `launcher`.

What to open, the first of these that applies:

| Data | Opens |
|---|---|
| `do=back` | what is playing or paused, and plays it; with nothing there, the other data of the same request |
| `do=playpause`, `do=pause` | nothing: only acts on what plays |
| `channel=<id>` | the channel, live |
| `resume=<id>` | the movie or the series where it was left |
| `title=<id>` | its page; with `episode=<season>x<number>`, that episode plays |
| `match=<id>` | the match's page in Sports |
| `party=<id>` | joins the Watch Together invitation |
| `tab=<page>` | `home`, `live`, `guide`, `movies`, `series`, `sports`, `search`, `settings`… |
| `search=<words>` | Search, with these words |
| `play=last` | the last channel |

Beside them:

- `profile`, `profileName`, `profileColor`, `profileKid`: the person using the launcher. APL TV opens on them and never asks Who's Watching.
- `alert=<id>`: the opening comes from that alert, so APL TV does not say it a second time.
- `launcher`: a JSON text, 8,000 characters at most, only to an APL TV whose shelf says `eco: 2` (an older one is opened exactly as before):

```json
{ "v": 2, "id": "APLauncher.Home", "at": 0, "picked": 1, "alerts": 1,
  "look": { "lang": "fr", "clock24": true, "reduceMotion": false, "appearance": "dark" },
  "sleepAt": 0, "sleepSet": 0,
  "share": 1, "people": [ { "id": "p3", "name": "Mia", "color": "#ff375f", "kid": 7, "pic": "e:🦊", "tv": "p2", "t": 0 } ] }
```

`picked`: somebody chose this profile just now (Who's Watching, a PIN), so APL TV asks neither again; it counts only with `share`, both apps then having the same people. `alerts`: 0 when the launcher does not show them (Alerts From APL TV is off), APL TV then writes none and keeps saying them itself. `share` is absent until the question was answered, then 1 or 0; `people` comes only with 1.

APL TV has no light appearance: `appearance` is said for the day it does.

On Android the launcher can also act without opening APL TV, through the provider's `call`: `do` with `playpause`, `pause`, or `sleep:<milliseconds>` (0: off).

## 3. Who decides

- **Profiles.** Matched by the launcher's id, then by the same name; the launcher's first profile and APL TV's first one are the same person. Shared, a profile made in one app appears in the other with its name, color, picture and kids age. The latest change wins, except a kids age: the strictest of the two holds, and once shared it is raised or taken off in the launcher only. An age known to APL TV alone is never lost to a launcher that did not know it yet. A profile deleted in one app stays in the other, no longer linked, and does not come back by itself. APL TV's limits stay (three profiles without Supporter). Codes and PINs are never shared, history and favorites neither.
- **Look.** With Follow APL Launcher on in APL TV, the launcher's language (when APL TV has it), 24-hour clock and Reduce Motion are used. Turned off, APL TV's own come back.
- **Sleep.** One timer. The launcher's turns the TV off, APL TV's stops the picture; what was chosen last counts for both. Before the launcher's timer turns the TV off, it looks at `sleepAt` and `sleepSet` once more.
- **Alerts.** With APL TV in front, APL TV says them. Anywhere else the launcher does, on its Home Screen and over the other apps, five a day at most and each one once; `handoff` on the Home Screen only.
- **Kids.** On a kids profile, the launcher shows only what APL TV wrote for a kids profile of that age or younger.
