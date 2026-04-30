import { registerPlugin } from '@capacitor/core';
const TelloLink = registerPlugin('TelloLink', {
    web: () => import('./web').then((m) => new m.TelloLinkWeb()),
});
export * from './definitions';
export { TelloLink };
//# sourceMappingURL=index.js.map