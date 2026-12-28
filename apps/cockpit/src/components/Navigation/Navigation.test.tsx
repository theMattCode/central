/* @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/solid-router';
import { Navigation } from '@/components/Navigation/Navigation.tsx';

async function renderNavigation(path = '/') {
  const router = createRouter({
    routeTree: createRootRoute({ component: Navigation }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(() => <RouterProvider router={router} />);
  await screen.findByLabelText('Collapse navigation');
  return router;
}

describe('Navigation', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps the logo visible while toggling desktop navigation width state', async () => {
    await renderNavigation();

    const collapseButton = screen.getByLabelText('Collapse navigation');
    const desktopNavigation = collapseButton.closest('aside');

    expect(desktopNavigation).toBeDefined();
    expect(desktopNavigation?.className).toContain('w-64');
    expect(screen.getAllByLabelText('Central logo').length).toBeGreaterThan(0);

    fireEvent.click(collapseButton);
    flush();

    expect(screen.getByLabelText('Expand navigation')).toBeDefined();
    expect(desktopNavigation?.className).toContain('w-16');
    expect(screen.getAllByLabelText('Central logo').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByLabelText('Expand navigation'));
    flush();

    expect(screen.getByLabelText('Collapse navigation')).toBeDefined();
    expect(desktopNavigation?.className).toContain('w-64');
  });

  it('opens and closes the mobile drawer', async () => {
    await renderNavigation();

    expect(screen.queryByLabelText('Close mobile navigation')).toBeNull();

    fireEvent.click(screen.getByLabelText('Open mobile navigation'));
    flush();
    expect(screen.getByLabelText('Close mobile navigation')).toBeDefined();

    fireEvent.click(screen.getByLabelText('Close mobile navigation'));
    flush();
    expect(screen.queryByLabelText('Close mobile navigation')).toBeNull();
  });

  it('renders primary route links', async () => {
    await renderNavigation();

    const linkLabels = screen.getAllByRole('link').map((link) => ({
      href: link.getAttribute('href'),
      label: link.textContent?.trim(),
    }));

    expect(linkLabels).toEqual([
      { href: '/', label: 'Overview' },
      { href: '/finance/transactions', label: 'Transactions' },
      { href: '/finance/accounts', label: 'Accounts' },
    ]);
  });

  it('navigates client-side without reloading the document', async () => {
    const router = await renderNavigation();

    const [accountsLink] = screen.getAllByRole('link', { name: 'Accounts' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    accountsLink.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/finance/accounts'));
  });

  it('applies the item styling to router links', async () => {
    await renderNavigation();

    const [accountsLink] = screen.getAllByRole('link', { name: 'Accounts' });

    expect(accountsLink.classList).toContain('gap-2');
    expect(accountsLink.classList).toContain('glass-item');
  });

  it('marks only the link of the current route as active', async () => {
    await renderNavigation();

    const [overviewLink] = screen.getAllByRole('link', { name: 'Overview' });
    const [accountsLink] = screen.getAllByRole('link', { name: 'Accounts' });

    expect(overviewLink.getAttribute('aria-current')).toBe('page');
    expect(accountsLink.getAttribute('aria-current')).toBeNull();
  });

  it('does not keep the overview link active on other routes', async () => {
    await renderNavigation('/finance/accounts');

    const [overviewLink] = screen.getAllByRole('link', { name: 'Overview' });
    const [accountsLink] = screen.getAllByRole('link', { name: 'Accounts' });

    expect(overviewLink.getAttribute('aria-current')).toBeNull();
    expect(accountsLink.getAttribute('aria-current')).toBe('page');
  });
});
