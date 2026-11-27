// Prototype B of M14: what every view of the way uses — its links and its data.

import { useSuspenseQuery } from '@tanstack/react-query';
import type { AnchorHTMLAttributes } from 'react';
import { useHref, useLinkClickHandler } from 'react-router';
import { viewQuery } from './queries.ts';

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

// The data of a view: the way has put it in the cache before the view is shown.
export function useView<T>(pathname: string, search = ''): T {
  const query = viewQuery(pathname, search)!;
  return useSuspenseQuery<T>({
    queryKey: query.key,
    queryFn: () => Promise.reject(new Error('not loaded')),
  }).data;
}
