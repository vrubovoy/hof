// Prototype B of M14: the courtyard as a React view — the banner and the top bar of the pages of a
// signed-in person (shell in src/core/app.ts) and the map of the courtyard (courtyardPage of M13),
// on hof.css. The places behind a door other than Säckel — Приближённые, Мои покои — and the way
// out are still pages the browser opens or forms it sends; fx.js takes them through their doors,
// and sets up the living courtyard when the view is in place (hof:view, way.tsx).

import type { ReactNode } from 'react';
import type { CourtData } from '../core/data.ts';
import { ViewPlace } from './way.tsx';
import { Link, useView } from './links.tsx';

function Door({ name }: { name: string }) {
  return <span className={`door door-${name}`} aria-hidden="true"></span>;
}

// A place on the map: a link of the views for Säckel, a page of the browser for the others.
function Place({ href, at, children }: { href: string; at: string; children: ReactNode }) {
  return href.startsWith('/saeckel/') ? (
    <Link className="place" to={href} data-fx="door" data-door={at}>
      {children}
    </Link>
  ) : (
    <a className="place" href={href} data-fx="door" data-door={at}>
      {children}
    </a>
  );
}

function Sign({ href, at, name }: { href: string; at?: string; name: string }) {
  const door = at === undefined ? {} : { 'data-fx': 'door', 'data-door': at };
  return href.startsWith('/saeckel/') ? (
    <Link className="sign sign-sm" to={href} {...door}>
      <span>{name}</span>
    </Link>
  ) : (
    <a className="sign sign-sm" href={href} {...door}>
      <span>{name}</span>
    </a>
  );
}

