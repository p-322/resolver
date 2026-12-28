// Where a name looks: a list, a large list in files elsewhere, a rule; and in what order.
import assert from "node:assert/strict";
import { suite, test, type TestContext } from "node:test";
import { ask, folderWith, LOCAL, start, startFiles } from "./setup.ts";
import { startResolver, type List } from "../src/resolver.ts";

const OBJECTS = "id.museum.example";
const LAMP = "ab12cd34";
const BELL = "ab99ffff";
const ARCHIVE = "https://archive.example/ark:/12345/{code}";

async function museum(context: TestContext) {
  const files = await startFiles(context, {
    "/arks/ab1.json": JSON.stringify({
      [LAMP]: "https://museum.example/lamp?id=1",
    }),
    "/arks/ab9.json": JSON.stringify({ other: "https://museum.example/other" }),
    "/arks/bad.json": "<html>not a list</html>",
  });
  const running = await start(
    context,
    {
      names: {
        [OBJECTS]: {
          ark: "12345",
          arkOnly: true,
          languages: ["en", "nl"],
          find: [
            { list: "new" },
            { files: `${files.url}arks/`, characters: 3 },
            { rule: ARCHIVE },
          ],
        },
        "papers.example": { languages: ["en"], find: [{ list: "papers" }] },
      },
    },
    {
      "new.json": {
        entries: [
          { code: "ab1new", to: [{ address: "https://museum.example/new" }] },
        ],
      },
      "papers.json": {
        entries: [
          { code: "paper", to: [{ address: "https://papers.example/1" }] },
        ],
      },
    },
  );
  return { files, ...running };
}

suite("Where a name looks", () => {
  test("in the order of its settings: its list, the files, the rule", async (context) => {
    const { get, files } = await museum(context);
    assert.equal(
      (await get(OBJECTS, "/ark:/12345/ab1new")).to,
      "https://museum.example/new",
    );
    assert.deepEqual(files.asked, []);
    assert.equal(
      (await get(OBJECTS, `/ark:/12345/${LAMP}`)).to,
      "https://museum.example/lamp?id=1",
    );
    assert.deepEqual(files.asked, ["/arks/ab1.json"]);
    assert.equal(
      (await get(OBJECTS, `/ark:/12345/${BELL}`)).to,
      `https://archive.example/ark:/12345/${BELL}`,
    );
    // There is no file for these first characters at all.
    assert.equal(
      (await get(OBJECTS, "/ark:12345/zz00")).to,
      "https://archive.example/ark:/12345/zz00",
    );
  });

  test("a file is asked for once, however many visitors come for it", async (context) => {
    const { get, files } = await museum(context);
    await Promise.all([
      get(OBJECTS, `/ark:/12345/${LAMP}`),
      get(OBJECTS, `/ark:/12345/${LAMP}`),
    ]);
    await get(OBJECTS, `/ark:/12345/${LAMP}`);
    assert.deepEqual(files.asked, ["/arks/ab1.json"]);
  });

  test("when the files cannot be reached it says so, and does not send people on to the rule", async (context) => {
    const { get, files } = await museum(context);
    files.fail(500);
    const answer = await get(OBJECTS, `/ark:/12345/${LAMP}`);
    assert.equal(answer.status, 503);
    assert.equal(answer.to, undefined);
    assert.ok(Number(answer.headers["retry-after"]) > 0);
    files.fail(0);
    assert.equal((await get(OBJECTS, `/ark:/12345/${LAMP}`)).status, 302);
    // Something answers, but it is not a list.
    assert.equal((await get(OBJECTS, "/ark:/12345/bad1")).status, 503);
  });

  test("the log says which code could not be looked up and why, and nothing about who asked", async (context) => {
    const { get, files, lines } = await museum(context);
    await get(OBJECTS, `/ark:/12345/${LAMP}`);
    files.fail(500);
    await get(OBJECTS, "/ark:/12345/zz00?name=Piet", {
      "user-agent": "a-recognisable-browser",
      "x-forwarded-for": "203.0.113.9",
      "cf-connecting-ip": "203.0.113.9",
      referer: "https://mail.example/inbox",
    });
    assert.equal(lines.length, 1);
    const [written = "{}"] = lines;
    const line = JSON.parse(written) as Record<string, unknown>;
    assert.equal(line.severity, "error");
    assert.equal(line.name, OBJECTS);
    assert.equal(line.code, "ark:/12345/zz00");
    assert.equal(line.status, 503);
    assert.match(String(line.why), /zz0\.json.*500/u);
    for (const trace of [
      "Piet",
      "recognisable",
      "203.0.113.9",
      "mail.example",
    ]) {
      assert.ok(!written.includes(trace), trace);
    }
  });

  test("a code cannot lead the resolver to another file, or the visitor to another site", async (context) => {
    const { get, files } = await museum(context);
    for (const code of [
      "..%2F..%2Fsecret",
      "%2F%2Fevil.example",
      "@evil.example",
    ]) {
      const { to } = await get(OBJECTS, `/ark:/12345/${code}`);
      if (to !== undefined) {
        assert.equal(new URL(to).host, "archive.example", code);
        assert.ok(new URL(to).pathname.startsWith("/ark:/12345/"), code);
      }
    }
    assert.ok(files.asked.every((path) => /^\/arks\/\w{3}\.json$/u.test(path)));
  });

  test("a name for ARKs only does not send everything else to its rule", async (context) => {
    const { get } = await museum(context);
    for (const path of ["/favicon.ico", `/${LAMP}`, "/"]) {
      assert.equal((await get(OBJECTS, path)).status, 404, path);
    }
  });

  test("a code of one name is not found under another", async (context) => {
    const { get } = await museum(context);
    assert.equal((await get("papers.example", "/paper")).status, 302);
    assert.equal((await get("papers.example", "/ab1new")).status, 404);
    assert.equal(
      (await get("papers.example", `/ark:/12345/${LAMP}`)).status,
      404,
    );
  });
});

