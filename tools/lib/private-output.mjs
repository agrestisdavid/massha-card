// Private artifacts from a live Home Assistant instance must not enter the source tree.
import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, UsageError } from "./args.mjs";

// Resolve the existing part, including links, without creating the rest. A dangling
// link is not a missing directory: fail rather than following it on a later write.
function canonical(file) {
  try { return realpathSync.native(file); }
  catch (err) {
    if (err.code !== "ENOENT" || lstatSync(file, { throwIfNoEntry: false })) throw err;
    const parent = path.dirname(file);
    if (parent === file) throw err;
    return path.join(canonical(parent), path.basename(file));
  }
}

export function privateOutputDirectory(dir, option, root = REPO_ROOT) {
  const dest = canonical(path.resolve(dir));
  const rel = path.relative(realpathSync.native(root), dest); // case-insensitive on Windows
  if (!(rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))) {
    throw new UsageError(`${option} must be outside the repository (private live data)`);
  }
  return dest;
}

export function makePrivateDirectory(dir) {
  if (process.getuid) {
    // A private child is not safe if another user controls or can replace its parent.
    for (let p = path.dirname(dir); ; p = path.dirname(p)) {
      const parent = statSync(p, { throwIfNoEntry: false });
      if (parent && (![0, process.getuid()].includes(parent.uid) || ((parent.mode & 0o022) && !(parent.mode & 0o1000)))) {
        throw new UsageError("Choose an output path with trusted parent directories.");
      }
      if (p === path.dirname(p)) break;
    }
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = statSync(dir);
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
    throw new UsageError("Choose a private output directory owned by your account (mode 0700 on Unix).");
  }
}

// Do not truncate before checking the opened file. In particular, never follow an
// existing link from an output directory into the repository or another user's files.
export function writePrivateFile(file, data, { append = false } = {}) {
  if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Refusing a linked output file");
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0) | (append ? constants.O_APPEND : 0), 0o600);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
      throw new Error("Choose a private, unlinked output file (mode 0600 on Unix).");
    }
    if (!append) ftruncateSync(fd);
    writeFileSync(fd, data);
  } finally { closeSync(fd); }
}
