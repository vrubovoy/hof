// Prototype B of M14 (Issue #167): what the JSON reads of Säckel give the React views of the way —
// Мешки, a pouch and Летопись — and what the shell of such an address embeds. Amounts and dates come formatted by the server, by the same
// functions as its HTML pages (one moneyFormat, the dates of Säckel): the browser shows them and
// computes nothing. Pictures come as the addresses of the static folder of Säckel, with versions.

export interface SignedPouch {
  id: number;
  name: string;
  sign: string;
}

export interface ListedPouchData extends SignedPouch {
  note: string;
  balance: string;
  debt: boolean;
}

export interface ColumnData {
  treasury: string;
  treasuryDebt: boolean;
  pouches: ListedPouchData[];
  stored: SignedPouch[];
}

export interface MovementData {
  id: number;
  date: string;
  kind: string;
  note: string;
  amount: string;
  expense: boolean;
}

// The fields «Записать трату» starts with (M14.5: the form is sent by the view, ExpenseAnswer).
export interface ExpenseFormData {
  symbol: string;
  date: string;
  today: string;
  earliest: string;
  latest: string;
}

export interface PouchPaneData {
  pouch: SignedPouch & { archived: boolean };
  balance: string;
  debt: boolean;
  // «Покрыть из другого мешка» below zero: the address of «Переложить» with the debt filled in.
  cover: string | null;
  movements: MovementData[];
  form: ExpenseFormData;
}

// The pictures the views of Säckel name, with their versions.
export interface SaeckelPictures {
  scene: string;
  scene2x: string;
  mark: string;
  chest: string;
  emptySaeckel: string;
  emptyHistory: string;
  sprig: string;
  corner: string;
  signs: { key: string; word: string; src: string; chosen: boolean }[];
  blots: Record<string, string>;
}

export interface PouchesData {
  pictures: SaeckelPictures;
  column: ColumnData;
  first: PouchPaneData | null;
}

export interface PouchData {
  pictures: SaeckelPictures;
  column: ColumnData;
  pane: PouchPaneData;
}

export interface HistoryRowData {
  id: number;
  date: string;
  pouches: string;
  kind: string;
  phoneKind: string;
  note: string;
  sum: string;
  expense: boolean;
  href: string;
}

export interface HistoryData {
  pictures: SaeckelPictures;
  empty: boolean;
  page: number;
  pouch: number | null;
  pouches: { id: number; label: string }[];
  rows: HistoryRowData[];
  none: string;
  previous: string | null;
  next: string | null;
}

// The data of the view a shell is drawn for, embedded into it (src/saeckel/app.ts).
export type SaeckelViewData = PouchesData | PouchData | HistoryData;

// The answer of «Записать трату» of the views (POST /saeckel/data/pouches/:id/expense): 201 — the
// id of the record written; 400 — nothing written: the errors of the fields, as the page form
// shows them, or the refusal of a pouch in the storeroom.
export type ExpenseField = 'amount' | 'date' | 'note';
export type ExpenseAnswer =
  { id: number } | { errors: Partial<Record<ExpenseField, string>> } | { refusal: string };