suite("A list from a spreadsheet", () => {
  const settings = {
    names: {
      "id.example": { languages: ["en", "nl"], find: [{ list: "sheet" }] },
    },
  };

  test("a comma or a semicolon, quotes, an empty line and Excel's hidden first character", async (context) => {
    for (const sheet of [
      "code,address\nlamp,https://museum.example/lamp\n",
      "\uFEFFcode;address\r\nlamp;https://museum.example/lamp\r\n\r\n",
      '"address","code"\n"https://museum.example/lamp","lamp"\n',
    ]) {
      const { get } = await start(context, settings, { "sheet.csv": sheet });
      assert.equal(
        (await get("id.example", "/lamp")).to,
        "https://museum.example/lamp",
        sheet,
      );
    }
  });

  test("a code on two lines, one per language, leads to both", async (context) => {
    const { get } = await start(context, settings, {
      "sheet.csv":
        'code,address,language\nlamp,"https://museum.example/lamp?a=1,2",en\nlamp,https://museum.example/nl/lamp,nl\n',
    });
    assert.equal(
      (await get("id.example", "/lamp")).to,
      "https://museum.example/lamp?a=1,2",
    );
    assert.equal(
      (await get("id.example", "/lamp/nl")).to,
      "https://museum.example/nl/lamp",
    );
  });
});

/** So that one that should not have started does not keep the tests waiting. */
async function startAndStop(folder: string): Promise<void> {
  const resolver = await startResolver({ folder, listen: LOCAL });
  await resolver.close();
}

suite("Wrong settings", () => {
  test("it does not start, and says what is wrong and where", async (context) => {
    const good = { languages: ["en"], find: [{ list: "papers" }] };
    const papers = { "papers.json": { entries: [] } };
    const line = (entry: object) => ({
      "papers.json": JSON.stringify({ entries: [entry] }),
    });
    const cases: [string, unknown, Record<string, List | string>, RegExp][] = [
      ["no names", {}, {}, /names/u],
      [
        "a setting that does not exist",
        { names: { "a.example": { ...good, langauges: [] } } },
        papers,
        /langauges/u,
      ],
      [
        "no languages",
        { names: { "a.example": { ...good, languages: [] } } },
        papers,
        /languages/u,
      ],
      [
        "a list that is not there",
        { names: { "a.example": good } },
        {},
        /papers/u,
      ],
      [
        "a rule without its place for the code",
        {
          names: {
            "a.example": { ...good, find: [{ rule: "https://b.example/" }] },
          },
        },
        {},
        /\{code\}/u,
      ],
      [
        "a rule whose site depends on the code",
        {
          names: {
            "a.example": {
              ...good,
              find: [{ rule: "https://{code}.example/" }],
            },
          },
        },
        {},
        /rule/u,
      ],
      [
        "only ARKs without a number",
        { names: { "a.example": { ...good, arkOnly: true } } },
        papers,
        /ark/u,
      ],
      [
        "an address that is not a web address",
        { names: { "a.example": good } },
        line({ code: "x1", to: [{ address: "javascript:alert(1)" }] }),
        /x1/u,
      ],
      [
        "a code that occurs twice",
        { names: { "a.example": good } },
        {
          "papers.json": JSON.stringify({
            entries: [
              { code: "x2", state: "registered" },
              { code: "x2", state: "registered" },
            ],
          }),
        },
        /x2/u,
      ],
    ];
    for (const [what, settings, lists, says] of cases) {
      const folder = await folderWith(context, settings, lists);
      await assert.rejects(startAndStop(folder), says, what);
    }
  });

  test("lists can be sent in only when the entrance for it is given, and the other way round", async (context) => {
    const settings = {
      names: { "a.example": { languages: ["en"], find: [{ list: "papers" }] } },
      receive: { papers: { keySha256: "0".repeat(64) } },
    };
    const folder = await folderWith(context, settings);
    await assert.rejects(startAndStop(folder), /receive/u);
    const closed = await start(
      context,
      { names: settings.names },
      { "papers.json": { entries: [] } },
    );
    assert.equal(closed.resolver.receiveUrl, null);
    assert.equal(
      (await ask(closed.resolver.url, "a.example", "/lists/papers")).status,
      404,
    );
  });
});
