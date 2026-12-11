import { readFileSync } from 'node:fs';

/**
 * A Vite plugin that publishes THIRD_PARTY_NOTICES.md next to the built application as THIRD_PARTY_NOTICES.txt.
 * The licences of the bundled font, icons and libraries ask for their notices to travel with every copy of the application.
 */
export function thirdPartyNotices(source = new URL('../THIRD_PARTY_NOTICES.md', import.meta.url)) {
  return {
    name: 'third-party-notices',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: readFileSync(source, 'utf8') });
    },
  };
}
