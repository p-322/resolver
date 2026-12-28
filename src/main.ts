// node src/main.ts <folder>: start the resolver with that folder's resolver.json and lists/.
//
//   RESOLVER_LISTEN    where visitors come in, 127.0.0.1:8080 unless given
//   RESOLVER_RECEIVE   where lists are sent to; only with "receive" in resolver.json. Never an
//                      address that the internet can reach
import { Wrong } from "./check.ts";
import { startResolver, type Listen } from "./resolver.ts";

function listenOn(name: string, value: string): Listen {
  const found = /^([^:]+):(\d+)$/u.exec(value);
  if (found?.[1] === undefined) {
    throw new Wrong(`${name} must be an address and a port: 127.0.0.1:8080`);
  }
  return { host: found[1], port: Number(found[2]) };
}

try {
  const folder = process.argv[2];
  if (folder === undefined) {
    throw new Wrong("say which folder: node src/main.ts <folder>");
  }
  const receive = process.env.RESOLVER_RECEIVE;
  const resolver = await startResolver({
    folder,
    listen: listenOn(
      "RESOLVER_LISTEN",
      process.env.RESOLVER_LISTEN ?? "127.0.0.1:8080",
    ),
    ...(receive === undefined
      ? {}
      : { receive: listenOn("RESOLVER_RECEIVE", receive) }),
    log: (line) => {
      console.log(line);
    },
  });
  console.log(`Visitors come in at ${resolver.url}`);
  if (resolver.receiveUrl !== null) {
    console.log(`Lists are sent to ${resolver.receiveUrl}`);
  }
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void resolver.close().then(() => process.exit(0));
    });
  }
} catch (error: unknown) {
  console.error(error instanceof Wrong ? error.message : error);
  process.exit(1);
}
