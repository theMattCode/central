/* @vitest-environment jsdom */

import { cleanup, render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Combobox } from '@/components/Combobox/Combobox.tsx';

describe('Combobox', () => {
  const onSubmit = vi.fn((event: Event) => event.preventDefault());

  afterEach(() => {
    cleanup();
    onSubmit.mockClear();
  });

  function renderCombobox(initialValue = '') {
    const [value, setValue] = createSignal(initialValue);
    render(() => (
      <form onSubmit={onSubmit}>
        <label for="fruit">Fruit</label>
        <Combobox id="fruit" options={['Apple', 'Banana', 'Pineapple']} value={value()} onChange={setValue} />
      </form>
    ));
    return screen.getByLabelText<HTMLInputElement>('Fruit');
  }
  const offered = () => screen.queryAllByRole('option').map((option) => option.textContent);

  it('offers every option on click, also if it is filled, and takes over the clicked one', async () => {
    const input = renderCombobox('Apple');
    expect(offered()).toEqual([]);

    await userEvent.click(input);
    expect(offered()).toEqual(['Apple', 'Banana', 'Pineapple']);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('Apple');

    await userEvent.click(screen.getByRole('option', { name: 'Banana' }));
    expect(input.value).toBe('Banana');
    expect(offered()).toEqual([]);
    expect(document.activeElement).toBe(input);
  });

  it('narrows the options while typing and accepts other text', async () => {
    const input = renderCombobox();

    await userEvent.type(input, 'APPLE');
    expect(offered()).toEqual(['Apple', 'Pineapple']);

    await userEvent.type(input, ' pie');
    expect(offered()).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.value).toBe('APPLE pie');
  });

  it('can be used with the keyboard', async () => {
    const input = renderCombobox();
    await userEvent.tab();
    expect(offered()).toEqual([]);

    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    const active = document.getElementById(input.getAttribute('aria-activedescendant')!);
    expect(active?.textContent).toBe('Banana');

    await userEvent.keyboard('{Enter}');
    expect(input.value).toBe('Banana');
    expect(offered()).toEqual([]);
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.keyboard('{ArrowUp}{ArrowUp}{Enter}');
    expect(input.value).toBe('Pineapple');
  });

  it('submits the form on Enter if no option is active', async () => {
    const input = renderCombobox();

    await userEvent.type(input, 'App{Enter}');

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(input.value).toBe('App');
    expect(offered()).toEqual([]);
  });

  it('closes on Escape and when the field is left', async () => {
    const input = renderCombobox();
    await userEvent.click(input);
    await userEvent.keyboard('{Escape}');
    expect(offered()).toEqual([]);

    await userEvent.click(input);
    expect(offered()).toHaveLength(3);
    await userEvent.tab();
    expect(offered()).toEqual([]);
  });
});
