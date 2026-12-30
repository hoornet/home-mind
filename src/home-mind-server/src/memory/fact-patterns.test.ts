import { describe, it, expect } from "vitest";
import { matchesGarbagePattern, filterFacts } from "./fact-patterns.js";

describe("memory meta-facts (tombstones)", () => {
  // All three of these were observed in a real user's memory after using forget_memory.
  it("drops a tombstone left behind by forgetting", () => {
    expect(
      matchesGarbagePattern(
        "You previously asked me not to retain your test canary word, and I do not retain it."
      )
    ).toMatch(/meta-fact/);
  });

  it("drops 'no longer wants X remembered'", () => {
    expect(
      matchesGarbagePattern("User no longer wants their test canary word remembered")
    ).toMatch(/meta-fact/);
  });

  it("drops a record of a confirmed deletion", () => {
    expect(
      matchesGarbagePattern(
        "You confirmed deletion of the bedroom cooling automation that ran at 20:00 when the temperature exceeded 22°C."
      )
    ).toMatch(/meta-fact/);
  });

  it("drops a record of what the user asked to forget", () => {
    expect(
      matchesGarbagePattern("User asked me to forget their preferred bedroom temperature")
    ).toMatch(/meta-fact/);
  });

  it("drops a record of the assistant deleting a memory", () => {
    expect(matchesGarbagePattern("The assistant deleted the memory about the canary word")).toMatch(
      /meta-fact/
    );
  });
});

describe("real facts survive the meta-fact filter", () => {
  // Taken verbatim from a real memory store — this is the regression set that keeps
  // the pattern honest, because MemoryCleanupJob applies it retroactively to
  // everything already stored. A false positive here deletes a real memory.
  const realFacts = [
    "User prefers the bedroom at 18°C.",
    "User wants the bathroom fan to run for 15 minutes when presence is detected.",
    "User wants the kitchen lights to turn on daily at 19:00.",
    "User wants the kitchen LED strip to turn on together with the TV lights.",
    "For evening ambient lighting, user prefers the living room at 20% brightness and the kitchen LED strip at 15%, triggered 30 minutes before sunset.",
    "A VOC reading of 100 and a NOx reading of 100 are normal for this home.",
    "For the bedroom, PM1.0, PM2.5, PM4.0 and PM10 readings of about 1 µg/m³ are normal.",
    "Burning incense can explain elevated particulate matter.",
    "User prefers cooling to 20°C between 20:00 and 22:00 when the bedroom exceeds 22°C, while home.",
    "User prefers 24-hour time.",
    "User's name is Alex",
    "User asked to be called Lexi",
  ];

  it.each(realFacts)("keeps: %s", (fact) => {
    expect(matchesGarbagePattern(fact)).toBeNull();
  });

  it("keeps a genuine fact phrased as a request to remember", () => {
    // The pattern must not fire on positive remember/retain — only on negated forms.
    expect(
      matchesGarbagePattern("User asked me to remember that 100 ppm is normal for their NOx sensor")
    ).toBeNull();
  });

  it("keeps a reminder, which is not a deletion", () => {
    expect(matchesGarbagePattern("User wants to be reminded to water the plants")).toBeNull();
  });

  it("keeps a fact that merely contains 'not'", () => {
    expect(
      matchesGarbagePattern(
        "The air conditioner's climate mode does not prove it is physically running."
      )
    ).toBeNull();
  });
});

describe("filterFacts", () => {
  it("separates tombstones from real facts", () => {
    const { kept, skipped } = filterFacts([
      { content: "User prefers the bedroom at 18°C." },
      { content: "User no longer wants their canary word remembered" },
    ]);

    expect(kept).toHaveLength(1);
    expect(kept[0].content).toContain("18°C");
    expect(skipped).toHaveLength(1);
    expect(skipped[0].reason).toMatch(/meta-fact/);
  });
});

