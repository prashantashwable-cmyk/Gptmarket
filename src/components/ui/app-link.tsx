import NextLink from 'next/link';
import type { ComponentProps } from 'react';

/**
 * In-app link without automatic prefetching. Every page is rendered per request (session, permissions,
 * live data), so viewport prefetching would make one page view trigger a server render for each visible
 * link. Pages render when tapped; workspace loading screens give instant feedback. Pass prefetch to override.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
