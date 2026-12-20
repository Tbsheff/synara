import { anthropicRequest } from "./anthropic.js";
export { ContainerProxy } from "@cloudflare/containers";
import { Container, getContainer } from "@cloudflare/containers";

export class ClaudeSandbox extends Container {
  defaultPort = 8787;
  sleepAfter = "30m";
  enableInternet = true;
  interceptHttps = true;
  static outboundByHost = { "api.anthropic.com": anthropicRequest };
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const encoder = new TextEncoder();
    const actual = encoder.encode(request.headers.get("Authorization") ?? "");
    const expected = encoder.encode("Bearer " + env.WORKER_TOKEN);
    if (
      !env.WORKER_TOKEN ||
      !env.ANTHROPIC_API_KEY ||
      actual.length !== expected.length ||
      !crypto.subtle.timingSafeEqual(actual, expected) ||
      !/^\/agent-cloud-[a-f0-9]{32}$/.test(path) ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    ) {
      return new Response(null, { status: 403 });
    }
    const clean = new Request(request);
    clean.headers.delete("Authorization");
    return getContainer(env.SANDBOX, path.slice(1)).fetch(clean);
  },
};