describe("codes and passwords", () => {
  it("never keeps one", () => {
    for (const content of [
      "The alarm code is 4711",
      "User's garage door PIN is 1234",
      "Wifi password is hruska",
      "The Wi-Fi password: blue-elephant",
      "Koda za vrata je 4711",
      "Geslo za wifi je hruska",
      "Šifra alarma je 1 2 3 4",
      "The front door code was changed to 2580",
      "The gate code = 9090",
      "The PIN for my phone is 1234",
      "The code for the garden shed is 1234",
      "User uses blue-elephant as the Wi-Fi password",
      "Set 4711 as the alarm code",
      "To open the side gate you punch in 2580",
      "The Wi-Fi passphrase is correct horse battery staple",
      "The garage passcode is 8642",
      "The alarm is 4711",
      "Alarm je 4711.",
      "The front door is 2580 for guests",
      "The gate opens with 2580",
      "Vrata se odprejo s 2580",
      "You disarm the alarm with 47 11",
      "The keypad combination is 2580",
      "The safe combination is 12-34-56",
      "The guest network key is hunter2x",
      "Our Wi-Fi is blue-elephant-22",
      "User uses blue-elephant as the Wi-Fi password for guests",
      "The Wi-Fi password for guests: hunter2",
      "Der Alarmcode lautet 8352",
      "Der Türcode ist 4711",
      "Das WLAN-Passwort ist hunter2",
      "Le code de la porte est 4711",
      "Le mot de passe du Wi-Fi est hunter2",
      "El código de la puerta es 4711",
      "La contraseña del wifi es hunter2",
      "Il codice della porta è 4711",
      "The Wi-Fi password:12monkeys",
      "The Wi-Fi password=42elephants",
      "Wifi geslo:12opic",
      "The alarm code:15",
      "The Wi-Fi password for floor 2: elephant",
      "User set the alarm code to 4711",
      "User changed the Wi-Fi password to hunter2",
      "4711 is the front door code",
      "4711 opens the front door",
      "Use 4711 to open the gate",
      "The pin is set to 9876 for the alarm",
      "Koda alarma je spremenjena na 4711",
      "Der Code für die Haustür ist 4711",
      "Haustürcode 4711",
      "Der WLAN-Schlüssel ist hunter2x9",
    ]) {
      expect(matchesGarbagePattern(content, 0.9), content).toBe("a code or password");
    }
  });

  it("keeps a fact that only mentions one", () => {
    for (const content of [
      "The garage gate has a keypad code",
      "The alarm code changes every month",
      "Uporabnik ima rad Škodo Octavio",
      "Kodi runs on the living room TV",
      "User prefers 21 degrees in the bedroom",
      "The dog is called Pina",
      "Error code E4 is normal for the heat pump",
      "Koda napake E4 je normalna",
      "User's postal code is 1000",
      "The area code is 01",
      "The QR code is on the router",
      "Pin 4 on the ESP32 is the relay",
      "The PIN of the ESP board is GPIO4",
      "The garage door error code is E4",
      "Koda napake za vrata je E4",
      "Koda napake alarma je 100",
      "The Wi-Fi QR code is on the fridge",
      "The postal code for the garage is 1000",
      "The relay pin is 12",
      "Pin za rele je 12",
      "The password manager is Bitwarden",
      "User prefers changing the door code every 180 days",
      "User changes the Wi-Fi password every 180 days",
      "User uses Bitwarden as the password manager",
      "The router serves as the Wi-Fi access point",
      "Enter the living room through the hallway",
      "User types 120 words per minute",
      "User likes to enter 220 degrees for baking bread",
      "User works as a code reviewer",
      "The ESP32 uses GPIO4 as the relay pin",
      "The alarm is an Ajax",
      "The garage is 2000 mm wide",
      "The network is 1000 Mbps",
      "The network is 192.168.10.0/24",
      "Our Wi-Fi is slow upstairs",
      "The Wi-Fi key is printed on the router",
      "The garage key is under the mat",
      "The blinds open with 1000 lux",
      "The door opens at 07:30 and closes at 22:00",
      "The door sensor threshold is 1500",
      "Der Fehlercode ist 404",
      "Die Tür ist grün",
      "Le code postal est 75001",
      "El código postal es 28001",
      "Il codice postale è 20121",
      "Le code d'erreur de la porte est 404",
      "La porte est bleue",
      "The front door has a keypad code and the alarm arms at 22:30",
      "The gate has a keypad code; quiet hours are 22:00 to 06:00",
      "The door code changes at 22:30",
      "User changed the postal code to 1000",
      "1000 is the postal code",
      "2019 is the year the family moved in",
      "User wants to change the Wi-Fi password to something longer",
      "Der Haustürschlüssel ist unter der Matte",
      "At 1000 lux the blinds open",
      "The meeting is in room 2041 to open the talk",
    ]) {
      expect(matchesGarbagePattern(content, 0.9), content).toBeNull();
    }
  });
});
