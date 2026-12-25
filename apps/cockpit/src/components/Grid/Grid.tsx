import type { ParentProps } from 'solid-js';

interface Props {
  /** Narrowest width of an item before the grid drops a column, e.g. `20rem`. */
  minItemWidth?: string;
}

/** Responsive grid: as many equal columns as fit, a single column on narrow screens. */
export function Grid(props: ParentProps<Props>) {
  return (
    <div
      class="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,var(--grid-min-item-width)),1fr))]"
      style={{ '--grid-min-item-width': props.minItemWidth ?? '12rem' }}
    >
      {props.children}
    </div>
  );
}
