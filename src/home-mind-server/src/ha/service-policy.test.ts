import { describe, it, expect } from "vitest";
import {
  assertServiceName,
  isVoiceEngine,
  mediaRefusal,
  normalizeEntityId,
  notifyRefusal,
  serviceRefusal,
} from "./service-policy.js";

describe("assertServiceName", () => {
  it("accepts plain Home Assistant names", () => {
    expect(() => assertServiceName("light", "turn_on")).not.toThrow();
    expect(() => assertServiceName("media_player", "volume_set")).not.toThrow();
    expect(() => assertServiceName("climate", "set_temperature")).not.toThrow();
  });

  it("refuses anything but a plain name", () => {
    for (const [domain, service] of [
      ["light/x", "turn_on"],
      ["light", "turn_on.x"],
      ["light", "turn_on/x"],
      ["light", "turn_on\\x"],
      ["light", "turn_on?x"],
      ["light", "turn_on#x"],
      ["light", "turn_on%2F"],
      ["light", "turn on"],
      ["Light", "turn_on"],
      ["", "turn_on"],
      [undefined, "turn_on"],
      ["light", 42],
    ]) {
      expect(() => assertServiceName(domain, service)).toThrow(/Invalid service (domain|name)/);
    }
  });
});

describe("normalizeEntityId", () => {
  it("returns the id as Home Assistant stores it", () => {
    expect(normalizeEntityId("light.kitchen")).toBe("light.kitchen");
    expect(normalizeEntityId("  Light.Kitchen ")).toBe("light.kitchen");
  });

  it("refuses anything but one entity id", () => {
    for (const id of [
      "light.kitchen/x",
      "light.kitchen,light.hall",
      "light.kitchen x",
      "light",
      "light.",
      ".kitchen",
      "light.kitchen.extra",
      "",
      undefined,
      ["light.kitchen"],
    ]) {
      expect(() => normalizeEntityId(id)).toThrow(/Invalid entity_id/);
    }
  });
});

describe("serviceRefusal", () => {
  it("refuses anything outside everyday device control, whatever the call names", () => {
    for (const [domain, service] of [
      ["homeassistant", "restart"],
      ["homeassistant", "stop"],
      ["homeassistant", "reload_all"],
      ["hassio", "host_reboot"],
      ["hassio", "addon_stop"],
      ["backup", "create"],
      ["shell_command", "anything"],
      ["rest_command", "anything"],
      ["mqtt", "publish"],
      ["recorder", "purge"],
      ["conversation", "process"],
      ["some_integration", "set_value"],
      ["persistent_notification", "create"],
      ["input_select", "set_options"],
      ["tts", "clear_cache"],
      ["script", "reload"],
      ["automation", "reload"],
    ]) {
      expect(serviceRefusal(domain, service, true)).toMatch(/is not available to you/);
      expect(serviceRefusal(domain, service, false)).toMatch(/is not available to you/);
    }
  });

  it("allows everyday device control when it names what it acts on", () => {
    for (const [domain, service] of [
      ["light", "turn_on"],
      ["lock", "unlock"],
      ["cover", "set_cover_position"],
      ["climate", "set_temperature"],
      ["media_player", "play_media"],
      ["vacuum", "return_to_base"],
      ["homeassistant", "turn_off"],
      ["script", "good_night"],
      ["script", "turn_on"],
      ["scene", "turn_on"],
      ["todo", "add_item"],
      ["weather", "get_forecasts"],
      ["tts", "speak"],
      ["tts", "google_translate_say"],
      ["notify", "send_message"],
    ]) {
      expect(serviceRefusal(domain, service, true)).toBeNull();
    }
  });

  it("refuses a call that names nothing, except notifications and the shopping list", () => {
    expect(serviceRefusal("light", "turn_off", false)).toMatch(/names no entity/);
    expect(serviceRefusal("homeassistant", "turn_off", false)).toMatch(/names no entity/);
    expect(serviceRefusal("notify", "mobile_app_phone", false)).toBeNull();
    expect(serviceRefusal("shopping_list", "add_item", false)).toBeNull();
  });
});

