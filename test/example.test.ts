// The example in the README, as it stands there, and that the program is nobody's in particular.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, test } from "node:test";
import { ask } from "./setup.ts";

const ROOT = join(import.meta.dirname, "..");

suite("The museum of the README", () => {
  test("its folder is all the program needs, started as a user starts it", async (context) => {
    const folder = await mkdtemp(join(tmpdir(), "museum-"));
    context.after(() => rm(folder, { recursive: true, force: true }));
    await cp(join(ROOT, "example"), folder, { recursive: true });
    const program = spawn(
      process.execPath,
      [join(ROOT, "src/main.ts"), folder],
      {
        env: { PATH: process.env.PATH ?? "", RESOLVER_LISTEN: "127.0.0.1:0" },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    const url = await new Promise<string>((resolve, reject) => {
      const read = (chunk: Buffer): void => {
        output += chunk.toString("utf8");
        const found = /http:\/\/127\.0\.0\.1:\d+/u.exec(output);
        if (found !== null) resolve(found[0]);
      };
      program.stdout.on("data", read);
      program.stderr.on("data", read);
      program.on("exit", () => {
        reject(new Error(`it did not start: ${output}`));
      });
    });
    const answer = await ask(url, "id.museum.example", "/ark:/12345/lamp-1");
    assert.equal(answer.to, "https://museum.example/collection/lamp-1");

    // It stops when it is told to, and calls that a success.
    const stopped = new Promise((resolve) => program.on("exit", resolve));
    program.kill("SIGTERM");
    assert.equal(await stopped, 0);
  });

  test("the README shows exactly those files", async () => {
    const readme = await readFile(join(ROOT, "README.md"), "utf8");
    for (const file of ["resolver.json", "lists/objects.csv"]) {
      const content = await readFile(join(ROOT, "example", file), "utf8");
      assert.ok(readme.includes(content.trim()), file);
    }
  });
});

suite("Nobody's in particular", () => {
  test("no organisation of ours is named in the program or its example", async () => {
    for (const folder of ["src", "example"]) {
      const files = await readdir(join(ROOT, folder), {
        recursive: true,
        withFileTypes: true,
      });
      for (const file of files.filter((one) => one.isFile())) {
        const path = join(file.parentPath, file.name);
        assert.doesNotMatch(
          await readFile(path, "utf8"),
          /p-?322|plimpton|muthur|colonial|sawubona|48229|27023/iu,
          path,
        );
      }
    }
  });
});
