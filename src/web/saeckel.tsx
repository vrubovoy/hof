// Prototype B of M14: the views of Säckel on the way — the frame, Мешки, a pouch and Летопись — as
// React components drawing the markup of the HTML pages of src/saeckel/app.ts, on saeckel.css.
// «Записать трату» is sent by the view (M14.5, expense.ts); the other forms are still the
// browser's: they post as before and the page of the server comes.

import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, type FormEvent, type ReactNode, type RefObject } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ended,
  entryNow,
  mayGo,
  moneyWritten,
  say,
  sayRefusal,
  sendExpense,
  sendRecord,
  useNote,
  type Note,
} from './expense.ts';
import { Link, useView } from './links.tsx';
import { queryClient, viewQuery } from './queries.ts';
import type {
  ColumnData,
  ExpenseFormData,
  RecordData,
  RecordField,
  RecordFormData,
  HistoryData,
  PouchData,
  PouchesData,
  PouchPaneData,
  SaeckelPictures,
} from '../saeckel/data.ts';
import { ViewPlace } from './way.tsx';

type Pictures = SaeckelPictures;

function Blot({ pictures, file, place }: { pictures: Pictures; file: string; place: string }) {
  return (
    <img
      className={`blot ${place}`}
      src={pictures.blots[file]}
      alt=""
      draggable="false"
      loading="lazy"
    />
  );
}

interface FrameProps {
  pictures: Pictures;
  tab: 'pouches' | 'history';
  back?: { href: string; text: string };
  column?: ReactNode;
  children: ReactNode;
}

// The frame of every page of Säckel (saeckelPage in src/saeckel/app.ts).
function Frame({ pictures, tab, back, column, children }: FrameProps) {
  const below = back !== undefined;
  const tabLink = (to: string, name: 'pouches' | 'history', text: string) =>
    name === tab ? (
      <Link className="tab" to={to} aria-current="page">
        {text}
      </Link>
    ) : (
      <Link className="tab" to={to} data-fx={name === 'history' ? 'flip-fwd' : 'flip-back'}>
        {text}
      </Link>
    );
  let layout;
  if (column === undefined) layout = <main className="sk-main sk-wide">{children}</main>;
  else if (below) {
    layout = (
      <div className="sk-body">
        <aside className="sk-list" aria-label="Казна и мешки">
          {column}
        </aside>
        <main className="sk-main">{children}</main>
      </div>
    );
  } else {
    layout = (
      <main className="sk-body sk-pouches">
        <div className="sk-list">{column}</div>
        {children}
      </main>
    );
  }
  return (
    // data-session: on the element of the shell the view is drawn in.
    <div className={below ? 'sk sk-below' : 'sk'}>
      <header className="sk-head">
        <img
          className="sk-scene"
          data-reveal=""
          src={pictures.scene}
          srcSet={`${pictures.scene} 1536w, ${pictures.scene2x} 3072w`}
          sizes="100vw"
          alt="Казначейская: стол с весами, монетами, книгой, мешками и сундуком"
          draggable="false"
          fetchPriority="high"
        />
        <Link className="sk-gate sk-court" to="/" data-fx="door">
          <img src={pictures.mark} width="22" height="22" alt="" draggable="false" />
          Двор
        </Link>
        {below && (
          <Link className="sk-gate sk-back" to={back.href} data-fx="flip-back">
            <span>{back.text}</span>
          </Link>
        )}
      </header>
      <div className="sk-nav">
        {below ? (
          <p className="ribbon ribbon-md">
            <span>Säckel</span>
          </p>
        ) : (
          <h1 className="ribbon ribbon-md">
            <span>Säckel</span>
          </h1>
        )}
        <nav className="tabs" aria-label="Säckel">
          {tabLink('/saeckel/', 'pouches', 'Мешки')}
          {tabLink('/saeckel/history', 'history', 'Летопись')}
        </nav>
        <p className="caps sk-motto">Бюджет по мешкам</p>
      </div>
      {layout}
    </div>
  );
}

