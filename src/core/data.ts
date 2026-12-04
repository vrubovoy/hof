// Prototype B of M14 (Issue #167): what the JSON read of the courtyard gives its React view, and
// what the shell of / embeds: who is signed in, the services, whether the court has only its
// master, and the pictures the view names, with their versions.

export interface CourtPictures {
  map: string;
  map2x: string;
  markWhite: string;
  mark: string;
  fountain: string;
  keys: string;
  candle: string;
  doorClosed: string;
  door: string;
  sprig: string;
  blots: Record<string, string>;
}

export interface CourtData {
  pictures: CourtPictures;
  user: { label: string; isAdmin: boolean };
  services: { name: string; path: string; emblem: string }[];
  alone: boolean;
}
