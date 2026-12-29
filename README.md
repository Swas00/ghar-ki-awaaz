# 🏡 Ghar Ki Awaaz

**Everyone in the family speaks in their own language. Everyone hears it in theirs.**

Nani speaks Odia. Her grandson in Bengaluru reads English. Mausi in Chennai thinks in Tamil. Calls get awkward, so they happen less.

Ghar Ki Awaaz is a family voice-note room built on **Sarvam AI**:

- 🎙️ **Speak in your language.** Saaras transcribes your voice note.
- 🌐 **Everyone reads it in theirs.** Mayura translates it for every language in the family.
- 🔊 **Everyone hears it in theirs.** Bulbul reads it aloud in the listener's language, in a voice matching the sender.
- 📞 **"Who should I call today?"** Sarvam 105B reads the family's recent notes and suggests who to call, what to ask (*"How did Nani's knee check-up go?"*) and a first line to say in *their* language, which Bulbul can speak so you can practise it.
- 📖 **"This week in our family."** Sarvam 105B turns the week's voice notes into a short scrapbook story in your language, narrated by Bulbul.
- 💛 **"Someone may need you today."** Sarvam Prism reads every new message and returns calibrated probabilities for *does this person need a check-in?*, the topic (health, emergency, loneliness…) and how urgent a call is. Worrying messages get a gentle badge, the family sees an alert, and the call suggestion puts that person first.
- 🗣️ **The whole app speaks your language.** Buttons, menus and hints are translated by Mayura into each member's language (cached once per language), so Nani never has to read English.
- 👵 **Big & auto-read mode** for elders: large text, and new messages are read aloud automatically.

> Built for the **Sarvam Year-End Hackathon 2026**, track **Resolution 06: Call Family More**.

