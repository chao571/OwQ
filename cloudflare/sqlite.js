// node:sqlite is not available on Cloudflare. common.js uses Durable Object storage there.
export class DatabaseSync {
  constructor() {
    throw new Error('node:sqlite is not available on Cloudflare')
  }
}
