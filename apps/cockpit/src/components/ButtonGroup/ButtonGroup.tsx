import { createSignal, For, untrack } from 'solid-js';
import type { IconTypes } from 'solid-icons';
import { Icon } from '@/components/Icon/Icon.tsx';

export type Option = {
  id: string;
  text: string;
  icon?: IconTypes;
  style: {
    optionColor: string;
  };
};

type Props = {
  /** Id of the element that names the group. Do not wrap the group in a `label`: clicking it selects the first option. */
  'aria-labelledby'?: string;
  defaultValue: Option;
  value?: Option;
  options: Option[];
  onChanged: (option: Option) => void;
};

export function ButtonGroup(props: Props) {
  const [internalValue, setInternalValue] = createSignal(untrack(() => props.defaultValue));
  const selected = () => props.value ?? internalValue();

  const handleSelect = (option: Option) => {
    if (props.value === undefined) {
      setInternalValue(option);
    }
    props.onChanged(option);
  };

  return (
    <div
      // Two columns in narrow containers, so that more than two options stay readable.
      class="w-full grid grid-cols-2 @md:grid-cols-none @md:grid-flow-col @md:auto-cols-fr"
      role="radiogroup"
      aria-labelledby={props['aria-labelledby']}
    >
      <For each={props.options}>
        {(option) => {
          const isSelected = () => option.id === selected().id;
          return (
            <button
              type="button"
              role="radio"
              aria-checked={isSelected() ? 'true' : 'false'}
              style={{ '--option-color': option.style.optionColor }}
              class={[
                'min-w-0 px-3 py-2 flex flex-row items-center justify-center gap-2 whitespace-nowrap transition-all duration-200 glass-control text-(--color-txt)',
                // Round the outer corners on the buttons themselves, a clipping container would cut off their borders.
                'first:rounded-tl-md nth-2:rounded-tr-md nth-last-2:odd:rounded-bl-md last:rounded-br-md',
                '@md:first:rounded-l-md @md:last:rounded-r-md @md:not-last:rounded-tr-none @md:nth-last-2:odd:not-first:rounded-bl-none',
                {
                  'border-(--option-color)': isSelected(),
                  'hover:border-(--option-color)/40': !isSelected(),
                },
              ]}
              onClick={() => handleSelect(option)}
            >
              {option.icon && (
                <Icon
                  icon={option.icon}
                  class={[
                    'h-5 w-5',
                    {
                      'text-(--option-color)': isSelected(),
                      'hover:text-(--option-color)/40': !isSelected(),
                    },
                  ]}
                />
              )}
              {option.text}
            </button>
          );
        }}
      </For>
    </div>
  );
}
