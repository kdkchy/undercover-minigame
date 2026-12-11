# Terminal shark

Three shaded ASCII sharks seen from above, inspired by
[stackedlol/ascii-sharks](https://github.com/stackedlol/ascii-sharks).
The silhouette is drawn from deformable geometry: a tapered body, swept pectoral
fins, small pelvic fins, and a forked tail. The sharks have different sizes, swimming speeds, and starting positions. Each
follows a continuous curved path, with a swimming wave that grows toward the
tail. Smaller sharks are drawn first so the larger ones pass over them.

The renderer targets 60 FPS, uses elapsed time for motion, and samples each
character cell nine times to soften moving edges. It redraws only changed cells.
Character proportions are adjusted for terminal cell dimensions when reported,
with a 2:1 height-to-width fallback.

Requires macOS or Linux, Bash, and a C compiler (`cc`, Clang, or GCC).
No extra libraries to install.

Run from the repository root:

```bash
./terminal-shark/shark.sh
```

Press **Space** to pause/resume, or **q**, **Esc**, or **Ctrl+C** to quit.
Use a terminal at least 29 columns wide and 13 rows tall; 100x32 or larger shows
more shape detail. Smaller terminal fonts give the ASCII silhouette more detail.
The animation adapts to resizing and restores your terminal settings on exit.

For monochrome output:

```bash
./terminal-shark/shark.sh --no-color
```

Or compile once and run directly:

```bash
cc -std=c11 -O2 -Wall -Wextra -Wpedantic terminal-shark/shark.c -lm -o /tmp/shark
/tmp/shark
```

The launcher builds in a temporary directory and removes the executable on exit.