🎬 **Demo video (92 s, with real Sarvam audio):** [watch it in the browser](https://ghar-ki-awaaz.vercel.app/demo.mp4) · **Live:** [ghar-ki-awaaz.vercel.app](https://ghar-ki-awaaz.vercel.app)

---

## Sarvam AI products used

| Product | Where in the code | What it does here |
|---|---|---|
| **Saaras** (`saaras:v4`) speech-to-text | [`src/lib/sarvam.ts` → `transcribe`](src/lib/sarvam.ts), [`/api/messages/voice`](src/app/api/messages/voice/route.ts) | Transcribes voice notes in the speaker's language (falls back to auto-detect) |
| **Mayura** (`mayura:v1`) translation | [`translate`](src/lib/sarvam.ts), [`/api/messages/*`](src/app/api/messages), [`/api/tts`](src/app/api/tts/route.ts), [`/api/ui`](src/app/api/ui/route.ts), [`/api/nudge`](src/app/api/nudge/route.ts) | Translates each message into every family language (formal register for Indian languages so elders get pure native script); auto-detects typed language; translates the app's own interface; puts the call opener into the callee's language |
| **Bulbul** (`bulbul:v4-flash`, falls back to `bulbul:v3`) text-to-speech | [`speak`](src/lib/sarvam.ts), [`/api/tts`](src/app/api/tts/route.ts), [`/api/speak`](src/app/api/speak/route.ts), [`/api/journal`](src/app/api/journal/route.ts) | "Hear in my language", spoken call openers, narrated weekly journal |
| **Sarvam Prism** (`sarvam-prism`) Decisions API | [`decide`](src/lib/sarvam.ts), [`src/lib/insight.ts`](src/lib/insight.ts), called from [`/api/messages/*`](src/app/api/messages) | Yes/no concern probability, topic choice and urgency score for every message; drives the "may need you" alert and the call-nudge priority |
| **Sarvam 105B** (`sarvam-105b`) chat completions, JSON mode | [`chatJSON`](src/lib/sarvam.ts), [`/api/nudge`](src/app/api/nudge/route.ts), [`/api/journal`](src/app/api/journal/route.ts) | Call nudges and the family memory journal, written in the reader's language |
| **Dictate** | [`dictate`](src/lib/sarvam.ts), [`/api/dictate`](src/app/api/dictate/route.ts) | Speak instead of typing; you get a clean message to check before sending, with family names as vocabulary |
| **Document AI** | [`startParse`](src/lib/sarvam.ts), [`/api/letter`](src/app/api/letter/route.ts) | Photograph a letter or prescription and read or hear it in your language (same-language text is shown exactly as written) |
| **Token Factory** (`embeddinggemma-2`) | [`embed`](src/lib/sarvam.ts), [`/api/search`](src/app/api/search/route.ts) | "Find a memory": search what the family said by meaning |
| **Cowork** | [docs/cowork-review.md](docs/cowork-review.md) | Reviewed the app for elderly users and wrote safety tests for Ghar Sakhi (used in the Cowork workspace, not called from code) |
| **Content Studio** Dubbing API | [`startDub`](src/lib/sarvam.ts), [`/api/dub`](src/app/api/dub/route.ts) | A short video wish, dubbed into the listener's language |
| **Voice Agents** web SDK *(needs your own agent, see setup)* | [`TalkButton`](src/components/TalkButton.tsx), [`/api/voice-agent`](src/app/api/voice-agent) | Talk out loud with a helper that knows the family's news |

Supported languages (all three speech/text models): Odia, Hindi, Bengali, Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Punjabi, English.

Ghar Sakhi passed 10 of 10 simulated safety tests on its published version (29 Dec). Earlier versions failed
some, and results can vary between runs: [full results](docs/cowork-review.md#results).

## How it works

```
 Nani (Odia) taps 🎙️ ──► /api/messages/voice
                          ├─ Saaras: speech → Odia text
                          ├─ Mayura: Odia → English, Tamil, … (one per family language)
                          └─ Supabase: save audio + transcript + translations
 Grandson (English) sees the English text, taps 🔊 ──► /api/tts
                          ├─ Bulbul: English speech in a female voice (Nani's voice setting)
                          └─ cached, so each message is synthesised once per language
 "Who should I call today?" ──► /api/nudge ── Sarvam 105B (JSON) ── Bulbul for the opener
```

**Stack:** Next.js 16 (App Router, React 19, Tailwind 4) on Vercel, plus Supabase Postgres. All Sarvam calls happen on the server; the API key never reaches the browser.

**Privacy and security:** there are no passwords. A family has a 6-letter code, and each member gets a random secret token stored on their device. Database tables have row-level security with no policies, so every read and write goes through Postgres functions that check that token ([`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql)).

## Run it yourself

1. **Clone and install**
   ```bash
   git clone https://github.com/Swas00/ghar-ki-awaaz.git
   cd ghar-ki-awaaz
   npm install
   ```
2. **Sarvam API key:** create one at [indus.sarvam.ai](https://indus.sarvam.ai/key-management).
3. **Supabase:** create a free project, open the SQL editor, and run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql).
4. **Environment:** copy `.env.example` to `.env.local` and fill in:
   ```
   SARVAM_API_KEY=...
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
5. **Run**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000, create a family, then open the join link in another browser (or use *Menu → Add another person on this device*) to chat as a second family member in a different language.

### Deploy on Vercel
Import the repo in Vercel, add the same three environment variables, and deploy.

### Optional: talk with a voice agent
Create an agent under **Voice Agents** in the Sarvam dashboard, use `{{member_name}}` and `{{family_news}}` in its prompt, commit a version, and create a Voice Agents API key. Then set `SARVAM_VOICE_ORG_ID`, `SARVAM_VOICE_WORKSPACE_ID`, `SARVAM_VOICE_APP_ID` and `SARVAM_VOICE_API_KEY`. The button appears only when all four are set.

## Try the demo flow

1. Create a family as **Nani** with language **Odia** and a female voice.
2. *Menu → Add another person on this device*: join with the code as **Swastik**, language **English**.
3. Switch to Nani and record an Odia voice note. Switch to Swastik: it's already in English. Tap **🔊 Hear in English**.
4. Reply in English. Switch to Nani: she reads it in Odia and can hear it in Odia.
5. Tap **📞 Who should I call today?** and **📖 This week in our family**.

## Project structure

```
src/
  app/api/
    family/{create,join,me}   create/join a family, poll messages, change language
    messages/{voice,text}     Saaras + Mayura pipeline
    tts, speak                Bulbul
    ui                        app interface in your language (Mayura, cached)
    nudge, journal            Sarvam 105B (+ Bulbul narration)
    audio/[id]                stream stored audio to family members only
  components/                 Welcome, Room, Recorder, NudgeSheet, JournalSheet
  lib/sarvam.ts               Sarvam REST client (Saaras, Mayura, Bulbul, 105B)
  lib/db.ts                   Supabase RPC client
supabase/migrations/          schema + security-definer functions
```

## Roadmap
- Long voice notes (>30 s) through the Saaras batch API
- WhatsApp bridge so elders don't need a new app
- A weekly phone call from the voice agent, in your language

---
Made with ❤️ in Bengaluru by [Swastik Sahu](https://github.com/Swas00) · #SarvamYearEndHackathon
