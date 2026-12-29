import { Show } from 'solid-js';
import { MdOutlineLight_mode as ScreenOnIcon, MdOutlineWarning_amber as BlockedIcon } from 'solid-icons/md';
import { Icon } from '@/components/Icon/Icon.tsx';
import type { KeepScreenOn } from '@/components/KeepScreenOn/useKeepScreenOn.ts';

const BLOCKED_MESSAGE = 'Blocked by the device, e.g. to save battery';

/** Switch for the navigation; shows only its icon while the navigation is collapsed. */
export function KeepScreenOnToggle(props: { keepScreenOn: KeepScreenOn }) {
  const status = () => {
    if (props.keepScreenOn.isBlocked()) return 'Blocked';
    return props.keepScreenOn.isEnabled() ? 'On' : 'Off';
  };

  return (
    <Show when={props.keepScreenOn.isSupported()}>
      <button
        type="button"
        role="switch"
        aria-label="Keep screen on"
        aria-checked={props.keepScreenOn.isEnabled() ? 'true' : 'false'}
        title={props.keepScreenOn.isBlocked() ? BLOCKED_MESSAGE : 'Keep screen on'}
        class="group glass-item w-full flex flex-row items-center gap-2 rounded-lg px-2 py-1 text-left text-(--color-txt) transition"
        onClick={() => props.keepScreenOn.toggle()}
      >
        <Icon
          icon={props.keepScreenOn.isBlocked() ? BlockedIcon : ScreenOnIcon}
          class={[
            'h-6 w-6',
            props.keepScreenOn.isBlocked()
              ? 'text-(--color-sem-negative)'
              : 'text-(--color-txt-sec) group-aria-checked:text-(--color-pri)',
          ]}
        />
        <span class="hidden flex-1 truncate @[14rem]:block">Keep screen on</span>
        <span class="hidden text-sm text-(--color-txt-sec) @[14rem]:block">{status()}</span>
      </button>
      {/* Outside of the button, because assistive technology ignores the roles of a switch's children. */}
      <span role="status" class="sr-only">
        {props.keepScreenOn.isBlocked() ? BLOCKED_MESSAGE : ''}
      </span>
    </Show>
  );
}
