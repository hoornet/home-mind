import { describe, expect, it } from "vitest";
import { forAssistant } from "./assistant-view.js";

describe("forAssistant", () => {
  it("takes credentials out of a state and keeps the rest", () => {
    const state = {
      entity_id: "sensor.garden",
      state: "idle",
      attributes: {
        access_token: "abc123",
        entity_picture: "/api/picture/garden?token=abc123",
        friendly_name: "Garden",
        brand: "Reolink",
        motion_detection: true,
      },
      context: { id: "01J", user_id: null },
    };
    expect(forAssistant(state)).toEqual({
      entity_id: "sensor.garden",
      state: "idle",
      attributes: { friendly_name: "Garden", brand: "Reolink", motion_detection: true },
      context: { id: "01J", user_id: null },
    });
    expect(state.attributes.access_token).toBe("abc123");
  });

  it("takes coordinates out of people, trackers and zones", () => {
    const states = [
      { entity_id: "person.ana", state: "home", attributes: { latitude: 46.05, longitude: 14.5, gps_accuracy: 12, source: "device_tracker.ana_phone" } },
      { entity_id: "zone.home", state: "2", attributes: { latitude: 46.05, longitude: 14.5, radius: 100, friendly_name: "Home" } },
    ];
    expect(forAssistant(states)).toEqual([
      { entity_id: "person.ana", state: "home", attributes: { source: "device_tracker.ana_phone" } },
      { entity_id: "zone.home", state: "2", attributes: { radius: 100, friendly_name: "Home" } },
    ]);
  });

  it("finds credentials by name and by shape, at any depth", () => {
    expect(
      forAssistant({
        changed_states: [{ attributes: { entity_picture_local: "/api/media_player_proxy/x?token=1&cache=2", api_key: "k" } }],
        service_response: { "media_player.x": { picture: "/api/image/serve/x?authSig=abc", title: "Song" } },
      })
    ).toEqual({ changed_states: [{ attributes: {} }], service_response: { "media_player.x": { title: "Song" } } });
  });

  it("takes out logins written into addresses, and places written as values", () => {
    expect(
      forAssistant({
        attributes: {
          stream: "rtsp://admin:pw@10.0.0.9:554/stream1",
          still: "http://10.0.0.9/snap.jpg?user=admin&password=pw",
          signed: "https://example.com/x?sig=abc",
          origin: "46.0512,14.5051",
          location: "46.05,14.50",
          gps: [46.05, 14.5],
          friendly_name: "Garden",
          stream_path: "rtsp://10.0.0.9:554/stream1",
          version: "21.2",
        },
      })
    ).toEqual({ attributes: { friendly_name: "Garden", stream_path: "rtsp://10.0.0.9:554/stream1", version: "21.2" } });
  });

  it("takes out places kept as a list or under short names", () => {
    expect(
      forAssistant({
        entity_id: "sensor.phone_geocoded_location",
        attributes: {
          Location: [46.0512, 14.5051],
          last_locations: [[46.0512, 14.5051], [46.05, 14.51]],
          gps_position: ["46.0512", "14.5051"],
          place: { lat: 46.0512, lng: 14.5051, name: "Park" },
          centre: "[46.0512, 14.5051]",
          track: "46.0512, 14.5051, 300",
          position: [46.0512, 14.5051],
          last_known_position: [46.0512, 14.5051],
          location2: [46.0512, 14.5051],
          "Last Location": [46.0512, 14.5051],
          "home-gps": [46.0512, 14.5051],
          "Home Latitude": 46.0512,
          home_latitude: 46.0512,
          homeLongitude: 14.5051,
          geoLocation: { point: [46.0512, 14.5051] },
          Locality: "Ljubljana",
        },
      })
    ).toEqual({
      entity_id: "sensor.phone_geocoded_location",
      attributes: { last_locations: [], place: { name: "Park" }, geoLocation: {}, Locality: "Ljubljana" },
    });
  });

  it("keeps lists of numbers that are no place", () => {
    const attributes = {
      xy_color: [0.32, 0.33],
      hs_color: [30.5, 80.2],
      current_position: 40,
      position: [2, 3],
      last_position: [25512.5, 24310.2],
      ptz_position: [0.5, 0.1],
      composition: [20.5, 79.5],
      disk_allocation: [40.5, 59.5],
      geometry: [1.5, 2.5],
      locations: ["Kitchen", "Hall"],
      Location: "N/A",
    };
    expect(forAssistant({ attributes })).toEqual({ attributes });
  });

  it("keeps entity ids, counts and flags whose names only sound secret", () => {
    const answer = {
      "calendar.secretary": { events: [{ summary: "Dentist" }] },
      "calendar.secret_santa": { events: [] },
      attributes: { total_tokens: 1200, token_count: 5, password_required: false },
    };
    expect(forAssistant(answer)).toEqual(answer);
  });

  it("leaves everything an answer needs", () => {
    const light = {
      entity_id: "light.kitchen",
      state: "on",
      attributes: { supported_color_modes: ["rgbw"], brightness: 200, effect_list: ["Rainbow"], friendly_name: "Kitchen" },
    };
    expect(forAssistant(light)).toEqual(light);
    expect(forAssistant("Tokens of appreciation")).toBe("Tokens of appreciation");
    expect(forAssistant(null)).toBeNull();
  });
});
