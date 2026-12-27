// A code that exists: which address a visitor gets.
import assert from "node:assert/strict";
import { suite, test, type TestContext } from "node:test";
import type { List, Settings } from "../src/resolver.ts";
import { LINKEDIN, start, type Running } from "./setup.ts";

const PAPERS = "papers.harbour.example";
const GO = "go.harbour.example";

const SETTINGS: Settings = {
  names: {
    [PAPERS]: {
      ark: "12345",
      slashesFor: "hrb",
      languages: ["en", "nl"],
      find: [{ list: "papers" }],
    },
    [GO]: { languages: ["en", "nl"], find: [{ list: "campaigns" }] },
  },
};

const TIDE = "hrb:paper:01TIDE";
const LISTS: Record<string, List> = {
  "papers.json": {
    permanent: true,
    entries: [
      {
        code: TIDE,
        to: [
          { address: "https://harbour.example/tide/nl/", language: "nl" },
          { address: "https://harbour.example/tide/en/", language: "en" },
        ],
        about: {
          title: "Reading the tide",
          authors: ["A. Keeper", "B. Pilot"],
          date: "2026-03-01",
          newer: "hrb:paper:02TIDE",
        },
      },
      {
        code: "hrb:data:soundings",
        to: [
          { address: "https://harbour.example/soundings/", type: "text/html" },
          {
            address: "https://data.harbour.example/soundings.ttl",
            type: "text/turtle",
          },
          {
            address: "https://data.harbour.example/soundings.json",
            type: "application/ld+json",
          },
        ],
      },
      {
        code: "hrb:paper:dutch",
        to: [{ address: "https://harbour.example/dutch/", language: "nl" }],
      },
      {
        code: "20.500.99999/71",
        to: [{ address: "https://harbour.example/old-handle/" }],
      },
    ],
  },
  "campaigns.json": {
    entries: [
      {
        code: "CvNg8x",
        to: [
          {
            address: `https://${PAPERS}/ark:/12345/${TIDE}/en`,
            language: "en",
          },
        ],
        add: { utm_source: "linkedin", utm_campaign: "tide" },
        preview: {
          title: 'The "tide" & <you>',
          text: "Why it comes back.",
          image: "https://harbour.example/tide.png",
        },
      },
      { code: "plain", to: [{ address: "https://harbour.example/?a=1" }] },
    ],
  },
};

const begin = (context: TestContext): Promise<Running> =>
  start(context, SETTINGS, LISTS);
const EN = "https://harbour.example/tide/en/";
const NL = "https://harbour.example/tide/nl/";

suite("Spelling", () => {
  test("a code is found in every way it may be written", async (context) => {
    const { get } = await begin(context);
    for (const path of [
      `/${TIDE}`,
      `/${TIDE}/`,
      "/hrb/paper/01TIDE",
      `/ark:/12345/${TIDE}`,
      `/ark:12345/${TIDE}`,
      "/ark:/12345/hrb/paper/01TIDE",
      "/ark:12345/hrb/paper/01TIDE",
      "/hrb%3Apaper%3A01TIDE",
    ]) {
      const answer = await get(PAPERS, path);
      assert.equal(answer.status, 302, path);
      assert.equal(answer.to, EN, path);
    }
  });

  test("each of those takes a language behind it", async (context) => {
    const { get } = await begin(context);
    for (const path of [
      `/${TIDE}/nl`,
      "/hrb/paper/01TIDE/nl",
      `/ark:/12345/${TIDE}/nl`,
      "/ark:12345/hrb/paper/01TIDE/nl",
      `/${TIDE}/NL`,
    ]) {
      assert.equal((await get(PAPERS, path)).to, NL, path);
    }
  });

  test("an ARK with a number that is not this name's is not found", async (context) => {
    const { get } = await begin(context);
    assert.equal((await get(PAPERS, `/ark:/99999/${TIDE}`)).status, 404);
    assert.equal((await get(GO, "/ark:/12345/CvNg8x")).status, 404);
  });

  test("a code may contain a slash", async (context) => {
    const { get } = await begin(context);
    const answer = await get(PAPERS, "/20.500.99999/71");
    assert.equal(answer.to, "https://harbour.example/old-handle/");
  });

  test("capitals in the name do not matter, in a code they do", async (context) => {
    const { get } = await begin(context);
    assert.equal((await get("GO.Harbour.example:443", "/CvNg8x")).status, 302);
    assert.equal((await get(GO, "/cvng8x")).status, 404);
  });
});

suite("Language", () => {
  test("the address decides, then ?lang, then the browser, then the name's first", async (context) => {
    const { get } = await begin(context);
    const dutch = { "accept-language": "nl-BE,nl;q=0.9,en;q=0.8" };
    assert.equal((await get(PAPERS, `/${TIDE}`)).to, EN);
    assert.equal((await get(PAPERS, `/${TIDE}`, dutch)).to, NL);
    assert.equal(
      (await get(PAPERS, `/${TIDE}?lang=en`, dutch)).to,
      `${EN}?lang=en`,
    );
    assert.equal(
      (await get(PAPERS, `/${TIDE}/nl?lang=en`, dutch)).to,
      `${NL}?lang=en`,
    );
  });

  test("the browser's order of preference counts, not the order it is written in", async (context) => {
    const { get } = await begin(context);
    const answer = await get(PAPERS, `/${TIDE}`, {
      "accept-language": "en;q=0.3, fr, nl;q=0.8",
    });
    assert.equal(answer.to, NL);
  });

  test("a language there is no address in gives what there is", async (context) => {
    const { get } = await begin(context);
    for (const path of ["/hrb:paper:dutch", "/hrb:paper:dutch/en"]) {
      const answer = await get(PAPERS, path, { "accept-language": "en" });
      assert.equal(answer.to, "https://harbour.example/dutch/", path);
    }
  });
});