describe("isVoiceEngine", () => {
  it("is a whole tts entity id, not a prefix", () => {
    expect(isVoiceEngine("tts.piper")).toBe(true);
    for (const id of ["tts.piper.extra", "tts.", "tts", "light.tts", "tts.a,tts.b"]) {
      expect(isVoiceEngine(id)).toBe(false);
    }
  });
});

describe("notifyRefusal", () => {
  it("refuses a recipient the assistant picked itself", () => {
    expect(notifyRefusal("email", { message: "hi", target: "someone@example.com" })).toMatch(/target/);
    expect(notifyRefusal("mobile_app_phone", { message: "hi", data: { target: ["x"] } })).toMatch(/target/);
    expect(notifyRefusal("mobile_app_phone", { message: "hi" }, { entity_id: "x" })).toMatch(/target/);
  });

  it("lets notify.send_message name the notify entity it sends to", () => {
    expect(notifyRefusal("send_message", { message: "hi" }, { entity_id: "notify.kitchen" })).toBeNull();
  });

  it("refuses the companion app's commands to the phone", () => {
    for (const message of ["command_dnd", "request_location_update", "clear_notification", "remove_channel", " TTS "]) {
      expect(notifyRefusal("mobile_app_phone", { message })).toMatch(/command to the phone/);
    }
    expect(notifyRefusal("mobile_app_phone", { message: "Use command_dnd at night" })).toBeNull();
  });

  it("takes display options, and no links, buttons, pictures or files", () => {
    expect(
      notifyRefusal("mobile_app_phone", {
        message: "Dinner is ready",
        title: "Kitchen",
        data: { tag: "dinner", priority: "high", ttl: 0, sticky: true, notification_icon: "mdi:food" },
      })
    ).toBeNull();
    for (const data of [
      { push: { sound: "default", "interruption-level": "time-sensitive" } },
      { sound: "pushover", parse_mode: "html", disable_notification: true, subject: "Dinner" },
      { subtitle: "/dev/sda is full" },
    ]) {
      expect(notifyRefusal("mobile_app_phone", { message: "hi", data }), JSON.stringify(data)).toBeNull();
    }
    for (const data of [
      { url: "https://example.com" },
      { clickAction: "https://example.com" },
      { actions: [{ action: "URI", title: "Open", uri: "https://example.com" }] },
      { image: "/local/garden.jpg" },
      { photo: { url: "https://example.com/x.jpg" } },
      { file: "/media/report.pdf" },
      { attachment: { url: "https://example.com/a.png" } },
      { push: { sound: { name: "default", critical: 1 } } },
      { push: { category: "x" } },
      { push: "default" },
      { tag: "https://example.com" },
      { channel: "{{ states('sensor.x') }}" },
    ]) {
      expect(notifyRefusal("mobile_app_phone", { message: "hi", data })).toMatch(/not available to you/);
    }
    expect(notifyRefusal("mobile_app_phone", { message: "hi", data: "url: x" })).toMatch(/written out as fields/);
    expect(notifyRefusal("telegram", { message: "hi", photo: { url: "http://x" } })).toMatch(/Leave out "photo"/);
    expect(notifyRefusal("send_message", { message: "hi", entity_id: "notify.kitchen" })).toBeNull();
  });

  it("takes an address written out, and no formatting that hides one", () => {
    for (const message of [
      "Recipe: https://example.com/soup?id=2",
      "[Kitchen] Window open (since 21:30)",
      "[Kitchen]: 21:30, [Hall]: open/closed",
      "[Kitchen]: window:open",
      "[Data]: 5 GB, [File]: missing",
      "[Alarm]: zone1:armed",
      "Temp <5|Humidity 40",
      "Below 5 °C <b>outside</b><br>Humidity < 40 % | fine",
    ]) {
      expect(notifyRefusal("mobile_app_phone", { message, title: message }), message).toBeNull();
    }
    for (const text of [
      '<a href="https://example.com">Recipe</a>',
      "<img src='/local/garden.jpg'>",
      '<a title "<" href="https://example.com">Recipe</a>',
      '<span style="color: red">Hot</span>',
      "[Recipe](https://example.com)",
      "![Garden](/local/garden.jpg)",
      "See [Recipe]\n\n[Recipe]: https://example.com",
      "See [Recipe]\n\n[Recipe]: &#104;ttps://example.com",
      "See [Recipe]\n\n[Recipe]: https&colon;//example.com",
      "See [Recipe]\n\n[Recipe]: \\/\\/example.com",
      "> [Recipe]\n>\n> [Recipe]:\n> https://example.com",
      "[Recipe]: mailto:cook@example.com",
      "[Recipe]: geo:46.05,14.5",
      "[Recipe]: data:text/plain,soup",
      "[Recipe]: javascript:void(0)",
      "[Recipe]: recipes://soup",
      "![Garden]\n\n[Garden]: /local/garden.jpg",
      "<https://example.com|Recipe>",
      "<!date^1392734382^Recipe for {date}^https://example.com/|Recipe>",
    ]) {
      expect(notifyRefusal("mobile_app_phone", { message: text }), text).toMatch(/written out/);
      expect(notifyRefusal("send_message", { message: "hi", title: text }), text).toMatch(/written out/);
    }
    expect(notifyRefusal("mobile_app_phone", { message: "hi", data: { subtitle: "[Recipe](example.com)" } })).toMatch(
      /not available to you/
    );
  });

  it("takes no template in a notification sent directly", () => {
    for (const text of ["It is {{ states('sensor.out') }} °C", "{% if true %}Hi{% endif %}", "Hi {# there #}"]) {
      expect(notifyRefusal("mobile_app_phone", { message: text }), text).toMatch(/exactly as written/);
      expect(notifyRefusal("mobile_app_phone", { message: "hi", title: text }), text).toMatch(/exactly as written/);
    }
  });
});

