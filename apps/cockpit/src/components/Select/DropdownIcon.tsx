import { MdFillExpand_more as ExpandIcon } from 'solid-icons/md';
import { Icon } from '@/components/Icon/Icon.tsx';

/** Arrow of a field with a list. The field needs a `relative` parent and `pr-9`; clicks pass through to it. */
export function DropdownIcon() {
  return <Icon icon={ExpandIcon} class="pointer-events-none absolute right-2 top-1/2 h-5 w-5 -translate-y-1/2" />;
}
