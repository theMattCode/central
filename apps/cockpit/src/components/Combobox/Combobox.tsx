import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { Input } from '@/components/Input/Input.tsx';
import { DropdownIcon } from '@/components/Select/DropdownIcon.tsx';

type Props = {
  /** Id of the input for its `label`. Do not wrap the combobox in the label: it would forward clicks on the options. */
  id: string;
  value: string;
  /** Suggestions; any other text can be entered as well. */
  options: string[];
  placeholder?: string;
  onChange: (value: string) => void;
};

/**
 * Text field with a list of suggestions. Unlike a `datalist`, whose behavior differs between browsers, the list always
 * opens on click and then shows every option.
 */
export function Combobox(props: Props) {
  const listId = createUniqueId();
  const [isOpen, setIsOpen] = createSignal(false);
  /** Only typing narrows the list, so a filled field still offers the other options. */
  const [isFiltering, setIsFiltering] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(-1);

  const options = () => {
    const text = props.value.trim().toLowerCase();
    return isFiltering() ? props.options.filter((option) => option.toLowerCase().includes(text)) : props.options;
  };
  const isExpanded = () => isOpen() && options().length > 0;
  const optionId = (index: number) => `${listId}-${index}`;

  const open = (filtering: boolean) => {
    setIsOpen(true);
    setIsFiltering(filtering);
    setActiveIndex(-1);
  };
  const select = (option: string) => {
    props.onChange(option);
    setIsOpen(false);
  };
  const activate = (index: number) => {
    setActiveIndex(index);
    document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isExpanded()) {
        open(false);
        return;
      }
      const count = options().length;
      if (event.key === 'ArrowDown') activate((activeIndex() + 1) % count);
      else activate(activeIndex() > 0 ? activeIndex() - 1 : count - 1);
    } else if (event.key === 'Enter' && isExpanded()) {
      if (activeIndex() >= 0) {
        event.preventDefault();
        select(options()[activeIndex()]);
      } else {
        // Enter submits the form as in any other field.
        setIsOpen(false);
      }
    } else if (event.key === 'Escape' && isExpanded()) {
      event.preventDefault();
      setIsOpen(false);
    }
  };

  return (
    <div class="relative">
      <Input
        id={props.id}
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={isExpanded() ? 'true' : 'false'}
        aria-activedescendant={isExpanded() && activeIndex() >= 0 ? optionId(activeIndex()) : undefined}
        class="pr-9"
        placeholder={props.placeholder}
        value={props.value}
        onBlur={() => setIsOpen(false)}
        onClick={() => open(false)}
        onInput={(event) => {
          props.onChange(event.currentTarget.value);
          open(true);
        }}
        onKeyDown={handleKeyDown}
      />
      <DropdownIcon />
      <Show when={isExpanded()}>
        <ul
          id={listId}
          role="listbox"
          class="absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-y-auto rounded-md border border-(--glass-control-border) bg-(--color-bg) py-1 text-(--color-txt) shadow-lg"
          // Keeps the focus in the field, whose blur closes the list.
          onMouseDown={(event) => event.preventDefault()}
        >
          <For each={options()}>
            {(option, index) => (
              <li
                id={optionId(index())}
                role="option"
                aria-selected={option === props.value ? 'true' : 'false'}
                class={[
                  'cursor-pointer px-3 py-2 hover:bg-(--color-pri)/15',
                  { 'bg-(--color-pri)/25': index() === activeIndex() },
                ]}
                onClick={() => select(option)}
              >
                {option}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
