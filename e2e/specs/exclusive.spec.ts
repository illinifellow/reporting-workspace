/**
 * @file The tests that change what every browser of the user shares (the worklist view, settings,
 * the layout, the demo data), in the order they must run: one worker, after every parallel test,
 * the demo reset last because it undoes every other test's work. Each module under `exclusive/`
 * holds one area's tests and documents what breaks them.
 *
 * Around the chain: the reader's own view of the workspace (worklist, settings, layout). None of it
 * blocks a report, but each is shared by every browser of the user, which is why these tests run
 * alone. They change the signed-in user's settings on the server, which every browser of that user
 * shares, the browsers of people working on the same server included.
 */
import "@/e2e/specs/exclusive/worklist";
import "@/e2e/specs/exclusive/settings";
import "@/e2e/specs/exclusive/dock";
import "@/e2e/specs/exclusive/voice";
import "@/e2e/specs/exclusive/demo";
