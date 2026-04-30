import { registerPlugin } from '@capacitor/core';

import type { TelloLinkPlugin } from './definitions';

const TelloLink = registerPlugin<TelloLinkPlugin>('TelloLink', {
  web: () => import('./web').then((m) => new m.TelloLinkWeb()),
});

export * from './definitions';
export { TelloLink };
