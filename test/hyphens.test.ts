// An ARK with and without hyphens is the same ARK. A short link is not an ARK: there they count.
// https://datatracker.ietf.org/doc/html/draft-kunze-ark-44#section-3.1
import assert from "node:assert/strict";
import { suite, test, type TestContext } from "node:test";
import { startResolver, type List } from "../src/resolver.ts";
import {
  folderWith,
  KEY,
  LOCAL,
  sha256,
  start,
  startFiles,
  type Running,
} from "./setup.ts";

const ID = "id.museum.example";
const GO = "go.museum.example";
const LAMP = "https://museum.example/lamp";
const LAMP_NL = "https://museum.example/nl/lamp";
const HORN = "https://museum.example/foghorn";
const PAPER = "https://museum.example/paper";

const OBJECTS: List = {
  entries: [
    {
      code: "lamp-1",
      to: [
        { address: LAMP, language: "en" },
        { address: LAMP_NL, language: "nl" },
      ],
    },
    { code: "foghorn", to: [{ address: HORN }] },
    { code: "my-lab:paper:1", to: [{ address: PAPER }] },
  ],
};

const museum = (context: TestContext): Promise<Running> =>
  start(
    context,
    {
      names: {
        [ID]: {
          ark: "12345",
          slashesFor: "my-lab",
          languages: ["en", "nl"],
          find: [{ list: "objects" }],
        },
        // The same list, under a name that has no ARKs.
        [GO]: { languages: ["en"], find: [{ list: "objects" }] },
      },
    },
    { "objects.json": OBJECTS },
  );

suite("Hyphens in an ARK", () => {
  test("have no meaning, wherever they are and whoever left them out", async (context) => {
    const { get } = await museum(context);
    for (const [code, address] of [
      ["lamp-1", LAMP],
      ["lamp1", LAMP],
      ["la-mp-1", LAMP],
      ["lamp--1-", LAMP],
      ["lamp%2D1", LAMP],
      ["fog-horn", HORN],
      ["my-lab:paper:1", PAPER],
      ["mylab/paper/1", PAPER],
      ["m-ylab/pa-per/1", PAPER],
    ]) {
      for (const path of [
        `/ark:12345/${String(code)}`,
        `/ark:/12345/${String(code)}`,
        `/${String(code)}`,
      ]) {
        assert.equal((await get(ID, path)).to, address, path);
      }
    }
  });

  test("nor have the dashes, spaces and line ends that come along from a text", async (context) => {
    const { get } = await museum(context);
    for (const extra of [
      "%E2%80%90",
      "%E2%80%91",
      "%E2%80%93",
      "%E2%80%95",
      "%E2%88%92",
      "%20",
      "%C2%A0",
      "-%0A",
      "-%0D%0A",
      "%09",
    ]) {
      const path = `/ark:12345/lamp${extra}1`;
      assert.equal((await get(ID, path)).to, LAMP, path);
    }
    assert.equal((await get(ID, "/ark:12345/lamp%001")).status, 404);
  });

  test("a language and ?info go behind it as ever, and ?info has the code of the list", async (context) => {
    const { get } = await museum(context);
    assert.equal((await get(ID, "/ark:12345/lamp1/nl")).to, LAMP_NL);
    assert.equal((await get(ID, "/ark:12345/la-mp1/n-l")).to, LAMP_NL);
    const info = await get(ID, "/ark:12345/lamp1?info");
    assert.match(info.body, /^code: lamp-1$/mu);
  });

  test("capitals in the code still count, and only hyphens are no code", async (context) => {
    const { get } = await museum(context);
    for (const path of ["/ark:12345/Lamp1", "/ark:12345/--", "/ark:12345/-"]) {
      assert.equal((await get(ID, path)).status, 404, path);
    }
  });

  test("in the number of the ARK they do not count, and nor do its capitals", async (context) => {
    for (const [ark, asked] of [
      ["12345", "123-45"],
      ["b5060", "B5060"],
      ["B5060", "b5-060"],
    ] as const) {
      const { get } = await start(
        context,
        { names: { [ID]: { ark, languages: ["en"], find: [{ list: "a" }] } } },
        { "a.json": { entries: [{ code: "x", to: [{ address: HORN }] }] } },
      );
      assert.equal((await get(ID, `/ark:${asked}/x`)).to, HORN, asked);
      assert.equal((await get(ID, "/ark:99999/x")).status, 404);
    }
  });

  test("under a name without ARKs a code is what it is, in the same list too", async (context) => {
    const { get } = await museum(context);
    assert.equal((await get(GO, "/lamp-1")).to, LAMP);
    for (const path of ["/lamp1", "/fog-horn", "/lamp%20-1"]) {
      assert.equal((await get(GO, path)).status, 404, path);
    }
  });
});

