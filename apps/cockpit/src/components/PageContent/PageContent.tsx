import type { ParentProps } from 'solid-js';

/**
 * Scrollable content of a page: its sections stack vertically (mobile first) and stay at a readable width on wide
 * screens. Pages lay out side-by-side content themselves, e.g. with `Grid`.
 */
export function PageContent(props: ParentProps) {
  return (
    <div class="min-h-0 flex-1 overflow-y-auto pr-4 pb-4">
      <div class="mx-auto w-full max-w-6xl flex flex-col gap-4">{props.children}</div>
    </div>
  );
}