// The column of Мешки (pouchColumn): the treasury, the pouches, the storeroom.
function Column({
  pictures,
  column,
  open,
  current,
}: {
  pictures: Pictures;
  column: ColumnData;
  open?: number;
  current?: number;
}) {
  const classes = [
    'money',
    ...(column.treasuryDebt ? ['neg'] : []),
    ...(column.treasury.length > 14 ? ['long'] : []),
  ];
  const storeroom =
    column.stored.length === 0 ? null : (
      <details className="storeroom">
        <summary>Кладовая ({column.stored.length})</summary>
        <ul>
          {column.stored.map((pouch) => (
            <li key={pouch.id}>
              <Link className="stored" to={`/saeckel/pouches/${pouch.id}`}>
                <img src={pouch.sign} alt="" draggable="false" />
                <span>{pouch.name}</span>
              </Link>
              <form method="post" action={`/saeckel/pouches/${pouch.id}/restore`}>
                <button type="submit" className="btn">
                  Вернуть
                </button>
              </form>
            </li>
          ))}
        </ul>
      </details>
    );
  return (
    <>
      <div className="framed treasury">
        <span className="chest-box" aria-hidden="true" data-poke="chest">
          <img className="chest" src={pictures.chest} alt="" draggable="false" />
        </span>
        <h2 className="title t-3">Казна</h2>
        <p className={classes.join(' ')}>{column.treasury}</p>
        <p className="treasury-actions">
          <a className="btn btn-ochre" href="/saeckel/assign" data-fx="flip-fwd-phone">
            Разложить
          </a>
          <a className="btn" href="/saeckel/income" data-fx="flip-fwd-phone">
            + Доход
          </a>
        </p>
      </div>
      {column.pouches.length > 0 && (
        <ul className="pouches">
          {column.pouches.map((pouch) => (
            <li key={pouch.id} id={`pouch-${pouch.id}`}>
              <Link
                className={pouch.id === open ? 'pouch open' : 'pouch'}
                to={`/saeckel/pouches/${pouch.id}`}
                {...(pouch.id === current
                  ? { 'aria-current': 'page' as const }
                  : { 'data-fx': 'flip-fwd-phone' })}
              >
                <img src={pouch.sign} alt="" draggable="false" />
                <span className="pouch-text">
                  <span className="name">{pouch.name}</span>
                  <span className={pouch.debt ? 'sub neg' : 'sub'}>{pouch.note}</span>
                </span>
                <span className={pouch.debt ? 'bal neg' : 'bal'}>{pouch.balance}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(column.pouches.length > 0 || storeroom !== null) && (
        <div className="list-foot">
          {column.pouches.length > 0 && (
            <a className="link-plain" href="/saeckel/pouches/new">
              + Новый мешок
            </a>
          )}
          {storeroom}
        </div>
      )}
    </>
  );
}

// The open pouch (pouchPane): name, links, balance, «Записать трату», the last records.
function PouchPane({ pane, heading }: { pane: PouchPaneData; heading: 1 | 2 }) {
  const { pouch, form } = pane;
  const location = useLocation();
  const [params] = useSearchParams();
  const fresh = params.get('fresh');
  const Name = heading === 1 ? 'h1' : 'h2';
  const Form = heading === 1 ? 'h2' : 'h3';
  const transfer = `/saeckel/transfer?from=${pouch.id}${heading === 1 ? `&back=${pouch.id}` : ''}`;
  return (
    <div className="pouch-pane">
      <div className="pouch-head">
        <img src={pouch.sign} alt="" draggable="false" />{' '}
        <Name className="title t-1">{pouch.name}</Name>
        {!pouch.archived && (
          <p className="pouch-links">
            <a className="link" href={transfer}>
              Переложить
            </a>{' '}
            <a className="link" href={`/saeckel/pouches/${pouch.id}/edit`} data-fx="flip-fwd-phone">
              Изменить
            </a>
          </p>
        )}
      </div>
      <p className="balance">
        <span className="caps">Остаток</span>
        <span className={pane.debt ? 'money neg' : 'money'}>{pane.balance}</span>
      </p>
      {pane.cover !== null && (
        <p className="cover">
          <a className="link" href={pane.cover}>
            Покрыть из другого мешка
          </a>
        </p>
      )}
      <PaneNote />
      {pouch.archived ? (
        <form className="restore" method="post" action={`/saeckel/pouches/${pouch.id}/restore`}>
          <button type="submit" className="btn btn-ochre">
            Вернуть
          </button>
        </form>
      ) : (
        // A new form for each address: after the record is written the fields are empty again,
        // as on the page the server sent after it (M13); a refusal keeps what was typed.
        <ExpenseForm key={location.key} pouchId={pouch.id} form={form} heading={Form} />
      )}
      {pane.movements.length > 0 && (
        <ul className="moves">
          {pane.movements.map((movement) => {
            const row = movement.expense ? 'move move-expense' : 'move';
            const cells = (
              <>
                <span className="move-date">{movement.date}</span>
                <span className="move-kind">{movement.kind}</span>
                <span className="move-note">{movement.note}</span>
                <span className="move-sum">{movement.amount}</span>
              </>
            );
            // The record just written (?fresh=<id> after «Записать трату»), marked as in M13.
            return (
              <li key={movement.id}>
                {String(movement.id) === fresh ? (
                  <mark className={row}>{cells}</mark>
                ) : (
                  <span className={row}>{cells}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const POUCH_BLOTS = [
  ['ink-blot-medium', 'blot-pouches-medium'],
  ['ink-splatter-a', 'blot-pouches-splatter'],
  ['ink-drip', 'blot-pouches-drip'],
] as const;

export function PouchesView() {
  const data = useView<PouchesData>('/saeckel/');
  const { pictures } = data;
  return (
    <ViewPlace title="Säckel — мешки">
      <Frame
        pictures={pictures}
        tab="pouches"
        column={<Column pictures={pictures} column={data.column} open={data.first?.pouch.id} />}
      >
        {data.first === null ? (
          <EmptyPouches pictures={pictures} />
        ) : (
          <>
            <div className="sk-main sk-first">
              <PouchPane pane={data.first} heading={2} />
            </div>
            {POUCH_BLOTS.map(([file, place]) => (
              <Blot key={place} pictures={pictures} file={file} place={place} />
            ))}
            <Blot pictures={pictures} file="ink-blot-small" place="blot-pouches-small" />
          </>
        )}
      </Frame>
    </ViewPlace>
  );
}

export function PouchView() {
  const { id = '' } = useParams();
  const data = useView<PouchData>(`/saeckel/pouches/${id}`);
  const { pictures } = data;
  const { pouch } = data.pane;
  return (
    <ViewPlace title={`Säckel — ${pouch.name}`}>
      <Frame
        pictures={pictures}
        tab="pouches"
        back={{ href: pouch.archived ? '/saeckel/' : `/saeckel/#pouch-${pouch.id}`, text: 'Мешки' }}
        column={<Column pictures={pictures} column={data.column} current={pouch.id} />}
      >
        <PouchPane pane={data.pane} heading={1} />
        {POUCH_BLOTS.map(([file, place]) => (
          <Blot key={place} pictures={pictures} file={file} place={place} />
        ))}
        <Blot pictures={pictures} file="ink-splatter-b" place="blot-pouch-splatter" />
      </Frame>
    </ViewPlace>
  );
}

export function HistoryView() {
  const [params] = useSearchParams();
  const search = params.size === 0 ? '' : `?${params.toString()}`;
  const data = useView<HistoryData>('/saeckel/history', search);
  const { pictures } = data;
  return (
    <ViewPlace title="Säckel — летопись">
      <Frame pictures={pictures} tab="history">
        {data.empty ? <EmptyHistory pictures={pictures} /> : <HistoryTable data={data} />}
        {!data.empty && (
          <>
            <Blot pictures={pictures} file="ink-blot-medium" place="blot-history-medium" />
            <Blot pictures={pictures} file="ink-splatter-b" place="blot-history-splatter" />
          </>
        )}
      </Frame>
    </ViewPlace>
  );
}

function HistoryTable({ data }: { data: HistoryData }) {
  return (
    <>
      <div className="history-head">
        <h2 className="title t-2 visually-hidden-phone">Летопись</h2>
        <form className="history-filter" method="get" action="/saeckel/history">
          <div className="field">
            <label htmlFor="pouch">Мешок</label>
            <span className="select">
              <select
                id="pouch"
                name="pouch"
                className="input slim"
                defaultValue={data.pouch ?? undefined}
              >
                <option value="">Все мешки</option>
                {data.pouches.map((pouch) => (
                  <option key={pouch.id} value={pouch.id}>
                    {pouch.label}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <button type="submit" className="btn">
            Показать
          </button>
        </form>
      </div>
      {data.rows.length > 0 ? (
        <table className="table history">
          <thead>
            <tr>
              <th className="h-date">Дата</th>
              <th className="h-pouch">Мешок</th>
              <th className="h-kind">Запись</th>
              <th className="h-note">Заметка</th>
              <th className="h-sum">Сумма</th>
              <th className="h-go"></th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.id} id={`op-${row.id}`}>
                <td className="h-date">{row.date}</td>
                <td className="h-pouch">
                  {row.pouches}
                  <span className="h-kind-phone"> · {row.phoneKind}</span>
                </td>
                <td className="h-kind">{row.kind}</td>
                <td className="h-note">{row.note}</td>
                <td className={row.expense ? 'h-sum neg' : 'h-sum'}>{row.sum}</td>
                <td className="h-go">
                  <Link
                    className="link-plain"
                    to={row.href}
                    aria-label="Открыть запись"
                    aria-describedby={`op-${row.id}`}
                  >
                    ›
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted history-none">{data.none}</p>
      )}
      {(data.previous !== null || data.next !== null) && (
        <nav className="pages" aria-label="Страницы летописи">
          {data.previous !== null && (
            <Link className="btn" to={data.previous} data-fx="page">
              Назад
            </Link>
          )}
          {data.next !== null && (
            <Link className="btn" to={data.next} data-fx="page">
              Следующие 50
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

// Мешки without an active pouch (pouchesPage of M13): the picture with the cat, the text and the
// form of the first pouch, sent by the browser (M14.5).
function EmptyPouches({ pictures }: { pictures: Pictures }) {
  return (
    <>
      <div className="sk-main sk-empty">
        <span className="vignette sniff" aria-hidden="true">
          <img src={pictures.emptySaeckel} alt="" draggable="false" />
          <span className="cat" data-poke="sniff"></span>
        </span>
        <div className="sk-empty-text">
          <h2 className="title">Мешков пока нет</h2>
          <img className="sprig" src={pictures.sprig} alt="" draggable="false" />
          <p className="muted">
            Заведите первый мешок: «Продукты», «Квартира», «Транспорт». Траты берутся из мешка, а
            остаток переходит дальше сам.
          </p>
          <form className="new-pouch" method="post" action="/saeckel/pouches/new">
            <div className="field">
              <label htmlFor="name">Название</label>
              <input id="name" className="input" name="name" type="text" required defaultValue="" />
            </div>
            <fieldset className="signs">
              <legend>Знак мешка</legend>
              <div className="icons">
                {pictures.signs.map((sign) => (
                  <label key={sign.key} className="icon-pick">
                    <input type="radio" name="icon" value={sign.key} defaultChecked={sign.chosen} />
                    <img src={sign.src} alt="" draggable="false" /> {sign.word}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" className="btn btn-ochre">
              Завести мешок
            </button>
          </form>
        </div>
      </div>
      <img className="sk-corner" src={pictures.corner} alt="" draggable="false" loading="lazy" />
      <Blot pictures={pictures} file="ink-blot-medium" place="blot-empty-medium" />
    </>
  );
}

// Летопись without a record (historyPage of M13): the closed book and the ways to begin.
function EmptyHistory({ pictures }: { pictures: Pictures }) {
  return (
    <>
      <div className="sk-empty history-empty">
        <img className="vignette" src={pictures.emptyHistory} alt="" draggable="false" />
        <div className="sk-empty-text">
          <h2 className="title">Летопись пока пуста</h2>
          <img className="sprig" src={pictures.sprig} alt="" draggable="false" />
          <p className="muted">
            Сюда ляжет каждый доход, трата и перекладывание — по порядку, с датой и заметкой.
          </p>
          <p className="empty-actions">
            <a className="btn btn-ochre" href="/saeckel/income">
              Записать доход
            </a>{' '}
            <Link className="link" to="/saeckel/">
              К мешкам
            </Link>
          </p>
        </div>
      </div>
      <img className="sk-corner" src={pictures.corner} alt="" draggable="false" loading="lazy" />
      <Blot pictures={pictures} file="ink-blot-small" place="blot-history-empty" />
    </>
  );
}

// The parts of a money form of a view (expense.ts): the form as the page form sends it, the shut
// form, and a refusal drawn — the first field refused gets the focus and the browser scrolls to it
// (M13.9: autofocus of the page); it is a view of the measurement of M14 drawn without a new
// document.
function formBody(form: HTMLFormElement): URLSearchParams {
  const body = new URLSearchParams();
  // The forms have text fields and lists only: every value is a string.
  for (const [name, value] of new FormData(form)) {
    if (typeof value === 'string') body.append(name, value);
  }
  return body;
}

function useShut(): boolean {
  const note = useNote();
  return note !== null && 'kind' in note && note.kind !== 'offline' && note.from === entryNow();
}

function useRefusal(
  own: RefObject<HTMLFormElement | null>,
  errors: Partial<Record<RecordField, string>> | null,
) {
  useEffect(() => {
    if (errors === null) return;
    const first = RECORD_FIELDS.find((field) => errors[field] !== undefined);
    if (first !== undefined) own.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
    performance.mark('hof:view');
    performance.clearMarks('hof:view');
  }, [own, errors]);
}

// The session is over, or the pouch or the record is not this person's: the browser loads the
// page, the server leads to the sign-in or says that there is no such thing.
function loadAgain() {
  void queryClient.cancelQueries();
  queryClient.clear();
  window.location.reload();
}

// A field of a form: drawn red with its error under it, as the page of M13 drew it.
function fieldParts(name: RecordField, errors: Partial<Record<RecordField, string>> | null) {
  const error = errors?.[name];
  return error === undefined
    ? { className: `field field-${name}`, input: {}, error: null }
    : {
        className: `field field-${name} err`,
        input: { 'aria-invalid': true, 'aria-describedby': `${name}-error` },
        error: (
          <p id={`${name}-error`} className="err-text">
            {error}
          </p>
        ),
      };
}

// «Сумма», «Дата», «Заметка» (entryFields of M13), what they start with given.
function EntryFields({
  form,
  values,
  errors,
}: {
  form: Pick<ExpenseFormData, 'symbol' | 'today' | 'earliest' | 'latest'>;
  values: { amount: string; date: string; note: string };
  errors: Partial<Record<RecordField, string>> | null;
}) {
  const amount = fieldParts('amount', errors);
  const date = fieldParts('date', errors);
  const note = fieldParts('note', errors);
  return (
    <>
      <div className={amount.className}>
        <label htmlFor="amount">Сумма, {form.symbol}</label>
        <input
          id="amount"
          className="input big"
          name="amount"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          required
          defaultValue={values.amount}
          {...amount.input}
        />
        {amount.error}
      </div>
      <div className={date.className}>
        <label htmlFor="date">Дата</label>
        {/* The box of the calendar of calendar.js, which adds its button into it. */}
        <span className="date-box">
          <input
            id="date"
            className="input"
            name="date"
            type="text"
            data-today={form.today}
            data-earliest={form.earliest}
            data-latest={form.latest}
            defaultValue={values.date}
            {...date.input}
          />
        </span>
        {date.error}
      </div>
      <div className={note.className}>
        <label htmlFor="note">Заметка</label>
        <input
          id="note"
          className="input"
          name="note"
          type="text"
          defaultValue={values.note}
          {...note.input}
        />
        {note.error}
      </div>
    </>
  );
}

// «Записать трату» of a pouch (expenseForm of M13): sent by useMutation to the JSON of the expense
// (expense.ts), once. A refusal draws the errors of the fields as the page of M13 did, what was
// typed stays; the record written leads to its pouch with it marked (?fresh), which comes with the
// coins (way.tsx, fx.js).
const RECORD_FIELDS: readonly RecordField[] = ['from', 'to', 'amount', 'date', 'note'];
function ExpenseForm({
  pouchId,
  form,
  heading: Heading,
}: {
  pouchId: number;
  form: ExpenseFormData;
  heading: 'h2' | 'h3';
}) {
  const navigate = useNavigate();
  const own = useRef<HTMLFormElement>(null);
  const shut = useShut();
  const mutation = useMutation({
    mutationFn: ({ body }: { body: URLSearchParams; from: string }) => sendExpense(pouchId, body),
    // Here, not at mutate: the outcome is acted on also when the person has gone elsewhere.
    onSuccess: (sent, { from }) => {
      const here = entryNow() === from;
      ended(sent.kind === 'written' && here);
      if (sent.kind === 'written') {
        moneyWritten(here);
        if (!here) return;
        const to = `/saeckel/pouches/${pouchId}${sent.id === null ? '' : `?fresh=${sent.id}`}`;
        return navigate(to, { state: { written: 'expense' } });
      }
      if (sent.kind === 'stored') {
        // The pouch went into the storeroom: nothing written; its view, asked again, has no form.
        sayRefusal(sent.refusal, from);
        return void queryClient.invalidateQueries({ queryKey: ['pouch', String(pouchId)] });
      }
      if (sent.kind === 'session' || sent.kind === 'missing') return loadAgain();
      if (sent.kind === 'unknown') say(sent.why, from);
    },
  });
  const errors = mutation.data?.kind === 'refused' ? mutation.data.errors : null;
  useRefusal(own, errors);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mayGo()) mutation.mutate({ body: formBody(event.currentTarget), from: entryNow() });
  };
  return (
    <form
      ref={own}
      className="expense"
      method="post"
      action={`/saeckel/pouches/${pouchId}/expense`}
      data-fx="expense"
      onSubmit={submit}
    >
      <Heading className="title t-3 visually-hidden-phone">Записать трату</Heading>
      <div className="expense-row">
        <EntryFields
          form={form}
          values={{ amount: '', date: form.date, note: '' }}
          errors={errors}
        />
        <button type="submit" className="btn btn-ochre" disabled={shut}>
          Записать трату
        </button>
      </div>
    </form>
  );
}

// M14.5, the exercise: a record of Летопись (operationPage and operationEditPage of M13). To read
// when a pouch of it is in the storeroom; otherwise its form, «Сохранить» sent by the view
// (expense.ts) and «Удалить» by the browser, as in M13. Saved, it leads back to its row in
// Летопись.
export function RecordView() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const search = params.size === 0 ? '' : `?${params.toString()}`;
  const data = useView<RecordData>(`/saeckel/operations/${id}`, search);
  return (
    <ViewPlace title="Säckel — запись">
      <Frame pictures={data.pictures} tab="history" back={{ href: data.back, text: 'Летопись' }}>
        <div className="sk-form record">
          <h1 className="title t-2">{data.heading}</h1>
          {data.stored.map((pouch) => (
            <p key={pouch.id} className="note note-error">
              Мешок «
              <a className="link" href={`/saeckel/pouches/${pouch.id}`}>
                {pouch.name}
              </a>
              » в Кладовой: запись с ним не исправляется и не удаляется. Сначала верните мешок.
            </p>
          ))}
          {data.form === null ? (
            <dl className="record-lines">
              {data.lines.map((line) => (
                <div key={line.term} className={line.kind}>
                  <dt>{line.term}</dt>
                  <dd>{line.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <RecordForm key={location.key} data={data} form={data.form} />
          )}
        </div>
      </Frame>
    </ViewPlace>
  );
}

function RecordForm({ data, form }: { data: RecordData; form: RecordFormData }) {
  const navigate = useNavigate();
  const own = useRef<HTMLFormElement>(null);
  const shut = useShut();
  const mutation = useMutation({
    mutationFn: ({ body }: { body: URLSearchParams; from: string }) => sendRecord(data.id, body),
    onSuccess: (sent, { from }) => {
      const here = entryNow() === from;
      ended(sent.kind === 'saved' && here);
      if (sent.kind === 'saved') {
        moneyWritten(here);
        return here ? navigate(sent.back, { state: { written: 'record' } }) : undefined;
      }
      if (sent.kind === 'stored') {
        // A pouch of it went into the storeroom: nothing changed; the record now, to read.
        const shown = viewQuery(window.location.pathname, window.location.search);
        if (here && shown !== null) queryClient.setQueryData(shown.key, sent.record);
        return;
      }
      if (sent.kind === 'session' || sent.kind === 'missing') return loadAgain();
      if (sent.kind === 'unknown') say(sent.why, from);
    },
  });
  const errors = mutation.data?.kind === 'refused' ? mutation.data.errors : null;
  useRefusal(own, errors);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mayGo()) mutation.mutate({ body: formBody(event.currentTarget), from: entryNow() });
  };

  const place =
    data.place === null ? null : (
      <>
        <input type="hidden" name="page" defaultValue={data.place.page} />
        {data.place.pouch !== null && (
          <input type="hidden" name="pouch" defaultValue={data.place.pouch} />
        )}
      </>
    );
  // The lists of its pouches by its kind (pouchSelect of M13).
  const lists = form.lists.map(({ field, label }) => {
    const parts = fieldParts(field, errors);
    return (
      <div key={field} className={parts.className}>
        <label htmlFor={field}>{label}</label>
        <span className="select">
          <select
            id={field}
            name={field}
            className="input"
            defaultValue={form.values[field]}
            {...parts.input}
          >
            {form.pouches.map((pouch) => (
              <option key={pouch.id} value={pouch.id}>
                {pouch.name}
              </option>
            ))}
          </select>
        </span>
        {parts.error}
      </div>
    );
  });
  const entry = <EntryFields form={form} values={form.values} errors={errors} />;
  let body;
  if (lists.length === 1) {
    body = (
      <div className="record-row">
        {lists} {entry}
      </div>
    );
  } else if (lists.length === 2) {
    body = (
      <>
        <div className="pouch-pair">{lists}</div>
        <div className="entry-row">{entry}</div>
      </>
    );
  } else body = <div className="entry-row">{entry}</div>;
  return (
    <>
      <PaneNote />
      <form
        ref={own}
        id="record"
        className="entry"
        method="post"
        action={`/saeckel/operations/${data.id}`}
        onSubmit={submit}
      >
        {place} {body}
        <p className="hint">Вид записи не меняется. Удаление попросит подтверждения.</p>
      </form>
      <div className="record-actions">
        <button type="submit" form="record" className="btn btn-ochre" disabled={shut}>
          Сохранить
        </button>
        <details className="delete">
          <summary className="btn btn-danger">Удалить</summary>
          <form method="post" action={`/saeckel/operations/${data.id}/delete`}>
            {place}
            <button type="submit" className="btn btn-danger">
              Удалить запись
            </button>
          </form>
        </details>
      </div>
    </>
  );
}

// What the person is told about «Записать трату» outside its fields (expense.ts): never that a
// record sent is not written, when nobody knows; never to send again a record that is written.
// The way to see: the page loaded anew (without ?fresh, which marks a record) and Летопись.
function NoteText({ note }: { note: Note }) {
  const url = new URL(window.location.href);
  if ('kind' in note && note.kind !== 'stale') url.searchParams.delete('fresh');
  const again = (
    <a className="link" href={url.pathname + url.search}>
      страницу заново
    </a>
  );
  const history = (
    <a className="link" href="/saeckel/history">
      Летопись
    </a>
  );
  if ('refusal' in note) {
    return (
      <p id="refusal" className="note note-error">
        {note.refusal}
      </p>
    );
  }
  let text: ReactNode;
  if (note.kind === 'saved') {
    text = (
      <>
        Запись сохранена, но показать Летопись не удалось: нет связи с сервером. Когда связь
        вернётся, откройте {again}.
      </>
    );
  } else if (note.kind === 'offline')
    text = 'Нет связи — ничего не отправлено. Когда связь вернётся, нажмите ещё раз.';
  else if (note.kind === 'stale') {
    text = (
      <>
        Трата записана, но показать её не удалось: нет связи с сервером. Когда связь вернётся,
        откройте {again}.
      </>
    );
  } else {
    const why =
      note.kind === 'lost' ? 'Связь оборвалась до ответа' : 'Сервер не дал понятного ответа';
    text = (
      <>
        {why}: неизвестно, записано ли. Прежде чем отправлять снова, откройте {again} и проверьте{' '}
        {history}.
      </>
    );
  }
  return (
    <p className="note note-error" role="alert" data-unsure={note.kind}>
      {text}
    </p>
  );
}

// The note in the pane of the form it was sent from.
function PaneNote() {
  const note = useNote();
  return note !== null && note.from === entryNow() ? <NoteText note={note} /> : null;
}

// The note of a form left before its answer came: above the view the person is at now.
export function LeftNote() {
  const note = useNote();
  return note !== null && note.from !== entryNow() ? <NoteText note={note} /> : null;
}
