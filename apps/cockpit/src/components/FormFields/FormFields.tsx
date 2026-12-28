import { createEffect, type ParentProps } from 'solid-js';

type Props = ParentProps<{
  class?: string;
  /** Locks all fields, e.g. while the form is being saved. */
  disabled: boolean;
}>;

/** Fields of a form that can be locked together. The focused field gets the focus back once they are unlocked. */
export function FormFields(props: Props) {
  let fieldset: HTMLFieldSetElement | undefined;
  let focusedField: HTMLElement | undefined;

  createEffect(
    () => props.disabled,
    (disabled) => {
      const active = document.activeElement;
      if (disabled) {
        focusedField = active instanceof HTMLElement && fieldset?.contains(active) ? active : undefined;
        return;
      }
      if (active === document.body) focusedField?.focus();
      focusedField = undefined;
    },
  );

  return (
    <fieldset ref={(element) => (fieldset = element)} class={['min-w-0', props.class]} disabled={props.disabled}>
      {props.children}
    </fieldset>
  );
}
