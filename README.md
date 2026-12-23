<img src="icon.png" width="96" alt="">

# NWS Alerts Card

National Weather Service alerts for Home Assistant that you can read in a few seconds. A small tile shows the most serious alert and how long it lasts. Tap it and a popup shows everything that is active.

## What you see

- **Tile:** the alert's name, when it ends and how many alerts are active. Warnings are red, watches orange, advisories and statements yellow.
- **Popup:** one block per alert, most serious first, with the time, a bar showing how far along it is, what is happening, amounts (rain, wind, snow), impacts and what to do.
- **Full text and all areas:** the complete NWS text, one tap away.
- **Radar loop:** the live NWS radar of your station.
- If there is no data, the card says so. It never shows that as "no alerts".

The words are the National Weather Service's own. The card leaves parts out of the short view, but never rewords anything.

**Don't rely on this card alone for your safety.** Keep a weather radio or your phone's emergency alerts on.

## You need

The [NWS Alerts](https://github.com/finity69x2/nws_alerts) integration (tested with 6.9). The card uses its sensor with the `Alerts` attribute.

## Install

1. Settings → Marketplace (or HACS) → add this repository's address as a **Dashboard** repository.
2. Install **NWS Alerts Card** and reload the browser.
3. Edit a dashboard → Add card → **NWS Alerts Card**. The sensor is found automatically.

## Options

All of them are in the card editor.

| Option | Default | |
|---|---|---|
| `entity` | found automatically | Sensor with the `Alerts` attribute |
| `title` | `Weather alerts` | Title of the popup |
| `county` | – | Your county. The popup says when an alert names it |
| `radar` | – | 4-letter radar station, e.g. `KFFC`. Find yours on [radar.weather.gov](https://radar.weather.gov). Without it there is no radar button |
| `updated_entity` | – | Sensor with the time of the last update |
| `horizontal` | `false` | Icon beside the text instead of above |

To show the tile only while there are alerts, use the card's **Visibility** tab: numeric state of the alerts sensor above 0.

## Development

No build step. `npm test` runs the syntax check and the unit tests.
