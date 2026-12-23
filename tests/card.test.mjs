import test from "node:test";
import assert from "node:assert/strict";
import { NwsAlertsCard, findEntity, iconOf, levelOf, prepare, splitSections, summarize, timing, unwrap, when } from "../nws-alerts-card.js";

const NOW = Date.parse("2026-06-10T14:00:00-04:00");
const FLOOD = {
  Event: "Flood Watch", ID: "a1", Headline: "FLOOD WATCH REMAINS IN EFFECT", Type: "Update", Status: "Actual", Severity: "Severe", Certainty: "Possible",
  Onset: "2026-06-10T10:00:00-04:00", Expires: "2026-06-10T18:00:00-04:00", Ends: "2026-06-10T22:00:00-04:00", AreasAffected: "Alpha; Beta; North Gamma",
  Description: "* WHAT...Flooding caused by excessive rainfall continues to be\npossible.\n\n* WHERE...Alpha and\nBeta.\n\n* WHEN...Through this evening.\n\n* IMPACTS...Excessive runoff may flood creeks.\n\n* ADDITIONAL DETAILS...\n- Rain lasts until tonight. Rainfall amounts of 2 to 4 inches are\nexpected. More is possible.\n- http://www.weather.gov/safety/flood",
  Instruction: "You should monitor later forecasts and be\nprepared to act.",
};
const STORM = {
  Event: "Severe Thunderstorm Warning", ID: "b2", Type: "Alert", Status: "Actual", Severity: "Severe", Certainty: "Observed", Onset: "2026-06-10T13:50:00-04:00", Expires: "2026-06-10T14:30:00-04:00", Ends: null,
  AreasAffected: "Alpha", Description: "At 150 PM EDT, a severe thunderstorm was located near Beta,\nmoving east at 30 mph.\n\nHAZARD...60 mph wind gusts and quarter size hail.\n\nSOURCE...Radar indicated.\n\nIMPACT...Expect damage to roofs, siding, and trees.\n\nLocations impacted include...\nBeta and Gamma.",
  Instruction: "For your protection move to an interior room.",
};

function makeCard(alerts, config = {}, state) {
  const card = new NwsAlertsCard();
  card._now = () => NOW;
  card.setConfig({ county: "Alpha", ...config });
  card.hass = {
    states: { "sensor.alerts": { state: state ?? String(alerts?.length ?? 0), attributes: alerts ? { Alerts: alerts } : {} }, "sensor.upd": { state: "2026-06-10T13:58:12.5", attributes: {} } },
    config: { time_zone: "America/New_York" },
    locale: { language: "en", time_format: "12" },
  };
  if (!card._config.entity) card._config.entity = "sensor.alerts";
  return card;
}
const nb = (s) => s.replace(/\u202f/g, " "); // some engines print a narrow space before PM

test("levels and icons", () => {
  assert.deepEqual(["Tornado Warning", "Flash Flood Emergency", "Flood Watch", "Heat Advisory", "Special Weather Statement", "Hazardous Weather Outlook"].map(levelOf), ["warning", "warning", "watch", "advisory", "advisory", "other"]);
  assert.equal(iconOf("Tornado Watch"), "mdi:weather-tornado");
  assert.equal(iconOf("Flood Watch"), "mdi:home-flood");
  assert.equal(iconOf("Coastal Flood Advisory"), "mdi:home-flood");
  assert.equal(iconOf("Rip Current Statement"), "mdi:waves");
  assert.equal(iconOf("Civil Danger Warning"), "mdi:alert-octagon");
});

test("wrapped lines are joined, points and paragraphs stay", () => {
  assert.equal(unwrap("a\nb\n- c\nd\n\ne"), "a b\n- c d\n\ne");
});

test("both NWS text styles are split", () => {
  assert.deepEqual(splitSections(FLOOD.Description).sections.map(([h]) => h), ["WHAT", "WHERE", "WHEN", "IMPACTS", "ADDITIONAL DETAILS"]);
  const s = splitSections(STORM.Description);
  assert.match(s.intro, /^At 150 PM EDT, a severe thunderstorm was located near Beta, moving/);
  assert.equal(s.sections[0][1], "60 mph wind gusts and quarter size hail.");
});

test("summary: only whole NWS sentences, with the numbers brought up", () => {
  assert.deepEqual(summarize(FLOOD), [
    ["What", "Flooding caused by excessive rainfall continues to be possible."],
    ["Amounts", "Rainfall amounts of 2 to 4 inches are expected."],
    ["Impacts", "Excessive runoff may flood creeks."],
    ["What to do", "You should monitor later forecasts and be prepared to act."],
  ]);
  assert.deepEqual(summarize(STORM).map(([l]) => l), ["What", "Danger", "Impacts", "What to do"]);
  assert.match(summarize({ Event: "X", Description: "Just text.\nMore." })[0][1], /^Just text\. More\.$/); // unknown layout: nothing is lost
  assert.deepEqual(summarize({ Event: "X", Headline: "H" }), [["What", "H"]]);
});

