/**
 * Setup of the server test project: log lines are discarded (a test that checks them installs its
 * own sink), hooks get time for an embedded database to start under load, every embedded database a
 * file opened is closed after its tests, and signing has an HMAC key when `.env` carries none.
 */
import { setLogSink } from "@/modules/logger";
import { closeTestDatabases } from "@/server/test/harness";

process.env.SIGNATURE_SECRET ||= "server-test-signature-secret-0123456789";
setLogSink(() => undefined);
jest.setTimeout(30_000);
afterAll(closeTestDatabases);
