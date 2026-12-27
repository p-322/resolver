// A code that leads nowhere, and everything else a visitor may ask.
import assert from "node:assert/strict";
import { suite, test, type TestContext } from "node:test";
import { ask, start, type Running } from "./setup.ts";

const NAME = "papers.harbour.example";
const begin = (context: TestContext): Promise<Running> =>
  start(
    context,
    {
      names: {
        [NAME]: { languages: ["en", "nl"], find: [{ list: "papers" }] },
      },
    },
    {
      "papers.json": {
        entries: [
          { code: "live", to: [{ address: "https://harbour.example/live/" }] },
          { code: "soon", state: "registered", about: { title: "Secret" } },
          {
            code: "gone",
            state: "withdrawn",
            to: [{ address: "https://harbour.example/gone/" }],
          },
        ],
      },
    },
  );
const DUTCH = { "accept-language": "nl" };

suite("A code that leads nowhere", () => {
  test("registered: it says so, and gives nothing away of what is coming", async (context) => {
    const { get } = await begin(context);
    const english = await get(NAME, "/soon");
    assert.equal(english.status, 200);
    assert.match(english.body, /registered/iu);
    assert.match(english.body, /<html lang="en"/u);
    assert.match((await get(NAME, "/soon/nl")).body, /geregistreerd/iu);
    for (const path of ["/soon", "/soon?info"]) {
      assert.ok(!(await get(NAME, path)).body.includes("Secret"), path);
    }
  });

  test("withdrawn: gone, and nobody is sent to the address it had", async (context) => {
    const { get } = await begin(context);
    const answer = await get(NAME, "/gone");
    assert.equal(answer.status, 410);
    assert.equal(answer.to, undefined);
    assert.match(answer.body, /withdrawn/iu);
    assert.match((await get(NAME, "/gone", DUTCH)).body, /ingetrokken/iu);
  });

  test("unknown: it does not claim there is nothing, and shows the code safely", async (context) => {
    const { get } = await begin(context);
    const answer = await get(NAME, "/%3Cscript%3Ealert(1)%3C%2Fscript%3E");
    assert.equal(answer.status, 404);
    assert.match(answer.body, /we don.t know this code/iu);
    assert.ok(answer.body.includes("&lt;script&gt;"));
    assert.ok(!answer.body.includes("<script>"));
    assert.match(
      (await get(NAME, "/none", DUTCH)).body,
      /kennen deze code (hier )?niet/iu,
    );
  });

  test("a name that is not in the settings, and no code at all, are unknown too", async (context) => {
    const { get } = await begin(context);
    assert.equal((await get("other.example", "/live")).status, 404);
    assert.equal((await get(NAME, "/")).status, 404);
  });

  test("an address no one can read is unknown, and the next visitor is served", async (context) => {
    const { get } = await begin(context);
    for (const path of [
      "/%E0%A4%A",
      "/%00",
      "//evil.example/live",
      "/../live/",
    ]) {
      assert.equal((await get(NAME, path)).status, 404, path);
    }
    assert.equal((await get(NAME, "/live")).status, 302);
  });
});

suite("Everything else", () => {
  test("/_health answers under every name", async (context) => {
    const { get } = await begin(context);
    const answer = await get(NAME, "/_health");
    assert.equal(answer.status, 200);
    assert.equal(answer.body, "ok");
  });

  test("search engines stay out, preview services may come in", async (context) => {
    const { get } = await begin(context);
    const robots = (await get(NAME, "/robots.txt")).body;
    assert.match(robots, /User-agent: LinkedInBot\s+Allow: \//u);
    assert.match(robots, /User-agent: \*\s+Disallow: \//u);
    for (const path of ["/live", "/none", "/soon", "/gone"]) {
      const answer = await get(NAME, path);
      assert.match(String(answer.headers["x-robots-tag"]), /noindex/u, path);
    }
  });

  test("HEAD gives the same without a body, and any other method is refused", async (context) => {
    const { resolver } = await begin(context);
    const head = await ask(resolver.url, NAME, "/live", { method: "HEAD" });
    assert.equal(head.status, 302);
    assert.equal(head.to, "https://harbour.example/live/");
    for (const method of ["POST", "PUT", "DELETE"]) {
      const answer = await ask(resolver.url, NAME, "/live", { method });
      assert.equal(answer.status, 405, method);
    }
  });

  test("the log says what was asked and answered, and nothing about who asked", async (context) => {
    const { get, lines } = await begin(context);
    await get(NAME, "/live?name=Piet", {
      "user-agent": "a-recognisable-browser",
      "x-forwarded-for": "203.0.113.9",
      "cf-connecting-ip": "203.0.113.9",
      referer: "https://mail.example/inbox",
    });
    const line = JSON.parse(lines.at(-1) ?? "{}") as Record<string, unknown>;
    assert.equal(line.name, NAME);
    assert.equal(line.code, "live");
    assert.equal(line.status, 302);
    for (const trace of [
      "Piet",
      "recognisable",
      "203.0.113.9",
      "127.0.0.1",
      "mail.example",
    ]) {
      assert.ok(!lines.join("\n").includes(trace), trace);
    }
  });
});
