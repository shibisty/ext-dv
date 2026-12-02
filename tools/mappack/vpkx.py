#!/usr/bin/env python3
"""Extract files from a Valve VPK (v1/v2, single file or *_dir.vpk with numbered archives) into a tar.

usage: vpkx.py <file.vpk | pak01_dir.vpk> <out.tar> [--include REGEX] [--exclude REGEX] [--list]
Paths in the tar are the VPK paths (lower case, forward slashes).
"""
import io
import os
import re
import struct
import sys
import tarfile


def read_cstr(f):
    out = bytearray()
    while True:
        c = f.read(1)
        if not c or c == b'\0':
            return out.decode('utf-8', 'replace')
        out += c


def entries(path):
    with open(path, 'rb') as f:
        sig, ver, tree = struct.unpack('<III', f.read(12))
        if sig != 0x55AA1234:
            raise SystemExit('not a VPK: ' + path)
        head = 12 if ver == 1 else 28
        f.seek(head)
        while True:
            ext = read_cstr(f)
            if not ext:
                break
            while True:
                d = read_cstr(f)
                if not d:
                    break
                while True:
                    name = read_cstr(f)
                    if not name:
                        break
                    crc, pre, arch, off, length, term = struct.unpack('<IHHIIH', f.read(18))
                    preload = f.read(pre) if pre else b''
                    full = (d.strip() + '/' if d.strip() not in ('', ' ') else '') + name + ('.' + ext if ext.strip() else '')
                    yield full.lower(), preload, arch, off, length, head + tree


def main():
    a = sys.argv[1:]
    src, out = a[0], a[1]
    inc = re.compile(a[a.index('--include') + 1]) if '--include' in a else None
    exc = re.compile(a[a.index('--exclude') + 1]) if '--exclude' in a else None
    listing = '--list' in a
    base = src[:-8] if src.endswith('_dir.vpk') else None
    handles = {}
    n = total = 0
    tar = None if listing else tarfile.open(out, 'w')
    for name, preload, arch, off, length, data0 in entries(src):
        if inc and not inc.search(name):
            continue
        if exc and exc.search(name):
            continue
        if listing:
            print(name, len(preload) + length)
            continue
        body = b''
        if length:
            if arch == 0x7FFF:
                fn, pos = src, data0 + off
            else:
                fn, pos = '%s_%03d.vpk' % (base, arch), off
            h = handles.get(fn)
            if h is None:
                h = handles[fn] = open(fn, 'rb')
            h.seek(pos)
            body = h.read(length)
        data = preload + body
        ti = tarfile.TarInfo(name)
        ti.size = len(data)
        tar.addfile(ti, io.BytesIO(data))
        n += 1
        total += len(data)
    if tar:
        tar.close()
        print('%d files, %.1f MB -> %s' % (n, total / 1048576, out))


if __name__ == '__main__':
    main()
