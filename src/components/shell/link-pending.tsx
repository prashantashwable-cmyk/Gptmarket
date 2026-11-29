'use client';

import { Loader2 } from 'lucide-react';
import { useLinkStatus } from 'next/link';
import { cn } from '@/lib/format';

/** Small spinner inside a menu link while its page is loading (instant feedback on slow networks). */
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn('size-4 shrink-0 animate-spin', className)} aria-hidden /> : null;
}
