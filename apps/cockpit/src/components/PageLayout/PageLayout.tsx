import type { ParentProps } from 'solid-js';

/**
 * Component that sets up a full-screen container with a background. Its padding keeps the content clear of notches,
 * status bars and home indicators.
 *
 * @param {Object} props - The props for this component.
 * @param props.children - The child components to be rendered within the full-screen container.
 */
export function PageLayout(props: ParentProps) {
  return (
    <div class="h-dvh w-full min-h-0 overflow-hidden flex flex-col md:flex-row transition-all pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      {props.children}
    </div>
  );
}
