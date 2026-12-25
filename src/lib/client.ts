"use client";

// Device-side identity: each person who joins a family on this device gets a
// profile (member id + secret token) kept in localStorage. Several profiles can
// live on one device, so a grandson can set up Nani's phone, or you can demo
// both sides from one laptop.

export type Profile = {
  memberId: string;
  token: string;
  name: string;
  familyCode: string;
  familyName?: string;
};

const KEY = "gka.profiles.v1";
const ACTIVE = "gka.active.v1";

function read(): Profile[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export const profiles = {
  all: read,
  active(): Profile | null {
    const list = read();
    let id: string | null = null;
    try {
      id = localStorage.getItem(ACTIVE);
    } catch {}
    return list.find((p) => p.memberId === id) ?? list[0] ?? null;
  },
  save(p: Profile) {
    const list = read().filter((x) => x.memberId !== p.memberId);
    list.push(p);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      localStorage.setItem(ACTIVE, p.memberId);
    } catch {}
  },
  activate(memberId: string) {
    try {
      localStorage.setItem(ACTIVE, memberId);
    } catch {}
  },
  remove(memberId: string) {
    try {
      localStorage.setItem(KEY, JSON.stringify(read().filter((x) => x.memberId !== memberId)));
      if (localStorage.getItem(ACTIVE) === memberId) localStorage.removeItem(ACTIVE);
    } catch {}
  },
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit & { profile?: Profile | null } = {}): Promise<T> {
  const { profile, headers, ...rest } = init;
  const h = new Headers(headers);
  if (profile) {
    h.set("x-member-id", profile.memberId);
    h.set("x-member-token", profile.token);
  }
  if (rest.body && typeof rest.body === "string") h.set("Content-Type", "application/json");
  const res = await fetch(path, { ...rest, headers: h, cache: "no-store" });
  if (!res.ok) {
    let msg = "Something went wrong";
    try {
      msg = (await res.json()).error ?? msg;
    } catch {}
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

/* ---------------- one shared audio player ---------------- */
let current: HTMLAudioElement | null = null;
const urlCache = new Map<string, string>();

export function stopAudio() {
  current?.pause();
  current = null;
}

export async function playAudioId(audioId: string, profile: Profile, onEnd?: () => void) {
  let url = urlCache.get(audioId);
  if (!url) {
    const res = await fetch(`/api/audio/${audioId}`, {
      headers: { "x-member-id": profile.memberId, "x-member-token": profile.token },
    });
    if (!res.ok) throw new ApiError(res.status, "Couldn't load audio");
    url = URL.createObjectURL(await res.blob());
    urlCache.set(audioId, url);
  }
  return playUrl(url, onEnd);
}

export function playUrl(url: string, onEnd?: () => void) {
  stopAudio();
  const a = new Audio(url);
  current = a;
  a.onended = () => {
    if (current === a) current = null;
    onEnd?.();
  };
  a.onerror = () => onEnd?.();
  return a.play();
}

export function b64ToUrl(b64: string, mime: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