suite("Kind of content", () => {
  test("a browser gets the page, a program the data it asks for", async (context) => {
    const { get } = await begin(context);
    const data = async (accept: string): Promise<string | undefined> =>
      (await get(PAPERS, "/hrb:data:soundings", { accept })).to;
    const page = "https://harbour.example/soundings/";
    assert.equal(await data("text/html,application/xhtml+xml,*/*;q=0.8"), page);
    assert.equal(
      await data("text/turtle"),
      "https://data.harbour.example/soundings.ttl",
    );
    assert.equal(
      await data("text/turtle;q=0.5, application/ld+json"),
      "https://data.harbour.example/soundings.json",
    );
    assert.equal(await data("*/*"), page);
    assert.equal((await get(PAPERS, "/hrb:data:soundings")).to, page);
  });

  test("a kind there is no address for gives the page", async (context) => {
    const { get } = await begin(context);
    const answer = await get(PAPERS, "/hrb:data:soundings", {
      accept: "application/pdf",
    });
    assert.equal(answer.to, "https://harbour.example/soundings/");
  });

  test("the answer says which headers it depends on, so nothing in between mixes them up", async (context) => {
    const { get } = await begin(context);
    const vary = String((await get(PAPERS, `/${TIDE}`)).headers.vary);
    assert.match(vary, /accept\b(?!-)/iu);
    assert.match(vary, /accept-language/iu);
  });
});

suite("What goes along", () => {
  test("what stands behind the question mark goes to the destination", async (context) => {
    const { get } = await begin(context);
    assert.equal(
      (await get(PAPERS, `/${TIDE}?utm_source=mail&x=a%20b`)).to,
      `${EN}?utm_source=mail&x=a+b`,
    );
    assert.equal(
      (await get(GO, "/plain?a=2&b=3")).to,
      "https://harbour.example/?a=2&b=3",
    );
  });

  test("an entry's own words are added, and the visitor's win", async (context) => {
    const { get } = await begin(context);
    const target = `https://${PAPERS}/ark:/12345/${TIDE}/en`;
    assert.equal(
      (await get(GO, "/CvNg8x")).to,
      `${target}?utm_source=linkedin&utm_campaign=tide`,
    );
    const own = new URL((await get(GO, "/CvNg8x?utm_source=mail")).to ?? "");
    assert.equal(own.searchParams.get("utm_source"), "mail");
    assert.equal(own.searchParams.get("utm_campaign"), "tide");
  });
});

suite("Preview", () => {
  test("a preview service gets the title, text and image, safely written", async (context) => {
    const { get } = await begin(context);
    const answer = await get(GO, "/CvNg8x?noise=1", LINKEDIN);
    assert.equal(answer.status, 200);
    assert.match(String(answer.headers["content-type"]), /^text\/html/u);
    assert.match(
      answer.body,
      /property="og:title" content="The &quot;tide&quot; &amp; &lt;you&gt;"/u,
    );
    assert.match(
      answer.body,
      /property="og:description" content="Why it comes back."/u,
    );
    assert.match(
      answer.body,
      /property="og:image" content="https:\/\/harbour.example\/tide.png"/u,
    );
    assert.match(
      answer.body,
      /property="og:url" content="https:\/\/go.harbour.example\/CvNg8x"/u,
    );
    assert.ok(!answer.body.includes("<you>"));
  });

  test("a person never gets it, and without one a preview service is sent on", async (context) => {
    const { get } = await begin(context);
    const person = { "user-agent": "Mozilla/5.0 (iPhone) Safari/604.1" };
    assert.equal((await get(GO, "/CvNg8x", person)).status, 302);
    assert.equal((await get(GO, "/plain", LINKEDIN)).status, 302);
  });
});

suite("?info", () => {
  test("says what the code is, in text for a person", async (context) => {
    const { get } = await begin(context);
    for (const path of [`/${TIDE}?info`, `/ark:/12345/${TIDE}?info`]) {
      const answer = await get(PAPERS, path);
      assert.equal(answer.status, 200, path);
      assert.match(String(answer.headers["content-type"]), /^text\/plain/u);
      for (const words of [
        TIDE,
        "Reading the tide",
        "A. Keeper",
        "B. Pilot",
        "2026-03-01",
        EN,
        NL,
        "hrb:paper:02TIDE",
      ]) {
        assert.ok(answer.body.includes(words), `${path}: ${words}`);
      }
    }
  });

  test("and as JSON for a program", async (context) => {
    const { get } = await begin(context);
    const answer = await get(PAPERS, `/${TIDE}?info`, {
      accept: "application/json",
    });
    assert.deepEqual(JSON.parse(answer.body), {
      code: TIDE,
      title: "Reading the tide",
      authors: ["A. Keeper", "B. Pilot"],
      date: "2026-03-01",
      newer: "hrb:paper:02TIDE",
      to: [
        { address: NL, language: "nl" },
        { address: EN, language: "en" },
      ],
    });
  });

  test("of an unknown code it says no more than the code itself does", async (context) => {
    const { get } = await begin(context);
    assert.equal((await get(PAPERS, "/hrb:paper:none?info")).status, 404);
  });
});
