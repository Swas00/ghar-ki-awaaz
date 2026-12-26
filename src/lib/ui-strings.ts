// Every piece of interface text a family member sees inside their family room.
// English is the source; /api/ui translates the whole set into each member's
// language with Sarvam Mayura and caches it, so Nani sees buttons in Odia too.
// Bump UI_VERSION whenever these strings change, so caches are refreshed.

export const UI_VERSION = 1;

export const UI_EN = {
  whoCall: "Who should I call today?",
  whoCallSub: "Call suggestion",
  journal: "This week in our family",
  journalSub: "Family story, read aloud",
  invite: "Invite",
  copied: "Copied!",
  you: "You",
  emptyTitle: "Say namaste to your family",
  emptyBody: "Tap the mic and speak in your language. Everyone will read and hear it in their own language.",
  emptyInvite: "Share your family code so your family can join.",
  theirVoice: "Their voice",
  myVoice: "My voice",
  listen: "Listen in my language",
  stop: "Stop",
  original: "Original message",
  sendingVoice: "Listening and translating for everyone…",
  sendingText: "Translating for everyone…",
  typeHere: "Type in any language…",
  send: "Send",
  tapToSpeak: "Tap to speak",
  tapToSend: "Tap to send",
  tooShort: "That was too short. Tap, speak, then tap again.",
  micDenied: "Please allow the microphone to send a voice note.",
  bigMode: "Big text and read aloud",
  bigModeSub: "Larger text. New messages are read out automatically.",
  myLanguage: "My language",
  switchPerson: "Switch person on this device",
  addPerson: "Add another person on this device",
  callToday: "Call today",
  thingsToAsk: "Things to ask",
  startCallWith: "Start the call with",
  hearHow: "Hear how to say it",
  playing: "Playing…",
  readingNotes: "Reading your family's recent voice notes…",
  gathering: "Gathering this week's voices into a story…",
  listenStory: "Listen to this week's story",
  opening: "Opening your family…",
  ok: "OK",
} as const;

export type UiKey = keyof typeof UI_EN;
export type UiStrings = Record<UiKey, string>;
