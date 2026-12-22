// The Worker in front of Football Guild Kingdom on Cloudflare. The server runs
// unchanged in a container (../Dockerfile). This starts it when it is asleep
// and passes it the game's WebSocket. The page and its files come from
// Cloudflare's own storage, so the bots that try every address on the Internet
// don't wake the container. wrangler.jsonc, at the top of the repository, sets
// it up.
import { DurableObject } from 'cloudflare:workers';

// The port the server listens on inside the container.
const PORT = 8080;
// The container stops after this long with no request and no open WebSocket,
// and the next visit starts it again in a few seconds. Its disk is empty at
// every start: games last through a stop only when DATABASE_URL is set.
const SLEEP_AFTER_MS = 15 * 60 * 1000;
// The server's settings. They are set on the Worker in Cloudflare (Settings,
// Variables and Secrets), a database's address as a secret, never here.
const SETTINGS = ['DATABASE_URL', 'BOT_DELAY'];

export class GuildKingdom extends DurableObject {
  // The one start in progress, shared by the requests that arrive during it.
  starting;

  constructor(ctx, env) {
    super(ctx, env);
    // This object restarts on every deploy while its container keeps running:
    // give the container its sleep timer again.
    if (ctx.container.running) {
      void ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(SLEEP_AFTER_MS));
    }
  }

  async fetch(request) {
    try {
      this.starting ??= this.startAndWait().finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    } catch (error) {
      console.error('The container did not start:', error);
      return new Response('Football Guild Kingdom is starting. Try again in a moment.\n', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '5' },
      });
    }
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async startAndWait() {
    const container = this.ctx.container;
    const version = this.env.VERSION.id;
    // A container started by an earlier deploy still runs that deploy's image
    // and settings: stop it, so every deploy and every changed setting takes
    // effect on the next request.
    if (container.running && (await this.isStale(version))) await this.stop();
    if (!container.running) {
      const settings = SETTINGS.filter((key) => this.env[key]).map((key) => [key, String(this.env[key])]);
      container.start({
        image: container.images.app,
        // 1/16 vCPU, 256 MiB memory, 2 GB disk: the smallest, and enough.
        instance: 'lite',
        // The server reaches a database, when one is set, over the Internet.
        enableInternet: true,
        env: { PORT: String(PORT), NODE_ENV: 'production', ...Object.fromEntries(settings) },
        labels: { version },
      });
    }
    await container.setInactivityTimeout(SLEEP_AFTER_MS);

    const port = container.getTcpPort(PORT);
    let lastError;
    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        const response = await port.fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (!response.ok) throw new Error(`The health check answered ${response.status}`);
        return;
      } catch (error) {
        lastError = error;
        await scheduler.wait(200);
      }
    }
    throw new Error(`The server did not answer on port ${PORT}`, { cause: lastError });
  }

  // True when the running container was started by another version of this
  // Worker. A container that is still starting has no details yet.
  async isStale(version) {
    const info = await this.ctx.container.inspect();
    return Boolean(info?.image) && info.labels?.version !== version;
  }

  // Asks the server to stop (it saves what is pending on SIGTERM), and ends
  // the container if it has not gone in ten seconds.
  async stop() {
    const container = this.ctx.container;
    const gone = container.monitor().catch(() => {});
    container.signal(15);
    await Promise.race([gone, scheduler.wait(10000)]);
    if (container.running) await container.destroy();
    for (let attempt = 0; container.running && attempt < 50; attempt++) await scheduler.wait(100);
  }
}

export default {
  // Only /ws needs the server. /health is answered here: pages opened before
  // 2026-12-22 ask for it every four minutes, which kept the container awake.
  //
  // One container holds every game in memory, so every visitor reaches the
  // same one.
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/ws') return env.GAME.getByName('main').fetch(request);
    if (pathname === '/health') return Response.json({ ok: true });
    return env.ASSETS.fetch(request);
  },
};