suite("Hyphens and the other places to look", () => {
  const RULE = "https://archive.example/{code}";
  const begin = async (context: TestContext) => {
    const files = await startFiles(context, {
      "/ab1.json": JSON.stringify({
        ab12cd: LAMP,
        "ab1-3cd": HORN,
        "ab1-same": LAMP,
        ab1same: LAMP,
        "ab1-two": LAMP,
        ab1two: HORN,
      }),
    });
    const find = [{ files: files.url, characters: 3 }, { rule: RULE }];
    const running = await start(context, {
      names: {
        [ID]: { ark: "12345", languages: ["en"], find },
        [GO]: { languages: ["en"], find },
      },
    });
    return { files, ...running };
  };

  test("in files the code is found, and nobody is sent on to the rule", async (context) => {
    const { get, files } = await begin(context);
    for (const [code, address] of [
      ["ab12cd", LAMP],
      ["a-b12cd", LAMP],
      ["-ab1-2cd", LAMP],
      ["ab13cd", HORN],
      ["ab1-3cd", HORN],
      ["ab1same", LAMP],
    ]) {
      const path = `/ark:12345/${String(code)}`;
      assert.equal((await get(ID, path)).to, address, path);
    }
    assert.deepEqual(files.asked, ["/ab1.json"]);
  });

  test("one ARK with two addresses in a file leads to neither, and the log says why", async (context) => {
    const { get, lines } = await begin(context);
    assert.equal((await get(ID, "/ark:12345/ab1two")).status, 503);
    assert.match(lines.join("\n"), /ab1two/u);
    assert.equal((await get(ID, "/ark:12345/ab12cd")).to, LAMP);
  });

  test("a name without ARKs that looks in the same files keeps them apart", async (context) => {
    const { get } = await begin(context);
    await get(ID, "/ark:12345/ab1two");
    assert.equal((await get(GO, "/ab1-two")).to, LAMP);
    assert.equal((await get(GO, "/ab1two")).to, HORN);
    assert.equal(
      (await get(GO, "/ab13cd")).to,
      "https://archive.example/ab13cd",
    );
  });

  test("a rule passes the code on with the hyphens it was written with", async (context) => {
    const { get } = await begin(context);
    assert.equal(
      (await get(ID, "/ark:12345/zz-0-0")).to,
      "https://archive.example/zz-0-0",
    );
  });
});

suite("One ARK, twice in a list", () => {
  const name = { languages: ["en"], find: [{ list: "a" }] };
  const twice = {
    entries: [
      { code: "lamp-1", to: [{ address: LAMP }] },
      { code: "lamp1", to: [{ address: HORN }] },
    ],
  };
  const sheet = `code,address\nlamp-1,${LAMP}\nlamp1,${HORN}\n`;

  test("is refused, with both ways it was written", async (context) => {
    for (const lists of [{ "a.json": twice }, { "a.csv": sheet }]) {
      const folder = await folderWith(
        context,
        { names: { [GO]: name, [ID]: { ...name, ark: "12345" } } },
        lists,
      );
      await assert.rejects(
        startResolver({ folder, listen: LOCAL }).then((one) => one.close()),
        /lamp1.*lamp-1/u,
      );
    }
  });

  test("a code of hyphens only is refused", async (context) => {
    const folder = await folderWith(
      context,
      { names: { [ID]: { ...name, ark: "12345" } } },
      { "a.json": { entries: [{ code: "--", to: [{ address: LAMP }] }] } },
    );
    await assert.rejects(
      startResolver({ folder, listen: LOCAL }).then((one) => one.close()),
      /--/u,
    );
  });

  test("without ARKs those are two codes", async (context) => {
    const { get } = await start(
      context,
      { names: { [GO]: name } },
      { "a.json": twice },
    );
    assert.equal((await get(GO, "/lamp-1")).to, LAMP);
    assert.equal((await get(GO, "/lamp1")).to, HORN);
  });

  test("a permanent list that is sent in may write it another way, not twice", async (context) => {
    for (const ark of ["12345", undefined]) {
      const { get, send } = await start(context, {
        names: { [ID]: ark === undefined ? name : { ...name, ark } },
        receive: { a: { keySha256: sha256(KEY) } },
      });
      const list = (...codes: string[]): string =>
        JSON.stringify({
          permanent: true,
          entries: codes.map((code) => ({ code, to: [{ address: LAMP }] })),
        });
      const isArk = ark !== undefined;
      assert.equal((await send("a", list("lamp-1"))).status, 200);
      const both = await send("a", list("lamp-1", "lamp1"));
      assert.equal(both.status, isArk ? 422 : 200);
      const other = await send("a", list("lamp1"));
      assert.equal(other.status, isArk ? 200 : 422);
      assert.equal((await get(ID, "/lamp-1")).to, LAMP);
      if (isArk) assert.equal((await send("a", list("horn"))).status, 422);
    }
  });
});
