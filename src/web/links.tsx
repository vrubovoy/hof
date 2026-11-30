// Prototype B of M14: what every view of the way uses — its links and its data.

import { useSuspenseQuery } from '@tanstack/react-query';
import type { AnchorHTMLAttributes } from 'react';
import { useHref, useLinkClickHandler } from 'react-router';
import { viewOptions, viewQuery } from './queries.ts';

// A link of the views: the markup of M13 (class, href, then the rest), followed by React Router.
// Link of React Router puts href after the other attributes; the pages keep their order.
export function Link({
  to,
  className,
  children,
  ...rest
}: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement> & Record<`data-${string}`, string>) {
  const href = useHref(to);
  const follow = useLinkClickHandler(to);
  return (
    <a className={className} href={href} {...rest} onClick={follow}>
      {children}
    </a>
  );
}

// The data of a view. The way has asked the server for them just before it put the view in place
// (freshView in way.tsx), so the view only reads the cache: staleTime Infinity — no request when it
// is mounted, none on focus or reconnection. The query function is the real one, should the data
// ever be missing.
export function useView<T>(pathname: string, search = ''): T {
  const query = viewQuery(pathname, search)!;
  return useSuspenseQuery({ ...viewOptions(query), staleTime: Infinity }).data as T;
}
