import { createBrowserRouter, type RouteObject } from 'react-router';
import { NotFound, RouteError } from './ErrorPage';
import type { FeatureRoute, Load } from './feature';
import { PAPER_TABS, ROUTES } from './features';
import { FullWindow, Shell } from './Shell';

const lazy = (load: Load<object>) => async () => ({ Component: (await load()).default });
const page = ({ path, load }: FeatureRoute): RouteObject =>
  path === '' ? { index: true, lazy: lazy(load), errorElement: <RouteError /> } : { path, lazy: lazy(load), errorElement: <RouteError /> };

export const createRouter = () =>
  createBrowserRouter(
    [
      {
        errorElement: <RouteError />,
        HydrateFallback: () => null,
        children: [
          { element: <FullWindow />, children: ROUTES.filter((r) => r.fullWindow).map(page) },
          {
            element: <Shell />,
            children: [
              ...ROUTES.filter((r) => !r.fullWindow).map(page),
              {
                path: 'papers/:paperId',
                errorElement: <RouteError />,
                lazy: lazy(() => import('../features/papers/PaperPage')),
                children: PAPER_TABS.map(page),
              },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
    ],
    // The last slash matters: without it the home page becomes /app, which is outside the offline copy's scope.
    { basename: '/app/' },
  );
