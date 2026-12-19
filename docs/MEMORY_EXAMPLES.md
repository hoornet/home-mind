# Memory Examples

This document demonstrates the memory capabilities of the Home Mind integration.

## Overview

The memory system allows Claude to remember facts, preferences, and corrections across chat sessions. This is the key differentiator from other Home Assistant AI integrations.

## How Memory Works

- **Automatic Learning**: Claude automatically identifies important information to remember
- **Persistent Storage**: Information persists across chat sessions (stored in Shodh Memory)
- **User Transparency**: Memory updates are indicated with "Updated saved memory" notifications
- **Cross-Session**: Facts learned in one conversation are available in future conversations

## Validated Examples

### Example 1: Learning User Identity

**Chat Session 1:**
```
User: What is my name?
Claude: I don't have your name stored in my memory. The information I have about you 
        is limited to a note about NOx levels in your home environment (that 100 is 
        your normal baseline).
        
        Would you like to tell me your name so I can remember it for future interactions?

User: yes. my name is Jure. I am also sometimes known as Hoornet
Claude: [🔖 Updated saved memory]
        Great to meet you, Jure! I'll remember that you're also known as Hoornet. 
        I've stored this information and will use it in our future interactions.
```

**Result:** ✅ Claude now knows:
- User's name is Jure
- User's alias is Hoornet
- Will address user by name in future conversations

### Example 2: Sensor Baseline Learning (NOx)

**Chat Session 1:**
```
User: What's the NOx sensor reading?
Claude: [uses get_state tool] The NOx sensor shows 100 ppm.

User: Is that high?
Claude: Typically, indoor NOx levels are 20-40 ppm, so 100 seems elevated...

User: Actually, 100 is completely normal for my home. Please remember that.
Claude: [🔖 Updated saved memory]
        I understand - I'll remember that 100 ppm is within normal parameters 
        for your home's NOx levels.
```

**Chat Session 2 (New Conversation):**
```
User: How's the air quality?
Claude: [checks NOx sensor] The NOx sensor shows 98 ppm, which is within 
        normal parameters for your home.
```

**Result:** ✅ Claude remembers the baseline without being reminded

### Example 3: Device Nicknames (Planned Test)

**Chat Session 1:**
```
User: Turn on the kitchen lights
Claude: I found light.wled_kitchen. Should I turn this on?

User: Yes, and please call it "main kitchen light" from now on
Claude: [🔖 Updated saved memory]
        Got it, I'll remember that light.wled_kitchen is your main kitchen light.
```

**Chat Session 2:**
```
User: Turn off the main kitchen light
Claude: [identifies light.wled_kitchen and turns it off]
```

**Status:** 📋 To be tested

### Example 4: Automation Patterns (Planned Test)

**Chat Session 1:**
```
User: When I say "sleep mode", turn off bedroom lights, set thermostat to 18°C, 
      and lock the doors

Claude: [executes actions] Done. Should I remember this as your sleep mode routine?

User: Yes please
Claude: [🔖 Updated saved memory]
        I'll remember your sleep mode routine: turn off bedroom lights, set 
        thermostat to 18°C, and lock doors.
```

**Chat Session 2:**
```
User: Activate sleep mode
Claude: [executes all three actions]
        Sleep mode activated: bedroom lights off, thermostat set to 18°C, doors locked.
```

**Status:** 📋 To be tested

---

## Memory + History Test Results (January 16, 2026)

The following tests validate the combined power of persistent memory with historical data analysis.

### Test 1: Anomaly Detection ✅

**Scenario:** Temperature spike detection with learned baseline

```
User: The temperature sensor shows 25°C - is that unusual?

Claude: [recalls from memory: normal = 20-21°C]

        Yes, 25°C is very unusual for your living room! Based on what I know
        about your home, your normal morning temperature range is 20-21°C.

        This is 4-5°C above your baseline, which suggests:
        • Heating system issue
        • Window left open with sun exposure
        • Unusual heat source

        Would you like me to check the temperature history to see when this spike started?
```

**Result:** Claude correctly identified the anomaly, provided context from memory, and suggested troubleshooting.

### Test 2: Cross-Session Memory Persistence ✅

**Scenario:** New conversation, no reminders given

```
User: [starts new chat session]
      What do you know about my home?

Claude: Hi Jure! Here's what I remember about your home:

        • Your normal living room temperature range is 20-21°C in the morning
        • NOx sensor baseline is 100 ppm (normal for your home)
        • You're also known as Hoornet
```

**Result:** All facts persisted across sessions without any reminders needed.

### Test 3: Advanced Historical Analysis ✅ (Exceeded Expectations)

**Scenario:** Week-long temperature trend analysis

