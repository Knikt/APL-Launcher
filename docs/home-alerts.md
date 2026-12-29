# Home Alerts

Home Assistant can show a small card at the top right of the screen for a few seconds, over the Home Screen and over the apps: the doorbell with the camera's picture, a machine that has finished, a door left open, or any text of your own.

## Turn it on

1. Connect Home Assistant: Settings > Apps > Home Assistant.
2. Settings > Apps > Home Alerts: turn it on, then choose what may speak. Nothing is chosen for you.

| Row | What starts an alert |
| --- | --- |
| Doorbell | a binary sensor or a helper that turns on, an `event`, a `button` that is pressed. Camera: its picture is shown in the card. |
| Appliance Finished | a state that goes from busy (running, wash, cleaning, on...) to idle (off, idle, finished, docked...), after a minute at least |
| Left Open | a door, a window or a garage that stays open for the time chosen (2 to 60 minutes), once each time |
| Texts From Automations | the event below |

A power meter gives numbers, not states: make a "running" binary sensor from it in Home Assistant (a Threshold helper), and choose that one.

Do Not Disturb keeps everything quiet.

## Send a text from an automation

Fire the event `apl_launcher_notify`. Every screen with Home Alerts on shows it.

```yaml
actions:
  - event: apl_launcher_notify
    event_data:
      title: Dinner is ready
      message: Everybody to the table!
      icon: leaf
      color: "#ff375f"
      seconds: 10
      camera: camera.kitchen
```

Only `title` or `message` is needed.

| Field | Value |
| --- | --- |
| `title` | 80 characters at most |
| `message` | 240 characters at most, shown as plain text |
| `icon` | `home`, `bell`, `door`, `washer`, `info`, `music`, `lock`, `leaf`, `sun`, `rain`, `storm`, `timer`, `person`, `phone`, `shield` |
| `color` | the icon's color, `#rrggbb` |
| `seconds` | 3 to 30, 8 otherwise |
| `camera` | a `camera` or `image` entity: its picture is shown in the card |
| `tag` | two texts with the same tag: the second takes the place of the first |

Home Assistant gives this event to administrators only: the token must be from an administrator's account. With another one, the other alerts work and the row says why this one does not.

## Over the apps

| Screen | Who shows it |
| --- | --- |
| Samsung | APL Overlay |
| LG | the TV's own notification, once the launcher is allowed to control the TV |
| Android TV | APL Launcher, once it is allowed to draw over other apps |

## What it does on your network

The screen connects to Home Assistant with the address and the token already set for the Home app, asks for the entities you chose and nothing else, and opens no port. Off, there is no connection. With the launcher on screen its page listens; with an app in front, APL Overlay or the LG service does, and only then.