export function CourtView() {
  const { pictures, user, services, alone } = useView<CourtData>('/');
  const treasury = services[0];
  const places = [
    user.isAdmin
      ? { href: '/admin/users', name: 'Приближённые', at: 'gatehouse', on: 'plate' }
      : null,
    treasury === undefined
      ? null
      : { href: treasury.path, name: treasury.name, at: 'treasury', on: 'sign' },
    { href: '/account', name: 'Мои покои', at: 'tower', on: 'sign' },
  ].filter((place) => place !== null);
  const blot = (file: string, place: string) => (
    <img
      className={`blot blot-court-${place}`}
      src={pictures.blots[file]}
      alt=""
      draggable="false"
      loading="lazy"
    />
  );
  const out = (
    <span className="frames">
      <img src={pictures.doorClosed} alt="" draggable="false" />
      <img src={pictures.door} alt="" draggable="false" />
    </span>
  );
  return (
    <ViewPlace title="Hof — двор">
      {/* data-session: on the element of the shell the view is drawn in. */}
      <div className="shell">
        <nav className="banner" aria-label="Hof">
          <a className="logo" href="/">
            <img src={pictures.markWhite} width="44" height="44" alt="" draggable="false" />
            <span>
              <b>Hof</b>
              <small>Ваш личный двор</small>
            </span>
          </a>
          <a className="nav" href="/" aria-current="page">
            <img src={pictures.fountain} alt="" draggable="false" />
            Двор
          </a>
          {services.length > 0 && (
            <>
              <div className="nav-label">Службы двора</div>
              {services.map((service, i) =>
                i === 0 ? (
                  <Link
                    key={service.path}
                    className="nav"
                    to={service.path}
                    data-fx="door"
                    data-door="treasury"
                  >
                    <img src={service.emblem} alt="" draggable="false" />
                    {service.name}
                  </Link>
                ) : (
                  <a key={service.path} className="nav" href={service.path} data-fx="door">
                    <img src={service.emblem} alt="" draggable="false" />
                    {service.name}
                  </a>
                ),
              )}
            </>
          )}
          {user.isAdmin && (
            <>
              <div className="nav-label">Хозяйство</div>
              <a className="nav" href="/admin/users" data-fx="door" data-door="gatehouse">
                <img src={pictures.keys} alt="" draggable="false" />
                Приближённые
              </a>
            </>
          )}
          <div className="banner-foot">
            <a className="nav" href="/account" data-fx="door" data-door="tower">
              <img src={pictures.candle} alt="" draggable="false" />
              <span className="nav-who">
                <span>Мои покои</span>
                <span className="small">{user.label}</span>
              </span>
            </a>
            <form method="post" action="/logout" data-fx="logout" data-door="gate">
              <button type="submit" className="nav">
                {out}Покинуть двор
              </button>
            </form>
          </div>
        </nav>
        <header className="m-top">
          <a className="logo" href="/">
            <img src={pictures.mark} width="32" height="32" alt="" draggable="false" />
            <b>Hof</b>
          </a>
          <a
            className="m-chambers"
            href="/account"
            aria-label="Мои покои"
            data-fx="door"
            data-door="tower"
          >
            <img src={pictures.candle} width="34" height="34" alt="" draggable="false" />
          </a>
        </header>
        <main className="court">
          <h1 className="ribbon court-title">
            <span>Добрый день!</span>
          </h1>
          <div className="court-map">
            <div className="court-inner" data-reveal="">
              <img
                src={pictures.map}
                srcSet={`${pictures.map} 1536w, ${pictures.map2x} 3072w`}
                sizes="(max-width: 1023.98px) 100vw, calc(100vw - 288px)"
                alt="Двор замка: ворота со сторожкой, казначейская, башня с покоями, фонтан посередине"
                draggable="false"
                fetchPriority="high"
              />
              <span className="fx fx-fountain" aria-hidden="true"></span>
              <span className="fx fx-banner fx-gate-l" aria-hidden="true"></span>
              <span className="fx fx-banner fx-gate-r" aria-hidden="true"></span>
              <span className="fx fx-banner fx-tower" aria-hidden="true"></span>
              <span className="fx fx-smoke" aria-hidden="true">
                <i></i>
                <i></i>
                <i></i>
              </span>
              <span className="fx fx-leaves fx-olive" aria-hidden="true"></span>
              <span className="fx fx-leaves fx-bush-l" aria-hidden="true"></span>
              <span className="fx fx-leaves fx-bush-r" aria-hidden="true"></span>
              <span className="fx fx-leaves fx-tree" aria-hidden="true"></span>
              <span className="fx fx-birds" aria-hidden="true">
                <i></i>
                <i></i>
                <i></i>
              </span>
              <span className="cat cat-map" aria-hidden="true" data-poke="meow"></span>
              <span className="court-doors" aria-hidden="true">
                {[...places.map(({ at }) => at), 'gate'].map((at) => (
                  <Door key={at} name={at} />
                ))}
              </span>
              {places.map(({ href, name, at, on }) => (
                <Place key={at} href={href} at={at}>
                  <span className={`${on} at-${at}`}>
                    <span>{name}</span>
                  </span>
                  <Door name={at} />
                </Place>
              ))}
              <form
                className="place-form"
                method="post"
                action="/logout"
                data-fx="logout"
                data-door="gate"
              >
                <button type="submit" className="place">
                  <span className="sign at-gate">
                    <span>Выход</span>
                  </span>
                  <span className="gate-way" aria-hidden="true"></span>
                  <Door name="gate" />
                </button>
              </form>
            </div>
          </div>
          <nav className="court-places" aria-label="Места двора">
            {services.map((service, i) =>
              i === 0 ? (
                <Sign key={service.path} href={service.path} at="treasury" name={service.name} />
              ) : (
                <Sign key={service.path} href={service.path} name={service.name} />
              ),
            )}
            {user.isAdmin && <Sign href="/admin/users" at="gatehouse" name="Приближённые" />}
            <Sign href="/account" at="tower" name="Мои покои" />
            <form method="post" action="/logout" data-fx="logout" data-door="gate">
              <button type="submit" className="sign sign-sm">
                <span>Выход</span>
              </button>
            </form>
          </nav>
          <div className="court-below">
            <div className="court-note">
              <h2 className="title t-2">Ваш двор в порядке</h2>
              <img className="sprig" src={pictures.sprig} alt="" draggable="false" />
              <p className="muted">
                Вывески на карте ведут в службы и комнаты. Те же места всегда есть в знамени слева.
              </p>
            </div>
            {alone && (
              <aside className="court-alone framed">
                <h2 className="title t-3">Пока во дворе только вы</h2>
                <p className="small muted">
                  Примите приближённых: у каждого будет свой ключ и свои мешки.
                </p>
                <a className="btn" href="/admin/users" data-fx="door" data-door="gatehouse">
                  Принять ко двору
                </a>
              </aside>
            )}
            {blot('ink-drip', 'drip')}
            {blot('ink-blot-small', 'small')}
            {blot('ink-splatter-b', 'splatter-b')}
            {blot('ink-ring', 'ring')}
          </div>
          {blot('ink-splatter-a', 'splatter-a')}
        </main>
      </div>
    </ViewPlace>
  );
}
