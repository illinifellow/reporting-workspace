/**
 * @file The tests that change what every browser of the user shares (the worklist view, settings,
 * the layout, the demo data), in the order they must run: one worker, after every parallel test,
 * the demo reset last because it undoes every other test's work. Each module under `exclusive/`
 * holds one area's tests and documents what breaks them.
 */
import "@/e2e/specs/exclusive/worklist";
import "@/e2e/specs/exclusive/settings";
import "@/e2e/specs/exclusive/dock";
import "@/e2e/specs/exclusive/voice";
import "@/e2e/specs/exclusive/demo";
