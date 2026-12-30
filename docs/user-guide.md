# User guide

The interface comes in ten languages. A few labels below are in French, with their English meaning.

## Remote

| Key | Home screen | Full screen |
|---|---|---|
| ◀ ▶ ▲ ▼ | move between apps | ◀ ▶ change app |
| **OK** | open the app | open the app |
| **OK held** | app menu (see below) | — |
| **Back** | back to the first app; on the first app, nothing (the *Smart Hub* tile opens Samsung's home) | back to the dock |
| **Home** (Vetro) | opens the launcher; pressed twice: open apps; held: Control Center | |
| **⏯** or red key | Control Center, over any app (⏯ no longer pauses videos, unless *Settings › Remote and Devices › Play/Pause Button* is set to *Play and Pause*) | |
| **Samsung TV Plus** | AquaPlay | |
| **Prime Video** | TizenTube (its own app, TizenTube Cobalt, when it is installed; else through TizenBrew) | |

## Home screen

The screen has three states, like tvOS:

| State | When | What you see |
|---|---|---|
| **Top Shelf** | an app in the dock (top row) is selected | its artwork fills the screen; live content changes slowly |
| **Grid** | ▼ into the other rows | the Top Shelf image freezes and becomes a blurred background; app names appear under the icons |
| **Full screen** | ▲ from the dock | only the artwork stays |

The dock holds your favourite apps, *Settings* and *Sources*.

## App menu (OK held)

Hold **OK** on an app for half a second:

| Choice | Effect |
|---|---|
| **Edit Home Screen** | The app jiggles. Move it with the arrows, then press OK or Back to drop it. The layout is saved. |
| **Rename** | A name of your own, shown everywhere. An empty name gives the app its own back. |
| **Change Icon** | Another tile for the app: one of the launcher's own logos, letters or an emoji on a color, the app's own icon, or a picture from your phone. *Original* gives the app its own tile back. |
| **Lock with PIN** | A grown-up's PIN is asked each time the app is opened from the launcher. The first lock has you choose that PIN. |
| **Hide App** | Removes it from the Home Screen. Bring it back in *Settings › Home Screen › Show on Home Screen*. |
| **Delete App** | Asks for confirmation (*Cancel* is selected by default), then uninstalls through Vetro. System apps cannot be deleted from here. |

## Profiles

Household profiles open from the avatar in Control Center, or from Settings. With two profiles or more, the current one's avatar also shows at the top right, next to the clock. Each person gets their own:
- home screen layout;
- hidden apps;
- interface preferences;
- recently opened apps.

Select **+** to add someone, and hold **OK** on a profile to choose an avatar, rename it, change its colour or delete it. Avatars are Memoji faces (and your own Memoji, see [installation](installation.md#profile-avatars-memoji)), plus 3D animal faces.

Accounts *inside* apps (Netflix profiles, YouTube accounts…) are still chosen in each app.

**For the household** (*Settings › Users and Accounts*), all off until you turn it on:
- **Who's Watching?** shows the avatars in full screen when the TV comes on after a while, never between two apps.
- **PIN:** hold OK on a profile. Forgotten? After three wrong tries it can be removed from your phone, or goes away by itself after 24 hours.
- **Kids Profile and Screen Time:** hold OK on a profile to make it a kids one, then set a daily limit and a bedtime. A grown-up's PIN gives more time.

This keeps children away, not somebody determined: a button of the remote made for one app, and *At Power-On*, still open it directly.

## Control Center

Open it with **⏯**, by holding **Home**, or with the red key. Glass tiles appear at the top right:

| Tile | Effect |
|---|---|
| **Sleep** | puts the screen to sleep |
| **Wi-Fi** | network name; opens the Connections settings |
| **Do Not Disturb** | hides secondary messages |
| **Audio** | output picker: TV speakers, or paired Bluetooth headphones and speakers with their battery (connect with OK; needs Vetro). *Associer des AirPods…* opens Samsung's Bluetooth list. |
| **Minuterie** (Sleep timer) | cycles 15 / 30 / 60 / 90 / 120 minutes / off |
| ○ **Mode Jeu** | Game Mode settings |
| ○ **Accessibility** | accessibility settings |
| ○ **AirPlay et iPhone** | how to mirror an iPhone, send videos, use the iPhone as a remote, and the AirPlay code setting |
| ○ **Sources** | the Sources screen |
| ○ **Screen Off** | the picture goes off, the sound stays; any button brings the picture back |
| **Brightness** | ◀ ▶ changes the real backlight (needs Vetro) |
| **Screensaver** / **Settings** | starts the screen saver / opens Settings |

## Home app (Home Assistant)

The Home app shows your Home Assistant house as tiles: rooms down the side,
categories above the grid. It asks for the address once, on the TV, and keeps
whatever it is given.

**One way in: a long-lived access token.** In Home Assistant: your profile,
the Security tab, Long-lived access tokens, Create token. Paste it into the
Token field. Nothing has to be set on the server for it: the token is checked
over a WebSocket, and a WebSocket is not subject to the cross-origin rule that
stops a page reading another site's answer. The REST calls that follow (the
states, the service calls) are the one part that would need this screen in
`http: cors_allowed_origins`, so on a stock install the launcher keeps to the
socket. If that list is set for something else, `- "*"` is accepted - an
earlier version of this page said a wildcard does not work, and that was wrong
(checked on a Frame).

The password sign-in this guide used to describe was removed: it needed this
screen's origin in `http: cors_allowed_origins`, and on the TV the launcher's
origin is not an address that can be listed.

Once inside, **Edit Layout** in the sidebar rearranges the house: move an
accessory to another room, make a room or a category, step an accessory up or
down inside its room, or take it off the house with **Remove from Home**. What
was taken off is listed under **Hidden**, and can be put back from there. The
arrangement is stored on the TV and is never written back to Home Assistant.

## Settings

Apple TV–style split view: a big icon and a description on the left, the list on the right. It covers every Samsung settings section:
- Appearance: light or dark theme, the Top Shelf (what it shows, and the background for apps without artwork), visual effects, background motion;
- Home Screen: apps shown, their order, the full screen hint, coming back here when an app closes;
- Remote and Devices: what the play/pause button does in apps, Alexa, Bluetooth;
- Picture, with real backlight, contrast, sharpness, colour and local dimming;
- Gaming, Sound, Screen Saver, Connection;
- Apps: artwork found online, apps left open, memory;
- General & Privacy: language, clock, starting on the launcher, closing what Samsung opens at start-up;
- Support: about, launcher updates, and [reports](#when-something-goes-wrong).

Rows marked with an arrow-out icon open the matching Samsung page.

### When something goes wrong

If the launcher stopped unexpectedly, its next start asks whether to send a report to the developer: *Send*, *Always Send*, *Show the Report* (all of it, before it leaves: Left and Right turn its pages) or *Don't Send*. It asks once a day at most, and never for a TV you turned off, an app you closed or an update. On a kids profile it asks nothing and sends nothing.

- *Settings › Support › Crash Reports*: *Ask*, *Always Send* or *Never*.
- *Settings › Support › Send a Report*: something doesn't work, but nothing stopped? Send it right after the problem. You get a code of six letters and numbers, as after a stop: give it when you open an issue, and the report is found. With it you can also ask for the report to be erased.
- If the launcher can't start, or an update didn't, the message on screen offers to send a report too.

**What is in it**: the last lines of the launcher's own log (which page was open, which errors), the TV's model and system version, the launcher's version and its language, the memory left. **What is not**: your passwords and keys, your addresses (home server, photos, calendar), the names of your profiles and folders, what you watch. They are taken out on the TV, and once more on the server. Reports go to a private place only the developer reads, and are used to fix the launcher.

## Wallpaper, Up Next and Today View

- **Wallpaper** (*Settings › Appearance › Top Shelf*): your photos, **Living Sky** (the sky outside, at its time and in its weather; choose your city in *Appearance › Weather*), Aerial videos, the launcher's own pictures, a gradient, or a painting of the **Museum** (Supporter). *Change the Wallpaper* makes it change by itself.
- **My Photos** (*Settings › Appearance*): scan a code with your phone and choose your pictures, 60 at most. They stay on this screen.
- **Up Next** (*Settings › Appearance › Top Shelf*): everything in progress in one row, on the first app of the dock. ▲ goes into it. *Jellyfin or Emby* adds what you were watching on your own server.
- **Today View** (*Settings › Home Screen*): ◀ from the first app brings your widgets. OK opens one, OK held moves or removes it, *Edit* adds others. A calendar needs its private iCal address (.ics), pasted from your phone.
- **My Subscriptions** (*Settings › Apps*, free): what you pay for each month, and when each service was last opened on this screen. Type a price on the number pad, choose *Every Month* or *Every Year*, and the total is added up, with what could be saved at the top. Counting starts the day of the update and covers 60 days, for the whole TV; it stays on the TV, and *Forget What Was Counted* removes it in one press. It can't see what is watched on a phone, a computer or another TV. An app opened by voice or with a button of the remote is counted on Samsung with APL Overlay, and on Android when usage access was given. Once a month at most, for one day, Today View can show a subscription that hasn't been opened here for 30 days; *Monthly Card in Today View* turns that off, and a *My Subscriptions* widget can stay there all the time.
- **Tonight** (*Settings › Home Screen*, Supporter): it asks how long you have (30 minutes to all evening, or until an hour you set with ◀ ▶) and proposes three titles that fit, with the hour each one ends. What you are watching comes first, counted by the time left; then the films of your Jellyfin or Emby server, then films and series of the streaming apps on this screen. A title without a known length is not proposed, nor one already seen on your server, nor the same one twice in a week. *Three Others* looks further; OK held, *Not for Me* puts a title away for this profile. A kids profile only gets titles for its age, that fit in its screen time. OK opens the title when the app allows it, otherwise the app, and the page says which. *Tile on the Home Screen* adds a tile; Search also finds it by its name. Who streams what comes from TMDB and JustWatch: it is asked by country, language and service, never with anything about you.

## Family Album, My Video, My Films and Series (Supporter)

Three more wallpapers, next to the free ones (*Settings › Appearance › Top Shelf › Wallpaper*). *Change the Wallpaper* sets their pace. When Supporter ends, a free wallpaper takes their place and what you had set up is kept.

- **Family Album** (*Settings › Appearance*): the pictures of your own [Immich](https://immich.app) server, as wallpaper and as screen saver (*Settings › Screen Saver › Type*). Show everything, your favorites, or some albums. Every picture comes once before any comes back, new ones arrive by themselves, and portraits go up two or three together. Videos are skipped.
  - You need the address of the server (for example `192.168.1.20:2283`) and an API key: in Immich, your account, *Account Settings › API Keys*. The key only needs `asset.read`, `asset.view` and `album.read`; the launcher only ever reads.
  - Type them on your phone (*Connect From Your Phone*) or on the screen.
  - The address can be `http`, or `https` with a real certificate. A certificate made at home is refused: use the `http` address at home instead.
  - With the server off, the last forty pictures or so keep turning.
- **My Video** (*Settings › Appearance*): a video of your own behind the Home Screen, muted and in a loop. Send the `https` address of an MP4 file from your phone, or on a Samsung screen with Vetro choose it on a USB stick: it is copied, then the stick can go. 1080p and 150 MB at most. It stops whenever an app, a trailer or the screen saver needs the screen, and in the screen's Eco mode or with *Reduce Animations* its first picture stays instead.
- **My Films and Series**: the wide pictures of your Jellyfin or Emby library, of your favorites there, or of what is in Up Next, each with its title. *Settings › Appearance › Top Shelf › My Films and Series* chooses which. A kids profile only sees what is rated for its age.

## Styles (Supporter)

*Settings › Appearance › Styles* changes the whole look in one choice: icons, color of the glass, wallpaper, screen saver and accent color. The Home Screen changes behind the row as you move along it. **OK** keeps the style, **Back** puts back what was there. Everybody can look at them; keeping one comes with Supporter.

- **Icons**: the apps' own artwork, **Dark**, **Clear** (the logo in white on glass) or **Tinted** (one color, or one taken from the wallpaper). The launcher draws them on the screen, once for each app.
- **My Style**: choose each part yourself. Three are kept. Hold **OK** on one of yours to edit, rename or delete it.
- **New Style Every Day** (just under *Styles*): the Home Screen changes its style each day, the launcher's and yours in turn. One you choose yourself stays until the next day, and choosing *Default* turns this off. With *One Home Screen*, every TV wears the same one.
- **Icon Pack**: your own pictures for many apps at once. Scan the code, then choose several PNG or JPEG files, or a zip of them. Each one goes to the app its file is named after (`netflix.png`, `Prime Video.png`, or an app's id). You see the list before anything changes, and *Remove Icon Pack* takes them all away. On an iPhone, choose the pictures from Files: Photos doesn't keep their names.

An icon chosen with *Change Icon* always stays as it is. *Default* brings back the wallpaper and the screen saver you had before, unless you chose another wallpaper since. If Supporter ends, the icons go back to the apps' own artwork and your styles are kept.

## One Home Screen (Supporter)

The same Home Screen on every TV with your APL account, whatever its make: *Settings › Users and Accounts › One Home Screen*.

- **What follows**: the order of the apps, the folders, the hidden apps, the names and icons you chose, the style and the launcher's own wallpapers, the screen saver, and each profile's look, Top Shelf and Today View (your teams and the address of your news feed with them).
- **What goes with it**, so that the TVs understand each other: the name you gave each TV, its list of apps, the names of the profiles and whether one is for a child.
- **What stays on each TV**: your photos, videos and own icons, PINs, locked apps and kids limits, the addresses and keys of your home's servers, inputs, picture, sound, network and the remote's buttons.
- **On a second TV**, the launcher asks which Home Screen to use before it changes anything. An app that TV doesn't have keeps its place, and appears there once installed.
- **Earlier Home Screens** keeps the last three that were replaced on this TV. *Go Back* brings one back, on your other TVs too.
- **When**: a change leaves a few seconds after you make it, and another TV takes it when it comes on. *Check Now* asks right away. What leaves the TV is encrypted, and the server can't read it.

An app hidden on a kids profile stays hidden on that TV, whatever is changed on another one. When Supporter ends, each TV keeps the Home Screen it has, and they no longer follow each other. Turning One Home Screen off takes this TV out of the list. The encrypted text stays with your account until you delete the account.

## Scenes (Supporter)

A scene does several things in one press: the lights, the picture mode, the sound, the volume, Do Not Disturb, the Sleep Timer, then an app or an input. *Settings › Home Screen › Scenes › New Scene* starts from *Movie Night*, *Game*, *Morning*, *Good Night* or an empty one.

- **Start it** from its tile on the Home Screen, from the Scenes button of the Control Center, or by itself at an hour, on the days you choose. That last one needs APL Launcher in front: a scene never interrupts an app.
- **Put everything back:** start the same scene again. It restores what it changed, except what somebody changed since.
- **Actions:** only what your screen can do is offered. An action that fails is named in one short message, and the next ones still run.
- **Lights** need Home Assistant (*Home app*, above). You choose each light. Locks, garage doors, gates, covers and alarms are never part of a scene, and a Home Assistant scene that holds one is refused.
- **Lights and the Home Screen** (in *Scenes*): color lights softly take the main colors of what APL Launcher shows, its wallpaper, the artwork of an app or its screen saver. Never what an app or a film shows. Only lights that are already on follow, never brighter than you left them, and they get their own color back when it stops or when you open an app.

If Supporter ends, the scenes stop and are kept.

## Quiet Hours

*Settings › Sound › Quiet Hours*: between two hours, the volume does not go over a limit. It comes down softly at the start, and again about two seconds after somebody goes over it. To have more for the night, press **Volume Up** again just after, or choose *Allow for Tonight*. The limit is back the next evening.

*Where It Works*, on the same page, says what your screen can do:

- **Android TV and LG:** in every app.
- **Samsung:** in every app with APL Overlay, otherwise while APL Launcher is in front.
- A sound system that keeps its own volume (optical, some receivers) cannot be lowered by the TV.

## Remote buttons

*Settings › Remote and Devices › Remote Buttons*: press the button you want to change, then choose what it does, pressed and held. Home, OK, Back, the arrows, volume and power always keep their own job, and a reset gives every button back.

- **Samsung:** needs Vetro, and APL Launcher Setup run once with 2.0.
- **Android TV:** needs APL Launcher Home Button. The app from Google Play has the Home button only (see below).
- **LG:** the Guide button only, on a rooted TV. webOS keeps the others.

## APL Launcher from Google Play

For Android TV and Google TV. It is an app of its own, next to the one from GitHub.

- **Home button:** at the first start it asks to become your Home Screen. If your device keeps the Home button for its own home screen, a page explains the Home Button service and waits for your answer. Agree, then turn on *APL Launcher Home button* in Android's Accessibility settings. *Settings › Android TV* (*Google TV* on a Google TV) *› Home Button Service* turns it off.
- **Control Center over apps:** *Settings › Android TV › Over Apps*, then allow APL Launcher in Android's list. Then hold Home in any app.
- **Sleep and the Sleep Timer** need the Home Button service.
- **Updates** come from Google Play.

The screen saver is Living Sky instead of the Aerial videos. [What else differs](android.md#the-google-play-package).

## Home Alerts

Home Assistant can show the doorbell, a finished machine or your own texts at the top right of the screen: [Home Alerts](home-alerts.md).

## Live Doorbell (Supporter)

With a doorbell chosen in Home Alerts, *Settings › Apps › Home Alerts › Live Doorbell* shows its camera live in the corner of the screen when someone rings, for a minute, instead of the still picture. Choose the camera of each doorbell there. Three buttons:

- **Close**, or **Continue** when what you were watching was paused for you. Back does the same.
- **Full Screen**: the camera on the whole screen, with its sound when the stream has one.
- **Open the Door**, only if you chose a lock or a script of Home Assistant for that doorbell. The screen always asks a second time, with *Cancel* selected. It is never there with a kids profile.

*Pause What Plays* pauses the film only when the app says that it is playing, and only *Continue* starts it again: if nobody answers, it stays paused. The live picture also shows over the apps on Android and, with APL Overlay, on Samsung. On LG it shows in the launcher; over an app you get the usual short message.

## Live Activities (Supporter)

A small black capsule at the top of the screen for what goes on by itself. Everything is off until you turn it on in *Settings › Apps › Live Activities*:

- **Match**: the score of your teams while they play (the ones chosen in Today View), and of your leagues if you want.
- **Timer**: a kitchen timer, there and in the Control Center. A card says when time is up.
- **Rain Within the Hour**: when rain is about to begin or to stop in your city, from Open-Meteo.
- **Appliances**: what is left on a machine or a timer of Home Assistant.

It makes no sound, moves a little every minute to spare OLED screens, leaves when it is over, and Do Not Disturb hides it. On the Home Screen, the yellow button (or Info) opens it larger; press again for the next one. *Show Over Apps*, off at first, also shows it over the app in front on Android and Samsung, where it never takes a button from the app. LG shows it on the Home Screen only.

## Sources

The *Sources* tile shows one tile per input (Live TV on TVs, HDMI, USB-C) plus AirPlay.
- **OK** switches straight to the input. *Live TV* is the screen's own tuner: antenna, cable or satellite.
- **OK held** lets you choose what is plugged in: Nintendo Switch 2, Switch, Steam Deck, PlayStation 5/4, Xbox, PC, Mac, Apple TV, NVIDIA Shield, Fire TV, Chromecast, satellite box, Freebox, Orange box. The input then shows that device's logo.
- **OK held › Rename** gives the input a name of your own.
- **OK held › Add to Home Screen** pins the input to the Home Screen as a tile, like an app: a *Live TV* tile, for example. Hold OK on the tile to move it.

USB-C has no direct key on Samsung screens, so it opens Samsung's source list as a last resort.

## Screen saver

After the delay set in *Settings › Screen Saver*, Apple's aerial videos play by default (*Type* also has My Photos, the Family Album with Supporter, Living Sky, and your Today View widgets on black): daytime videos in the day, night videos at night, with the place name. Any key stops it. Without a network, it shows the app artwork instead.

*Type* also has:

- **Shuffle**: a different one each time, among those you tick in *Shuffle Between*.
- **StandBy Clocks** (Supporter): the iPhone's StandBy on the whole screen, with five faces (Digital, Analog, Solar, Floating Numbers, Clock and Widgets) and nine colors, or the color of your wallpaper. The clock moves a little all the time and changes place every few minutes, so that nothing stays lit on the same spot.
- **Museum** (Supporter): a painting at a time, with its title, its artist and its year. Choose the gallery (Masterpieces, Impressionists, Landscapes, Portraits, Japanese Prints or Everything) and how often it changes. The last paintings seen stay on this screen, for when there is no network. The pictures come from the [Cleveland Museum of Art Open Access](https://www.clevelandart.org/open-access) collection and are in the public domain (CC0). The museum doesn't sponsor or endorse APL Launcher.

**Night Look** turns the clocks dim and red and makes the paintings darker, from sunset to sunrise or from an hour you choose. If Supporter ends, Aerial plays instead and your choice is kept.

## Preview on a PC or phone

In APL Launcher Setup › Tools, click **Preview on this PC**. The launcher opens in an Edge or Chrome window with an on-screen remote:
- arrows, **OK** (hold for the app menu), Back, Home, ⏯ and full screen;
- on the keyboard: arrows, Enter, Esc = Back, C = Control Center.

Apps do not really open in the preview.
