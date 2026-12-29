import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../scripts/deltapane", import.meta.url));
test(
  "macOS launcher validates inputs and passes each absolute path verbatim to open",
  {
    skip: process.platform !== "darwin",
  },
  (ctx) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "DeltaPane CLI ")));
    ctx.after(() => rmSync(root, { recursive: true, force: true }));
    const script = join(root, "deltapane");
    copyFileSync(cli, script);
    chmodSync(script, 0o755);
    const capture = join(root, "args");
    const fakeOpen = join(root, "open");
    writeFileSync(
      fakeOpen,
      '#!/bin/bash\nprintf "%s\\\\0" "$@" > "$CAPTURE"\n',
      { mode: 0o755 },
    );
    const bundle = (name: string) => {
      const app = join(root, name, "DeltaPane.app");
      mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
      writeFileSync(join(app, "Contents/MacOS/deltapane"), "", { mode: 0o755 });
      return app;
    };
    const adjacent = bundle(".");
    const custom = bundle("测试 Build");
    for (const name of ["a b.txt", "基准", "--help", "$foo;*.txt"])
      writeFileSync(join(root, name), "ok");
    for (const dir of ["甲 文件夹", "乙", "结尾换行\n"])
      mkdirSync(join(root, dir));
    symlinkSync("基准", join(root, "link"));
    function run(args: string[], status = 0, app = "") {
      rmSync(capture, { force: true });
      const p = spawnSync(script, args, {
        cwd: root,
        env: {
          ...process.env,
          PATH: root + ":/usr/bin:/bin",
          CAPTURE: capture,
          DELTAPANE_APP: app,
        },
        encoding: "utf8",
      });
      assert.equal(p.status, status, p.stderr || p.error?.message);
      if (status !== 0 || args[0] === "--help") {
        assert.equal(existsSync(capture), false);
        return p.stdout;
      }
      return readFileSync(capture, "utf8").split("\0").slice(0, -1);
    }
    assert.match(String(run(["--help"])), /BASE LEFT RIGHT/);
    assert.deepEqual(run(["--", "--help"]), [
      "-n",
      adjacent,
      "--args",
      join(root, "--help"),
    ]);
    assert.deepEqual(run(["./a b.txt", "$foo;*.txt"]), [
      "-n",
      adjacent,
      "--args",
      join(root, "a b.txt"),
      join(root, "$foo;*.txt"),
    ]);
    assert.deepEqual(run(["甲 文件夹/", "乙"]), [
      "-n",
      adjacent,
      "--args",
      join(root, "甲 文件夹"),
      join(root, "乙"),
    ]);
    assert.deepEqual(
      run(
        ["基准", "乙/../a b.txt", join(root, "$foo;*.txt")],
        0,
        "测试 Build/DeltaPane.app",
      ),
      [
        "-n",
        custom,
        "--args",
        join(root, "基准"),
        join(root, "a b.txt"),
        join(root, "$foo;*.txt"),
      ],
    );
    for (const args of [
      [],
      [""],
      ["1", "2", "3", "4"],
      ["乙", "乙", "乙"],
      ["乙", "基准"],
    ])
      run(args, 64);
    assert.deepEqual(run(["结尾换行\n"]), [
      "-n",
      adjacent,
      "--args",
      join(root, "结尾换行\n"),
    ]);
    run(["missing"], 66);
    run(["link"], 66);
    run(["基准"], 69, "missing.app");
  },
);
