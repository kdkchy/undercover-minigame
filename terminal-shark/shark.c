#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <math.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

/* Top-down, deformable geometry inspired by stackedlol/ascii-sharks.
 * This terminal renderer uses its own geometry, shading, and motion code. */
#define PI 3.14159265358979323846
#define SHARK_COUNT 3
#define NODES 29
#define VERTICES (NODES * 2)
typedef struct { double x, y; } Point;
typedef struct { char glyph; unsigned char shade; } Cell;
typedef struct { Point p[VERTICES]; int count; int fin; } Polygon;
typedef struct {
    Point spine[NODES];
    Polygon parts[8];
    int count;
    double length, min_x, max_x, min_y, max_y;
} Shark;

static volatile sig_atomic_t running = 1;
static struct termios original;
static int terminal_changed;
static int color = 1;

static double clamp(double x, double lo, double hi) {
    return fmax(lo, fmin(hi, x));
}
static Point add(Point a, Point b) { return (Point){a.x+b.x, a.y+b.y}; }
static Point sub(Point a, Point b) { return (Point){a.x-b.x, a.y-b.y}; }
static Point mul(Point a, double k) { return (Point){a.x*k, a.y*k}; }
static double dot(Point a, Point b) { return a.x*b.x+a.y*b.y; }
static double now(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1e9;
}
static void stop(int sig) { (void)sig; running = 0; }
static void restore(void) {
    if (terminal_changed) {
        tcsetattr(STDIN_FILENO, TCSANOW, &original);
        fputs("\033[0m\033[?25h\033[?1049l", stdout);
        fflush(stdout);
    }
}

