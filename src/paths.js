import fs from 'node:fs';
import path from 'node:path';

export function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

// Reject Windows path aliases, device paths, ADS, and network paths before normalizing.
export function normalizeLocal(input, base) {
  if (typeof input !== 'string' || !input || /[\x00-\x1f]/.test(input)) throw new Error('Invalid path');
  if (/^[\\/]{2}/.test(input)) throw new Error('UNC and device paths are not supported');
  if (process.platform === 'win32') {
    if (/^[a-z]:[^\\/]/i.test(input) || /^[\\/]/.test(input)) throw new Error('Use an absolute drive path or a relative path');
    const tail = input.replace(/^[a-z]:/i, '');
    if (tail.includes(':')) throw new Error('Alternate data streams are not supported');
    for (const part of tail.split(/[\\/]/)) {
      if (part === '.' || part === '..' || !part) continue;
      if (/[. ]$/.test(part) || /[<>"|?*]/.test(part) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part)) {
        throw new Error('Windows reserved or ambiguous path');
      }
    }
  }
  return path.resolve(base, input);
}

export function canonical(input) {
  let existing = input;
  const suffix = [];
  while (!fs.existsSync(existing)) {
    // existsSync returns false for dangling symbolic links; do not follow those.
    try { if (fs.lstatSync(existing).isSymbolicLink()) throw new Error('Dangling symbolic link'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parent = path.dirname(existing);
    if (parent === existing) throw new Error('Path has no existing local ancestor');
    suffix.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(fs.realpathSync.native(existing), ...suffix);
}

export class Paths {
  constructor({ policy, protectedRoots = [], protectedTree, workspaceException }) {
    this.policy = policy;
    this.protectedRoots = protectedRoots.map(canonical);
    this.protectedTree = protectedTree && canonical(protectedTree);
    this.workspaceException = workspaceException && canonical(workspaceException);
  }
  resolve(input, { directory = false, allowMissing = false } = {}) {
    const policy = this.policy();
    const target = canonical(normalizeLocal(input, policy.roots[0]));
    if (this.protectedRoots.some(root => inside(root, target))) throw new Error('Bridge internal files are protected');
    if (this.protectedTree && inside(this.protectedTree, target) &&
      !(this.workspaceException && inside(this.workspaceException, target))) throw new Error('Bridge installation is protected; use the workspace subfolder');
    if (policy.mode !== 'full_access' && !policy.roots.some(root => inside(canonical(root), target))) {
      throw new Error('Path is outside allowed roots');
    }
    let stat;
    try { stat = fs.statSync(target); } catch (e) { if (e.code !== 'ENOENT' || !allowMissing) throw e; }
    if (stat && directory && !stat.isDirectory()) throw new Error('Expected a directory');
    if (stat && !directory && !stat.isFile()) throw new Error('Expected a regular file');
    // Hard links can alias a file outside the root even when realpath is in-root.
    if (stat?.isFile() && stat.nlink > 1) throw new Error('Hard-linked files are not supported');
    return target;
  }
}