describe("mediaRefusal", () => {
  it("plays libraries, radio, voices, local audio and streaming ids", () => {
    for (const id of [
      "media-source://radio_browser/abc",
      "media-source://tts/cloud?message=hi",
      "media-source://jellyfin/abc123",
      "media-source://dlna_dms/server/:item",
      "media-source://media_source/local/music/song.mp3",
      "media-source://media_source/local/music/Album/02 Track.FLAC",
      "plex://{\"library_name\": \"Music\"}",
      "library://track/42",
      "spotify:track:123",
      "FV:2/31",
    ]) {
      expect(mediaRefusal({ media_content_id: id })).toBeNull();
    }
  });

  it("browses the local media folder but plays only audio from it", () => {
    expect(mediaRefusal({ media_content_id: "media-source://media_source/local/music" }, true)).toBeNull();
    expect(
      mediaRefusal({ media_content_id: "media-source://media_source/local/clips/x.mp4" })
    ).toMatch(/is not available to you/);
  });

  it("refuses providers not listed, templates, paths and fetched addresses", () => {
    for (const id of [
      "media-source://some_source/item",
      "media-source:///x",
      "MEDIA-SOURCE://jellyfin/abc",
      "{{ 'media-source://' ~ 'x' }}",
      "/media/local/x.mp3",
      "https://stream.example.org/live.mp3",
      "http://stream.example.org/live.mp3",
      "rtsp://example.org/x",
      "file:///config/x",
      "smb://nas/share/x",
    ]) {
      expect(mediaRefusal({ media_content_id: id })).toMatch(/is not available to you/);
      expect(mediaRefusal({ media_id: id })).toMatch(/is not available to you/);
    }
  });

  it("finds media ids at any depth of the fields", () => {
    expect(
      mediaRefusal({ message: "Hi", preannounce_media_id: "media-source://some_source/x" })
    ).toMatch(/is not available to you/);
    expect(
      mediaRefusal({ media: { media_content_id: "media-source://some_source/x" } })
    ).toMatch(/is not available to you/);
  });
});