/* Distances are in character-width units, including the vertical axis. */
static double half_width(double s) {
    if (s < .16) return .105 * sin(PI * .5 * s / .16);
    if (s < .32) return .105 - .008 * (s - .16) / .16;
    return .012 + .085 * pow(fmax(0, (1 - s) / .68), 1.65);
}
static Point tangent(const Shark *shark, int i) {
    Point d = sub(shark->spine[i < NODES-1 ? i+1 : i],
                  shark->spine[i > 0 ? i-1 : i]);
    return mul(d, 1 / fmax(.00001, hypot(d.x, d.y)));
}
static Point local(const Shark *shark, int i, double along, double across) {
    Point d = tangent(shark, i);
    Point normal = {-d.y, d.x};
    return add(shark->spine[i], mul(add(mul(d, along), mul(normal, across)), shark->length));
}
static double advance(double angle, double distance, double rx, double ry) {
    double speed = hypot(rx*sin(angle), ry*cos(angle));
    double middle = angle + distance / fmax(speed, 1) * .5;
    return angle + distance / fmax(hypot(rx*sin(middle), ry*cos(middle)), 1);
}
static void build_shark(Shark *shark, int width, int height, double aspect, double time, int id) {
    static const double scales[SHARK_COUNT] = {.70, .84, 1.0};
    static const double speeds[SHARK_COUNT] = {.21, .25, .23};
    double w = width, h = (height-2)*aspect;
    double length = fmin(44, fmin(w*.37, h*.48)) * scales[id];
    double rx = fmax(2, w*.5 - length*.65 - 2);
    double ry = fmax(2, h*.5 - length*.65 - 2);
    double phase = .8 + id * (2*PI/SHARK_COUNT);
    double angle = advance(time*speeds[id] + phase, length*.43, rx, ry);
    shark->length = length;
    shark->count = 0;
    for (int i = 0; i < NODES; i++) {
        double s = (double)i/(NODES-1);
        if (i) angle = advance(angle, -length/(NODES-1), rx, ry);
        Point p = {w*.5 + rx*cos(angle), aspect + h*.5 + ry*sin(angle)};
        Point normal = {ry*cos(angle), rx*sin(angle)};
        normal = mul(normal, 1/fmax(.001, hypot(normal.x, normal.y)));
        double wave = length*.048*s*s*sin(time*(5.8 + id*.35) + phase - s*8.5);
        shark->spine[i] = add(p, mul(normal, wave));
    }
    Polygon *body = &shark->parts[shark->count++];
    body->count = VERTICES;
    body->fin = 0;
    for (int i = 0; i < NODES; i++) {
        double s = (double)i/(NODES-1);
        body->p[i] = local(shark, i, 0, half_width(s));
        body->p[VERTICES-1-i] = local(shark, i, 0, -half_width(s));
    }
    for (int side = -1; side <= 1; side += 2) {
        /* Swept pectoral fins with a concave trailing edge. */
        Polygon *fin = &shark->parts[shark->count++];
        fin->count = 4; fin->fin = 1;
        fin->p[0] = local(shark, 7, -.045, side*.07);
        fin->p[1] = local(shark, 7, .27, side*.30);
        fin->p[2] = local(shark, 7, .19, side*.12);
        fin->p[3] = local(shark, 7, .17, side*.045);
        Polygon *pelvic = &shark->parts[shark->count++];
        pelvic->count = 3; pelvic->fin = 1;
        pelvic->p[0] = local(shark, 19, -.035, side*.025);
        pelvic->p[1] = local(shark, 19, .10, side*.095);
        pelvic->p[2] = local(shark, 19, .065, side*.018);
        Polygon *tail = &shark->parts[shark->count++];
        tail->count = 3; tail->fin = 1;
        tail->p[0] = local(shark, 27, -.01, 0);
        tail->p[1] = local(shark, 27, .15, side*.15);
        tail->p[2] = local(shark, 27, .065, side*.012);
    }
    shark->min_x = shark->min_y = 1e9;
    shark->max_x = shark->max_y = -1e9;
    for (int k = 0; k < shark->count; k++)
        for (int i = 0; i < shark->parts[k].count; i++) {
            Point p = shark->parts[k].p[i];
            shark->min_x = fmin(shark->min_x, p.x);
            shark->max_x = fmax(shark->max_x, p.x);
            shark->min_y = fmin(shark->min_y, p.y);
            shark->max_y = fmax(shark->max_y, p.y);
        }
}
static int inside(const Polygon *poly, Point p) {
    int hit = 0;
    for (int i = 0, j = poly->count-1; i < poly->count; j = i++) {
        Point a = poly->p[i], b = poly->p[j];
        if ((a.y > p.y) != (b.y > p.y) &&
            p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) hit = !hit;
    }
    return hit;
}
static int sample(const Shark *shark, Point p) {
    if (inside(&shark->parts[0], p)) return 2;
    for (int i = 1; i < shark->count; i++)
        if (inside(&shark->parts[i], p)) return 1;
    return 0;
}
static Cell skin(const Shark *shark, Point p, int covered, int body) {
    if (covered <= 2) return (Cell){'.', 2};
    if (covered <= 5) return (Cell){':', 3};
    double best = 1e9, s = 0, lateral = 0;
    for (int i = 0; i < NODES-1; i++) {
        Point a = shark->spine[i], d = sub(shark->spine[i+1], a);
        double u = clamp(dot(sub(p,a), d)/fmax(.00001,dot(d,d)), 0, 1);
        Point delta = sub(p, add(a,mul(d,u)));
        double distance = dot(delta,delta);
        if (distance < best) {
            best = distance;
            s = (i+u)/(NODES-1);
            lateral = (d.x*delta.y-d.y*delta.x)/fmax(.001,hypot(d.x,d.y))/shark->length;
        }
    }
    if (!body) return (Cell){covered < 8 ? ';' : '%', 3};
    double across = lateral/fmax(.008, half_width(s));
    if (s > .10 && s < .19 && fabs(across) > .68) return (Cell){'o', 6};
    if (s > .21 && s < .33 && fabs(across) > .60 && ((int)(s*110)%3 == 0))
        return (Cell){';', 3};
    if (s > .35 && s < .52 && fabs(across) < .22) return (Cell){'#', 6};
    /* Texture remains attached to the skin instead of randomizing each frame. */
    unsigned int grain = (unsigned int)(s*140)*7349u ^ (unsigned int)((across+2)*13)*9151u;
    static const char ramp[] = "t%SX8@";
    int shade = (int)clamp(4.0 - across*1.6, 3, 6);
    return (Cell){ramp[grain%6], (unsigned char)shade};
}
static void draw(Cell *canvas, int width, int height, double aspect, double time, int paused) {
    for (int y = 0; y < height; y++)
        for (int x = 0; x < width; x++) {
            unsigned int hash = (unsigned int)x*374761393u ^ (unsigned int)y*668265263u;
            canvas[y*width+x] = (Cell){y < height-1 && hash%107 == 0 ? '.' : ' ', 1};
        }
    if (width < 28 || height < 13) {
        const char *message = "Enlarge terminal to 29x13";
        for (int x = 0; message[x] && x < width; x++) canvas[x] = (Cell){message[x], 5};
        return;
    }
    /* Draw smaller, deeper sharks first so overlaps have a stable order. */
    for (int id = 0; id < SHARK_COUNT; id++) {
        Shark shark;
        build_shark(&shark, width, height, aspect, time, id);
        int left = (int)clamp(floor(shark.min_x)-1, 0, width-1);
        int right = (int)clamp(ceil(shark.max_x)+1, 0, width-1);
        int top = (int)clamp(floor(shark.min_y/aspect)-1, 0, height-2);
        int bottom = (int)clamp(ceil(shark.max_y/aspect)+1, 0, height-2);
        for (int y = top; y <= bottom; y++)
            for (int x = left; x <= right; x++) {
                int covered = 0, body = 0;
                /* Nine samples per cell soften the silhouette during sub-cell motion. */
                for (int sy = 0; sy < 3; sy++)
                    for (int sx = 0; sx < 3; sx++) {
                        Point p = {x+(sx+.5)/3, (y+(sy+.5)/3)*aspect};
                        int hit = sample(&shark, p);
                        covered += hit > 0;
                        body += hit == 2;
                    }
                if (covered) canvas[y*width+x] = skin(&shark,
                    (Point){x+.5,(y+.5)*aspect}, covered, body > covered/2);
            }
    }
    const char *hint = paused ? " PAUSED  |  Space: resume  |  q: quit"
                              : " 3 SHARKS  |  Space: pause  |  q: quit";
    for (int x = 0; hint[x] && x < width; x++)
        canvas[(height-1)*width+x] = (Cell){hint[x], 2};
}
static int equal(Cell a, Cell b) { return a.glyph == b.glyph && (!color || a.shade == b.shade); }
static void present(const Cell *canvas, Cell *previous, int width, int height) {
    static const char *palette[] = {"\033[0m", "\033[38;5;238m", "\033[38;5;244m",
        "\033[38;5;66m", "\033[38;5;109m", "\033[38;5;152m", "\033[38;5;195m"};
    int shade = -1;
    /* Emit only changed runs; never clear the screen during normal animation. */
    for (int y = 0; y < height; y++) {
        int x = 0;
        while (x < width) {
            int index = y*width+x;
            if (equal(canvas[index], previous[index])) { x++; continue; }
            printf("\033[%d;%dH", y+1, x+1);
            while (x < width) {
                index = y*width+x;
                if (equal(canvas[index], previous[index])) break;
                Cell cell = canvas[index];
                if (color && shade != cell.shade) {
                    fputs(palette[cell.shade], stdout);
                    shade = cell.shade;
                }
                putchar(cell.glyph);
                previous[index] = cell;
                x++;
            }
        }
    }
    fflush(stdout);
}
int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--no-color")) color = 0;
        else if (!strcmp(argv[i], "--help")) {
            puts("Usage: shark [--no-color]\nThree top-down ASCII sharks. q / Esc: quit; Space: pause.");
            return 0;
        } else {
            fprintf(stderr, "Unknown option: %s (try --help)\n", argv[i]);
            return 1;
        }
    }
    if (!isatty(STDIN_FILENO) || !isatty(STDOUT_FILENO)) {
        fputs("Please run shark in an interactive terminal.\n", stderr);
        return 1;
    }
    if (tcgetattr(STDIN_FILENO, &original)) { perror("tcgetattr"); return 1; }
    struct termios raw = original;
    raw.c_lflag &= (tcflag_t)~(ICANON | ECHO);
    raw.c_cc[VMIN] = 0; raw.c_cc[VTIME] = 0;
    if (tcsetattr(STDIN_FILENO, TCSANOW, &raw)) { perror("tcsetattr"); return 1; }
    terminal_changed = 1;
    atexit(restore);
    struct sigaction action = {0};
    action.sa_handler = stop;
    sigemptyset(&action.sa_mask);
    sigaction(SIGINT, &action, NULL); sigaction(SIGTERM, &action, NULL);
    sigaction(SIGHUP, &action, NULL); sigaction(SIGQUIT, &action, NULL);
    setvbuf(stdout, NULL, _IOFBF, 65536);
    fputs("\033[?1049h\033[?25l\033[0m\033[2J", stdout);
    Cell *canvas = NULL, *previous = NULL;
    int old_width = 0, old_height = 0, paused = 0;
    double time = 0, last = now();
    while (running) {
        double start = now();
        double dt = clamp(start-last, 0, .05);
        last = start;
        char key;
        while (read(STDIN_FILENO, &key, 1) == 1) {
            if (key == 'q' || key == 'Q' || key == 27) running = 0;
            if (key == ' ') paused = !paused;
        }
        if (!running) break;
        if (!paused) time += dt;
        struct winsize size = {0};
        ioctl(STDOUT_FILENO, TIOCGWINSZ, &size);
        int width = (int)clamp(size.ws_col ? size.ws_col : 80, 2, 1001)-1;
        int height = (int)clamp(size.ws_row ? size.ws_row : 24, 1, 500);
        double aspect = size.ws_xpixel && size.ws_ypixel && size.ws_col && size.ws_row
            ? clamp(((double)size.ws_ypixel/size.ws_row)/((double)size.ws_xpixel/size.ws_col), 1, 3)
            : 2;
        if (width != old_width || height != old_height) {
            free(canvas); free(previous);
            canvas = calloc((size_t)width*(size_t)height, sizeof(*canvas));
            previous = calloc((size_t)width*(size_t)height, sizeof(*previous));
            if (!canvas || !previous) {
                free(canvas); free(previous);
                return 1;
            }
            old_width = width; old_height = height;
            fputs("\033[2J", stdout);
        }
        draw(canvas, width, height, aspect, time, paused);
        present(canvas, previous, width, height);
        double remaining = 1.0/60 - (now()-start);
        if (remaining > 0) {
            struct timespec delay = {0, (long)(remaining*1e9)};
            while (running && nanosleep(&delay, &delay) < 0 && errno == EINTR) {}
        }
    }
    free(canvas); free(previous);
    return 0;
}
