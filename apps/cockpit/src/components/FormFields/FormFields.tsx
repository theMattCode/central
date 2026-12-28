import { createEffect, type ParentProps } from 'solid-js';

type Props = ParentProps<{
  class?: string;
  /** Locks all fields, e.g. while the form is being saved. */
  disabled: boolean;
}>;

/** Fields of a form that can be locked together. The focused field gets the focus back once they are unlocked. */
export function FormFields(props: Props) {
  let focusedField: HTMLElement | undefined;

  createEffect(
    () => props.disabled,
    (disabled) => {
      if (!disabled && document.activeElement === document.body) focusedField?.focus();
    },
  );

  return (
    <fieldset
      class={['min-w-0', props.class]}
      disabled={props.disabled}
      onFocusIn={(event) => (focusedField = event.target as HTMLElement)}
      onFocusOut={() => {
        // Browsers take the focus from a field as soon as it is locked; only forget it if the user left it.
        if (!props.disabled) focusedField = undefined;
      }}
    >
      {props.children}
    </fieldset>
  );
}
