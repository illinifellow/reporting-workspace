/**
 * Setup of the server test project: log lines are discarded (a test that checks them installs its
 * own sink), hooks get time for an embedded database to start under load, and every embedded
 * database a file opened is closed after its tests.
 */
import { setLogSink } from "@/modules/logger";
import { closeTestDatabases } from "@/server/test/harness";

setLogSink(() => undefined);
jest.setTimeout(30_000);
afterAll(closeTestDatabases);
