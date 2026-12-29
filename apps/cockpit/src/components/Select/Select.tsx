import { omit, type ParentProps } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { DropdownIcon } from '@/components/Select/DropdownIcon.tsx';

type Props = ParentProps<JSX.SelectHTMLAttributes<HTMLSelectElement>>;

/** Native select that looks like the other form fields; browsers place their own arrow differently. */
export function Select(props: Props) {
  const selectProps = omit(props, 'children', 'class');
  return (
    <div class="relative w-full">
      <select
        {...selectProps}
        class={[
          'w-full appearance-none rounded-md glass-control pl-3 pr-9 py-2 text-(--color-txt) disabled:opacity-60',
          props.class,
        ]}
      >
        {props.children}
      </select>
      <DropdownIcon />
    </div>
  );
}
