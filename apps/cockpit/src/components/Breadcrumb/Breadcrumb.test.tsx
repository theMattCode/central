/* @vitest-environment jsdom */

import { render, screen, waitFor } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/solid-router';
import { expect, it } from 'vitest';
import { Breadcrumb } from '@/components/Breadcrumb/Breadcrumb.tsx';

it('navigates inside of the app when a crumb is clicked', async () => {
  const root = createRootRoute({
    component: () => (
      <>
        <Breadcrumb />
        <Outlet />
      </>
    ),
    staticData: { crumb: { label: 'Home' } },
  });
  const page = createRoute({
    getParentRoute: () => root,
    path: '/page',
    component: () => <p>Content</p>,
    staticData: { crumb: { label: 'Page' } },
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/page'] }),
    defaultNotFoundComponent: () => <p>Start</p>,
  });
  render(() => <RouterProvider router={router} />);
  expect((await screen.findByRole('link', { name: 'Page' })).getAttribute('href')).toBe('/page');

  await userEvent.click(screen.getByRole('link', { name: 'Home' }));

  await waitFor(() => expect(router.state.location.pathname).toBe('/'));
});
