# Resolver

One resolver for links that must last and links that only have to work today.

It turns a code into an address and sends the visitor there. The code stays the same; the address may
change. That is what a persistent identifier needs, and a short link in a newsletter needs the same.
One running program does it for as many names as you like, and it needs no database.

It does not hand out codes. Whoever publishes something knows what is new and what is only a
correction, so the codes come from there, in a list.

## A museum in ten minutes

A museum has an ARK number, 12345, and a spreadsheet of its objects. It wants
`https://id.museum.example/ark:/12345/lamp-1` to lead to the page of that lamp. You need
[Node](https://nodejs.org) 26 and this repository.

Make a folder with two files. `resolver.json` says which name it answers to and where to look:

```json
{
  "names": {
    "id.museum.example": {
      "ark": "12345",
      "languages": ["en", "nl"],
      "find": [
        {
          "list": "objects"
        }
      ]
    }
  }
}
```

`lists/objects.csv` is the spreadsheet, saved as CSV, with commas or semicolons:

```text
code;address
lamp-1;https://museum.example/collection/lamp-1
foghorn;https://museum.example/collection/foghorn
```

These two are in `example/`. Start it:

```bash
node src/main.ts example
```

And ask it:

```bash
curl -i -H "Host: id.museum.example" http://127.0.0.1:8080/ark:/12345/lamp-1
```

The answer is a 302 to `https://museum.example/collection/lamp-1`. Put it behind the web server or
tunnel that has your name and its certificate, and you are done. Settings and lists are read when it
starts: after a change you start it again.

`ark:/12345/lamp1` and `ark:/12345/la-mp-1` lead to the same lamp: in an ARK
[a hyphen has no meaning](https://datatracker.ietf.org/doc/html/draft-kunze-ark-44#section-3.1). It
is there for the reader, or was left behind where a line was broken.

## Where a name looks

`find` holds one or more of these. The first one that knows the code gives the address.

| in `find`                                                     | what it does                                                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `{ "list": "objects" }`                                       | looks in `lists/objects.csv` or `lists/objects.json`                                                                                                                                 |
| `{ "files": "https://files.example/arks/", "characters": 3 }` | for a large list that never changes, cut into files by the first characters of the code: `ab12cd` is looked up in `https://files.example/arks/ab1.json`, `{ "ab12cd": "https://…" }` |
| `{ "rule": "https://archive.example/ark:/12345/{code}" }`     | sends every code there, with the code filled in                                                                                                                                      |

When the files cannot be reached the visitor is asked to try again later, and is not sent on to the
next place: that would be the wrong one.

The other settings of a name:

| setting      | what it means                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `languages`  | the languages it has addresses in; the first is used when a visitor asks for none                                                   |
| `ark`        | the number of its ARKs. `ark:/12345/code` and `ark:12345/code` are both understood. Hyphens in its codes have no meaning: see below |
| `arkOnly`    | `true`: anything that is not an ARK is unknown                                                                                      |
| `slashesFor` | with `"abc"`, a code `abc:paper:1` may also be written as `abc/paper/1`                                                             |

### Hyphens

Under a name with `ark`, hyphens in a code do not count, whether or not `ark:` is written before it.
Nor do spaces, line ends and the dashes that a word processor makes of a hyphen. In the number of the
ARK capitals do not count either; in the code they do. Consequences:

- A list with both `lamp-1` and `lamp1` is refused, because that is one ARK.
- `files` are named by the first characters without hyphens: `a-b12cd` is in `ab1.json`. The codes in
  them may have hyphens. If one ARK is in a file twice, with two addresses, it answers 503.
- A `rule` passes the code on as the visitor wrote it, with the hyphens. The site behind it has to know
  that they have no meaning.

Under a name without `ark` a code is exactly what it is: `summer-sale` and `summersale` are two short
links.

Of [what makes two ARKs the same](https://datatracker.ietf.org/doc/html/draft-kunze-ark-44#section-3.2),
one thing is not done yet: a full stop at the end, and two slashes or full stops in a row, still count.

## A list

A CSV file has the columns `code`, `address` and, if you want, `language`, with a line for each
language. A JSON file can say more:

```json
{
  "permanent": true,
  "entries": [
    {
      "code": "tide",
      "to": [
        { "address": "https://harbour.example/tide/en/", "language": "en" },
        { "address": "https://harbour.example/tide/nl/", "language": "nl" },
        {
          "address": "https://harbour.example/tide.ttl",
          "type": "text/turtle"
        }
      ],
      "about": {
        "title": "Reading the tide",
        "authors": ["A. Keeper"],
        "date": "2026-03-01"
      }
    },
    { "code": "storm", "state": "registered" },
    {
      "code": "CvNg8x",
      "to": [{ "address": "https://id.harbour.example/tide" }],
      "add": { "utm_source": "newsletter" },
      "preview": { "title": "Reading the tide", "text": "Why it comes back." }
    }
  ]
}
```

- **`to`**: the addresses. A visitor gets the one in the right language and of the right kind.
  Language: first `/nl` behind the code, then `?lang=nl`, then what the browser asks for, then the
  name's first. Kind: what the `Accept` header asks for, and a page when it asks for nothing special.
- **`state`**: `registered` for a code that leads nowhere yet, `withdrawn` for one that no longer
  does. Both get a page that says so.
- **`about`**: what `?info` behind the code gives, as text or, when asked for, as JSON.
- **`add`**: words added behind the address, to count a campaign by. What the visitor's own address
  has already wins.
- **`preview`**: what LinkedIn, Slack and the like show. A person is always sent straight on.

What a visitor writes behind the `?` goes along to the address.

## What a visitor gets

| the code                          | status |
| --------------------------------- | ------ |
| leads somewhere                   | 302    |
| is registered, not public yet     | 200    |
| is unknown                        | 404    |
| was withdrawn                     | 410    |
| cannot be looked up at the moment | 503    |

`/_health` answers `ok`. Search engines are kept out. The log has only
what goes wrong: a code that could not be looked up, a list that was refused, a mistake in the program.
An ordinary visit is not in it, and nothing about a visitor ever is.

## Lists from another program

A program that publishes can send its list in, so nobody has to copy a file. Choose a key, and put
its SHA-256 in `resolver.json`, beside `names`:

```json
"receive": { "papers": { "keySha256": "…" } }
```

Give the program an entrance of its own with `RESOLVER_RECEIVE=10.0.0.5:8081`, **at an address that
the internet cannot reach**, and send the whole list each time:

```bash
curl -X PUT -H "Authorization: Bearer $KEY" --data-binary @papers.json http://10.0.0.5:8081/lists/papers
```

It is used at once, and written to `received/` for the next start. `GET` on the same address says how
many entries there are and the SHA-256 of what was sent, so the sender knows whether anything has to
be sent.

A list with a mistake is refused with 422 and the reason, and the one that was there stays. So is an
empty one. In a list marked `permanent`, a code that was public may be withdrawn and may not
disappear. Under a name with `ark` it may be written with other hyphens.

## As a container

`ghcr.io/p-322/resolver` is the same program. Its folder is `/data`:

```bash
docker run --read-only -v ./example:/data -e RESOLVER_LISTEN=0.0.0.0:8080 -p 127.0.0.1:8080:8080 ghcr.io/p-322/resolver:main
```

It runs as user 1000. When lists are sent in, that user must be able to write to `received/` in the
folder.

## Changing it

```bash
npm install
npm test
npm run verify
```

MIT licence.
