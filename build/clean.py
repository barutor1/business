#!/usr/bin/env python3
"""Remove from the given folders everything that is not a plain file or folder, and git's own files.

What is published is data: no links, no pipes, no nested repositories or git settings.
"""
import os
import shutil
import stat
import sys

for top in sys.argv[1:]:
    for folder, dirs, files in os.walk(top):
        for name in dirs + files:
            path = os.path.join(folder, name)
            mode = os.lstat(path).st_mode
            if name.startswith(".git") or not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                if stat.S_ISDIR(mode):
                    shutil.rmtree(path)
                else:
                    os.remove(path)
        dirs[:] = [name for name in dirs if os.path.isdir(os.path.join(folder, name))]  # only what is left
