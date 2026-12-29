import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSession, getSession, renewSessionIfStale } from "../src/session.js";
import { request, stubFetch } from "./helpers.js";

describe("GET /auth/discord/start", () => {
  it("400s when redirect_uri is missing", async () => {
    const res = await request("https://api.test/auth/discord/start");
    expect(res.status).toBe(400);
  });

  it("400s when redirect_uri isn't in ALLOWED_APP_ORIGINS", async () => {
    const res = await request(
      "https://api.test/auth/discord/start?redirect_uri=https://evil.example/callback",
    );
    expect(res.status).toBe(400);
  });

  it("400s a feedback-only origin: it never receives a session token", async () => {
    const res = await request(
      "https://api.test/auth/discord/start?redirect_uri=https://ref.ledgermain.app/",
    );
    expect(res.status).toBe(400);
  });

  it("redirects to Discord's authorize endpoint for an allowed redirect_uri", async () => {
    const res = await request(
      "https://api.test/auth/discord/start?redirect_uri=http://localhost:5173/",
      { redirect: "manual" },
    );
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe("https://discord.com");
    expect(location.pathname).toBe("/oauth2/authorize");
    expect(location.searchParams.get("client_id")).toBe(env.DISCORD_CLIENT_ID);
    expect(location.searchParams.get("state")).toBeTruthy();
  });
});

describe("GET /auth/discord/callback", () => {
  it("400s when code/state are missing", async () => {
    const res = await request("https://api.test/auth/discord/callback");
    expect(res.status).toBe(400);
  });

  it("400s on an unknown/expired state", async () => {
    const res = await request(
      "https://api.test/auth/discord/callback?code=abc&state=not-a-real-nonce",
    );
    expect(res.status).toBe(400);
  });
});

describe("OAuth login-CSRF (browser-nonce cookie)", () => {
  afterEach(() => vi.unstubAllGlobals());

  /**
   * Drive the real /start endpoint and pull out the two halves the callback
   * must correlate: the `state` param sent to GitHub and the browser-nonce
   * cookie set on the initiating browser.
   */
  async function startFlow(): Promise<{ state: string; cookie: string }> {
    const res = await request(
      "https://api.test/auth/discord/start?redirect_uri=http://localhost:5173/",
      { redirect: "manual" },
    );
    expect(res.status).toBe(302);
    const state = new URL(res.headers.get("location")!).searchParams.get("state")!;
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toContain("__Host-oauth_nonce=");
    expect(setCookie).toContain("HttpOnly");
    const cookie = setCookie.split(";")[0]!; // "name=value"
    return { state, cookie };
  }

  it("400s a callback with a valid state but no nonce cookie", async () => {
    const { state } = await startFlow();
    const res = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("not initiated by this browser");
  });

  it("400s a callback whose nonce cookie doesn't match the state record", async () => {
    const { state } = await startFlow();
    const res = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`, {
      headers: { cookie: "__Host-oauth_nonce=wrong-nonce-value" },
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("not initiated by this browser");
  });

  it("burns the state on a failed cookie check (single use even when rejected)", async () => {
    const { state, cookie } = await startFlow();
    const first = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`);
    expect(first.status).toBe(400);
    // Replaying with the CORRECT cookie must now fail on the state itself.
    const replay = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`, {
      headers: { cookie },
    });
    expect(replay.status).toBe(400);
    expect(await replay.text()).toContain("Invalid or expired OAuth state");
  });

  it("a matching nonce cookie signs in as the Discord user and spends the cookie", async () => {
    const { state, cookie } = await startFlow();
    const replies = [
      Response.json({ access_token: "discord-token" }),
      Response.json({ id: "123456789012345678" }),
    ];
    const calls = stubFetch(async () => replies.shift()!);
    const res = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`, {
      headers: { cookie },
      redirect: "manual",
    });

    expect(calls.map((c) => String(c.input))).toEqual([
      "https://discord.com/api/oauth2/token",
      "https://discord.com/api/users/@me",
    ]);
    expect(String(calls[0]!.init!.body)).toContain("code=abc");
    expect(new Headers(calls[1]!.init!.headers).get("authorization")).toBe("Bearer discord-token");

    expect(res.status).toBe(302);
    expect(res.headers.get("set-cookie")).toContain("__Host-oauth_nonce=; Max-Age=0");
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe("http://localhost:5173");
    const token = new URLSearchParams(location.hash.slice(1)).get("session")!;
    const me = await request("https://api.test/api/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(await me.json()).toEqual({ ownerId: "discord:123456789012345678" });
  });

  it("502s without a session when Discord refuses the code", async () => {
    const { state, cookie } = await startFlow();
    stubFetch(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    const res = await request(`https://api.test/auth/discord/callback?code=abc&state=${state}`, {
      headers: { cookie },
      redirect: "manual",
    });
    expect(res.status).toBe(502);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toContain("Discord token exchange failed");
  });
});

describe("session-gated routes", () => {
  it("GET /api/me 401s without a session", async () => {
    const res = await request("https://api.test/api/me");
    expect(res.status).toBe(401);
  });

  it("GET /api/me returns the session's ownerId", async () => {
    const token = await createSession(env.KV, "discord:42");
    const res = await request("https://api.test/api/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ownerId: "discord:42" });
  });

  it("ignores a malformed Authorization header", async () => {
    const res = await request("https://api.test/api/me", {
      headers: { authorization: "not-a-bearer-token" },
    });
    expect(res.status).toBe(401);
  });

  it("renews a session that hasn't been renewed in a day", async () => {
    const token = await createSession(env.KV, "discord:42");
    const session = (await getSession(env.KV, token))!;
    const created = Date.parse(session.createdAt);

    await renewSessionIfStale(env.KV, token, session, created + 1000 * 60 * 60);
    expect((await getSession(env.KV, token))?.renewedAt).toBeUndefined();

    const later = created + 1000 * 60 * 60 * 25;
    await renewSessionIfStale(env.KV, token, session, later);
    expect((await getSession(env.KV, token))?.renewedAt).toBe(new Date(later).toISOString());
  });

  it("POST /auth/logout invalidates the session", async () => {
    const token = await createSession(env.KV, "discord:42");
    const logoutRes = await request("https://api.test/auth/logout", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logoutRes.status).toBe(204);
    expect(await getSession(env.KV, token)).toBeNull();

    const meRes = await request("https://api.test/api/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.status).toBe(401);
  });
});

describe("unmatched routes", () => {
  it("404s", async () => {
    const res = await request("https://api.test/nope");
    expect(res.status).toBe(404);
  });
});