test("timing uses the end of the weather, not of the message", () => {
  const t = timing(FLOOD, NOW);
  assert.equal(t.end, Date.parse(FLOOD.Ends));
  assert.equal(Math.round(t.pct), 33);
  assert.equal(timing(STORM, NOW).open, true);
  assert.equal(timing({ ...FLOOD, Onset: "2026-06-11T10:00:00-04:00" }, NOW).state, "future");
  assert.equal(timing({ ...FLOOD, Ends: "2026-06-10T13:00:00-04:00" }, NOW).state, "over");
});

test("doubles, cancelled and test alerts are dropped; most serious first", () => {
  const list = prepare([FLOOD, { ...FLOOD }, { ...FLOOD, ID: "other-zone" }, STORM, { ...STORM, ID: "c", Description: "x", Type: "Cancel" }, { ...STORM, ID: "d", Description: "y", Status: "Test" }]);
  assert.deepEqual(list.map((a) => a.Event), ["Severe Thunderstorm Warning", "Flood Watch"]);
});

test("times", () => {
  const o = { timeZone: "America/New_York", language: "en", hour12: true };
  assert.equal(nb(when(Date.parse("2026-06-10T22:00:00-04:00"), NOW, o)), "10:00 PM");
  assert.equal(nb(when(Date.parse("2026-06-11T19:00:00-04:00"), NOW, o)), "Thu 7:00 PM");
  assert.equal(nb(when(Date.parse("2026-06-25T19:00:00-04:00"), NOW, o)), "Jun 25, 7:00 PM");
});

test("tile: name, time, colour and count", () => {
  const card = makeCard([FLOOD, STORM]);
  const html = nb(card._tileHtml(card._model()));
  assert.match(html, /tile warning/);
  assert.match(html, /Severe Thunderstorm Warning/);
  assert.match(html, /Until 2:30 PM/);
  assert.match(html, /<span class="n">2</);
  assert.doesNotMatch(makeCard([FLOOD])._tileHtml(makeCard([FLOOD])._model()), /class="n"/);
});

test("missing data is never shown as no alerts", () => {
  for (const card of [makeCard(null, {}, "unavailable"), makeCard(null, {}, "2")]) {
    assert.match(card._tileHtml(card._model()), /No alert data/);
    assert.match(card._listHtml(card._model()), /doesn't mean there are no alerts/);
  }
  const none = makeCard([]);
  assert.match(none._listHtml(none._model()), /No active weather alerts/);
});

test("popup: sections, county, bar, full text and links", () => {
  const card = makeCard([FLOOD, STORM], { updated_entity: "sensor.upd" });
  const html = nb(card._listHtml(card._model()));
  assert.match(html, /includes Alpha/);
  assert.match(html, /width:33%/);
  assert.match(html, /Until 2:30 PM \(may be extended\)/);
  assert.match(html, /<b>WHERE<\/b>\nAlpha and Beta\./);
  assert.match(html, /<a href="http:\/\/www\.weather\.gov\/safety\/flood"/);
  assert.match(html, /<b>AREAS<\/b>\nAlpha; Beta; North Gamma/);
  assert.match(nb(card._updatedHtml(NOW)), /Updated 1:58 PM/);
});

test("upcoming alert says when it starts", () => {
  const card = makeCard([{ ...FLOOD, Onset: "2026-06-11T10:00:00-04:00", Ends: "2026-06-11T22:00:00-04:00" }]);
  const html = nb(card._listHtml(card._model()));
  assert.match(html, /Starts Thu 10:00 AM to Thu 10:00 PM/);
  assert.doesNotMatch(html, /class="bar"/);
});

test("alert text is escaped", () => {
  const card = makeCard([{ ...FLOOD, Event: "<img src=x>", Description: "* WHAT...<script>1</script> http://x.y/\"onclick=1", Headline: "" }]);
  const html = card._listHtml(card._model()) + card._tileHtml(card._model());
  assert.doesNotMatch(html, /<img|<script|"onclick/);
});

test("config and entity lookup", () => {
  assert.throws(() => new NwsAlertsCard().setConfig({ radar: "../x" }));
  assert.equal(findEntity({ "sensor.a": { attributes: {} }, "sensor.b": { attributes: { Alerts: [] } } }), "sensor.b");
});