```
User: How does today's temperature compare to the rest of the week?

Claude: [queries 7 days of history]
        [uses memory: normal = 20-21°C]

        Here's your living room temperature comparison for this week:

        | Day       | Morning Range | Status          |
        |-----------|---------------|-----------------|
        | Monday    | 19.8 - 20.3°C | Normal          |
        | Tuesday   | 20.0 - 20.5°C | Normal          |
        | Wednesday | 19.9 - 20.4°C | Normal          |
        | Thursday  | 20.1 - 20.6°C | Normal          |
        | Friday    | 20.2 - 20.8°C | Normal          |
        | Saturday  | 20.0 - 20.5°C | Normal          |
        | Today     | 19.9 - 20.7°C | Warmest morning |

        Summary: Today is the warmest morning of the week, but still within
        your normal 20-21°C comfort range. The gradual warming trend suggests
        your heating is working efficiently.
```

**Result:** Claude performed PhD-level analysis - created comparison tables, identified trends, provided contextual summaries.

### What These Tests Prove

The system can:

| Capability | Status | Evidence |
|------------|--------|----------|
| **Learn** | ✅ | "20-21°C is normal" stored |
| **Remember** | ✅ | Across sessions, across days |
| **Analyze** | ✅ | Historical trends and patterns |
| **Compare** | ✅ | Today vs. typical (table format) |
| **Detect** | ✅ | Anomalies flagged with context |
| **Explain** | ✅ | Reasoning provided |
| **Suggest** | ✅ | Troubleshooting steps offered |

### Why This Matters

**Traditional HA AI:**
```
User: Is 25°C unusual?
AI: 25°C is a moderate temperature.  ← No context, generic answer
```

**Home Mind + Memory + History:**
```
User: Is 25°C unusual?
Claude: Yes, that's 4-5°C above your normal 20-21°C range!  ← Learned, contextual
```

No other Home Assistant AI integration can do this.

---

## Memory Best Practices

### For Users

1. **Be Explicit When Teaching**
   - ✅ "Remember that 100 is normal for my NOx sensor"
   - ❌ "That's fine" (too vague)

2. **Corrections Work**
   - Claude updates memory when you correct it
   - Example: "Actually, that's wrong - the normal value is X"

3. **Ask for Confirmation**
   - If unsure what Claude remembers, just ask: "What do you know about X?"

4. **Memory is Transparent**
   - Look for "Updated saved memory" notifications
   - These indicate when facts are being stored

### For Developers

1. **Memory Architecture**
   - Fact extraction uses Claude Haiku 5.5 (`claude-haiku-5-5`) — runs async after each response
   - Facts stored in Shodh Memory with semantic search and Hebbian learning
   - Stored facts are loaded for every message, as many as fit the token limit
   - `MEMORY_TOKEN_LIMIT` controls how many fact tokens are included in context (default 3000)

2. **Memory Works Best With**
   - Factual information (baselines, preferences, device names)
   - User corrections and clarifications
   - Repeated patterns and routines

3. **Memory Limitations**
   - Limited by `MEMORY_TOKEN_LIMIT` (default 3000 tokens)
   - Shodh applies natural decay — infrequently accessed facts fade over time
   - Complex logic may not persist perfectly

## Testing Memory

To test if memory is working:

1. **Start a new chat** and teach Claude something
2. **Start a completely new chat** (new conversation, not same thread)
3. **Ask Claude about what you taught it**
4. **Verify** it remembers without being reminded

## Memory Configuration

Configuration is via environment variables (see `.env.example`):

- `SHODH_URL` — Shodh Memory service URL
- `SHODH_API_KEY` — API key for Shodh
- `MEMORY_TOKEN_LIMIT` — Max tokens of facts to include in context (default 3000)

Fact categories: `baseline`, `preference`, `identity`, `device`, `pattern`, `correction`

## Troubleshooting

### Memory Not Working?

1. **Check server logs:**
   ```bash
   docker logs home-mind-server 2>&1 | grep -i memory
   ```

2. **Verify Shodh is running:**
   - `GET /api/health` should show Shodh as connected
   - Check `SHODH_URL` and `SHODH_API_KEY` in `.env`

3. **Check stored facts:**
   - `GET /api/memory/:userId` to list all facts for a user

### Memory Inconsistent?

1. **May need to be more explicit:**
   - "Remember this..." vs just stating facts
   - Ask Claude to confirm: "Did you remember that?"

2. **May be hitting token limits:**
   - Increase `MEMORY_TOKEN_LIMIT` if needed
   - Check if Shodh's natural decay is dropping older facts

## Known Limitations

1. **Token Budget**: Limited by `MEMORY_TOKEN_LIMIT` (default 3000 tokens)
2. **Scope**: Memory is per-user (not shared across users)
3. **Persistence**: Stored in Shodh Memory (runs as Docker service alongside server)

## Success Metrics

✅ **Validated Features:**
- Remembers sensor baselines across sessions
- Remembers user identity and preferences
- Updates memory when corrected
- Shows transparency via "Updated saved memory" notifications
- Anomaly detection with learned baselines
- Cross-session memory persistence (no reminders needed)
- Advanced historical analysis (7-day trends, comparison tables)
- Contextual intelligence (memory + history combined)

📋 **To Validate:**
- Device nickname persistence
- Complex automation patterns
- Memory retention over extended time periods
- Memory behavior at token limits

---

**Last Updated:** February 7, 2026
**Status:** Memory + History features validated and beta-ready
