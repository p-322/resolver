// A list that another program sends in.
import assert from "node:assert/strict";
import { suite, test, type TestContext } from "node:test";
import type { Entry } from "../src/resolver.ts";
import { ask, KEY, sha256, start, type Running } from "./setup.ts";

const NAME = "papers.harbour.example";

const begin = (context: TestContext): Promise<Running> =>
  start(
    context,
    {
      names: {
        [NAME]: {
          languages: ["en", "nl"],
          find: [{ list: "sent" }, { list: "by-hand" }],
        },
      },
      receive: { sent: { keySha256: sha256(KEY) } },
    },
    {
      "by-hand.json": {
        entries: [
          { code: "status", to: [{ address: "https://harbour.example/ok" }] },
        ],
      },
    },
  );

const to = (
  code: string,
  address = `https://harbour.example/${code}`,
): Entry => ({
  code,
  to: [{ address }],
});
const list = (entries: unknown[], permanent = true): string =>
  JSON.stringify({ permanent, entries });

suite("Sending a list in", () => {
  test("it is used at once, next to a list put there by hand", async (context) => {
    const { get, send } = await begin(context);
    assert.equal((await get(NAME, "/a")).status, 404);
    assert.equal((await send("sent", list([to("a"), to("b")]))).status, 200);
    assert.equal((await get(NAME, "/a")).to, "https://harbour.example/a");
    assert.equal((await get(NAME, "/status")).status, 302);
  });

  test("the next one takes its place: an address moves, a code is added", async (context) => {
    const { get, send } = await begin(context);
    await send("sent", list([to("a")]));
    await send("sent", list([to("a", "https://new.example/a"), to("c")]));
    assert.equal((await get(NAME, "/a")).to, "https://new.example/a");
    assert.equal((await get(NAME, "/c")).status, 302);
  });

  test("after a restart it is still there, without anyone sending it", async (context) => {
    const { get, send, restart } = await begin(context);
    await send("sent", list([to("a")]));
    await restart();
    assert.equal((await get(NAME, "/a")).to, "https://harbour.example/a");
  });

  test("the sender can see what is there: how many, and the SHA-256 of what it sent", async (context) => {
    const { send, resolver } = await begin(context);
    const headers = { authorization: `Bearer ${KEY}` };
    const what = async (): Promise<unknown> =>
      JSON.parse(
        (
          await ask(resolver.receiveUrl ?? "", "inside", "/lists/sent", {
            headers,
          })
        ).body,
      );
    assert.deepEqual(await what(), { entries: 0, sha256: null });
    const body = list([to("a"), to("b")]);
    await send("sent", body);
    assert.deepEqual(await what(), { entries: 2, sha256: sha256(body) });
  });

  test("what is there is also known after a restart", async (context) => {
    const running = await begin(context);
    const body = list([to("a")]);
    await running.send("sent", body);
    await running.restart();
    const answer = await ask(
      running.resolver.receiveUrl ?? "",
      "inside",
      "/lists/sent",
      { headers: { authorization: `Bearer ${KEY}` } },
    );
    assert.deepEqual(JSON.parse(answer.body), {
      entries: 1,
      sha256: sha256(body),
    });
  });
});

suite("Who may send", () => {
  test("nobody without the list's key", async (context) => {
    const { get, send } = await begin(context);
    for (const key of [null, "", "wrong", sha256(KEY)]) {
      assert.equal((await send("sent", list([to("a")]), key)).status, 401);
    }
    assert.equal((await get(NAME, "/a")).status, 404);
  });

  test("not a list that is kept by hand, or one that does not exist", async (context) => {
    const { get, send } = await begin(context);
    for (const name of ["by-hand", "none", "..%2Fresolver"]) {
      const answer = await send(
        name,
        list([to("status", "https://evil.example/")]),
      );
      assert.ok([401, 404].includes(answer.status), name);
    }
    assert.equal((await get(NAME, "/status")).to, "https://harbour.example/ok");
  });

  test("not through the visitors' entrance, with the right key either", async (context) => {
    const { get, resolver } = await begin(context);
    const answer = await ask(resolver.url, NAME, "/lists/sent", {
      method: "PUT",
      headers: { authorization: `Bearer ${KEY}` },
      body: list([to("a")]),
    });
    assert.equal(answer.status, 405);
    assert.equal((await get(NAME, "/a")).status, 404);
  });
});

suite("A list that is refused", () => {
  test("the reason names the code, and the old list stays, after a restart too", async (context) => {
    const { get, send, restart } = await begin(context);
    await send(
      "sent",
      list([to("a"), to("b"), { code: "soon", state: "registered" }]),
    );
    const refused: [string, string, RegExp][] = [
      ["not JSON", '{"entries": [', /JSON/u],
      ["empty", list([]), /empty/u],
      [
        "an entry without a code",
        list([to("a"), to("b"), { to: [] }]),
        /code/u,
      ],
      ["a code twice", list([to("a"), to("b"), to("b")]), /\bb\b/u],
      [
        "a code that leads nowhere",
        list([to("a"), to("b"), { code: "d" }]),
        /\bd\b/u,
      ],
      [
        "not a web address",
        list([to("a"), to("b", "ftp://x.example/")]),
        /\bb\b/u,
      ],
      [
        "a field that does not exist",
        list([to("a"), { ...to("b"), adress: "x" }]),
        /adress/u,
      ],
      ["a permanent code is missing", list([to("a")]), /\bb\b/u],
      [
        "a permanent code is hidden again",
        list([to("a"), { code: "b", state: "registered" }]),
        /\bb\b/u,
      ],
      ["no longer permanent", list([to("a")], false), /permanent/u],
    ];
    for (const [what, body, says] of refused) {
      const answer = await send("sent", body);
      assert.equal(answer.status, 422, what);
      assert.match(answer.body, says, what);
      assert.equal(
        (await get(NAME, "/b")).to,
        "https://harbour.example/b",
        what,
      );
    }
    await restart();
    assert.equal((await get(NAME, "/b")).status, 302);
  });

  test("the log says which list was refused and why, and never has the key", async (context) => {
    const { send, lines } = await begin(context);
    await send("sent", list([to("a"), to("b")]));
    assert.deepEqual(lines, []);
    await send("sent", list([to("a")]));
    await send("sent", list([to("a"), to("b")]), "a-wrong-key");
    const said = lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    assert.deepEqual(
      said.map((one) => [one.severity, one.list, one.status]),
      [
        ["warn", "/lists/sent", 422],
        ["warn", "/lists/sent", 401],
      ],
    );
    assert.match(String(said[0]?.why), /\bb\b/u);
    for (const key of [KEY, "a-wrong-key"]) {
      assert.ok(!lines.join("\n").includes(key));
    }
  });

  test("a permanent code may be withdrawn, and one that was only registered may go", async (context) => {
    const { get, send } = await begin(context);
    await send("sent", list([to("a"), { code: "soon", state: "registered" }]));
    const answer = await send(
      "sent",
      list([{ code: "a", state: "withdrawn" }]),
    );
    assert.equal(answer.status, 200);
    assert.equal((await get(NAME, "/a")).status, 410);
    assert.equal((await get(NAME, "/soon")).status, 404);
  });

  test("in a list that is not permanent a code may go", async (context) => {
    const { get, send } = await begin(context);
    await send("sent", list([to("a"), to("b")], false));
    assert.equal((await send("sent", list([to("a")], false))).status, 200);
    assert.equal((await get(NAME, "/b")).status, 404);
  });
});
