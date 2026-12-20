import { describe, it, expect } from "vitest";
import { describeToolCall, describeToolFailure, describeToolInput } from "./log-input.js";

describe("describeToolInput", () => {
  it("shows what was called, without the code", () => {
    const shown = describeToolInput("call_service", {
      domain: "lock",
      service: "unlock",
      entity_id: "lock.front_door",
      data: { code: 4711, transition: 2 },
    });
    expect(shown).not.toContain("4711");
    expect(shown).toContain('"entity_id":"lock.front_door"');
    expect(shown).toContain('"transition":2');
  });

  it("finds a code at any depth and in data sent as text", () => {
    for (const data of [
      { steps: [{ data: { Code: "4711" } }] },
      JSON.stringify({ code: "4711" }),
      JSON.stringify([{ data: JSON.stringify({ pin: "4711" }) }]),
      '{"code": "4711"',
      { user_code: "4711", usercode: 4711, variables: { door_pin: "4711", alarm_code: ["1", "4711"] } },
      { code: '{{ "4711" }}' },
    ]) {
      expect(describeToolInput("call_service", { data })).not.toContain("4711");
    }
  });

  it("leaves ordinary text that only mentions a code alone", () => {
    expect(describeToolInput("search_entities", { query: "postcode sensor" })).toBe('{"query":"postcode sensor"}');
  });

  it("does not take a shopping list for a pin", () => {
    expect(describeToolInput("call_service", { data: { shopping: "milk" } })).toContain("milk");
  });

  it("finds a PIN written digit by digit", () => {
    expect(describeToolInput("call_service", { data: { message: "Your PIN is 4 7 1 1" } })).not.toContain("4 7 1 1");
  });

  it("finds a code whose name is written as one word or in plain text", () => {
    for (const data of [{ passWord: "4711" }, { doorPINValue: "4711" }, "The door code is 4711", "Use 4711 as the door code", "Your door code for the garage door is 4711", "doorPINValue: 4711", '"code: 4711"', { userPin: "4711" }, { userpin: "4711" }, { userPIN: 4711 }, "code: 4711", "entity_id: lock.door\nuserPin: 4711"]) {
      expect(describeToolInput("call_service", { data })).not.toContain("4711");
    }
  });

  it("hides what is written into a text helper, and into a number named after a code", () => {
    const data = { value: "4711" };
    for (const input of [
      { domain: "input_text", service: "set_value", entity_id: "input_text.door_code", data },
      { domain: "input_text", service: "set_value", entity_id: "input_text.garaza", data: JSON.stringify(data) },
      { domain: "text", service: "set_value", data: { ...data, device_id: "abc" } },
      { domain: "input_number", service: "set_value", entity_id: "input_number.alarm_pin", data: { value: 4711 } },
      { action: [{ action: "input_text.set_value", target: { entity_id: "input_text.x" }, data }] },
      { domain: "input_number", service: "set_value", entity_id: "input_number.garage_pin2", data: { value: 4711 } },
      { domain: "scene", service: "apply", data: { entities: { "input_text.garage": "4711" } } },
      { domain: "scene", service: "apply", data: { entities: { "input_text.garage": { state: "4711" } } } },
      { domain: "input_number", service: "set_value", entity_id: "input_number.doorpin2", data: { value: 4711 } },
      { domain: "input_number", service: "set_value", entity_id: "input_number.garage_2pin", data: { value: 4711 } },
      { domain: "input_number", service: "set_value", entity_id: "input_number.userPin", data: { value: 4711 } },
      { action: '[{"service":"input_\\u0074ext.set_value","data":{"value":"4711"}}]' },
      { domain: "text", service: "set_value", data: JSON.stringify(JSON.stringify({ value: "4711" })) },
      { domain: "scene", service: "apply", data: "entities:\n  input_text.garage: 4711" },
      { action: "service: input_text.set_value\ndata:\n  value: 4711" },
      { action: JSON.stringify([{ service: "input_text.set_value", data }]) },
    ]) {
      const shown = describeToolInput("call_service", input);
      expect(shown).not.toContain("4711");
      expect(shown).toContain("(not logged)");
    }
  });

  it("still shows the value of any other number", () => {
    const input = { domain: "input_number", service: "set_value", entity_id: "input_number.spin_speed", data: { value: 21 } };
    expect(describeToolInput("call_service", input)).toContain('"value":21');
  });

  it("does not show what the user wants forgotten", () => {
    expect(describeToolInput("forget_memory", { query: "User's dog is called Fido" })).not.toContain("Fido");
  });
});

describe("describeToolFailure", () => {
  const refused = new Error("HA API error 400: Invalid code 4711");

  it("drops Home Assistant's words when the call had a code", () => {
    expect(describeToolFailure("call_service", { data: { code: "4711" } }, refused)).toBe("HA API error 400");
  });

  it("keeps the reason of any other failure", () => {
    expect(describeToolFailure("call_service", { data: { codec: "aac" } }, new Error("HA API error 400: extra keys"))).toBe(
      "HA API error 400: extra keys"
    );
    expect(describeToolFailure("call_service", { data: { code: "4711" } }, new Error("lock.door is not exposed"))).toBe(
      "lock.door is not exposed"
    );
  });

  it("does not quote an answer it could not read", () => {
    expect(describeToolFailure("get_state", {}, new SyntaxError('Unexpected token, "4711" is not valid JSON'))).not.toContain("4711");
  });
});

describe("describeToolCall", () => {
  it("shows how a call arrived, not its arguments", () => {
    const call = { index: 0, id: "c1", function: { name: "call_service", arguments: '{"code":"4711"}' }, extra_content: { x: "sig" } };
    expect(describeToolCall(call)).toBe("call_service index=0 id=c1 arguments=15 characters with extra_content");
    expect(describeToolCall({ index: 1 })).toContain("(no name) index=1");
  });
});
