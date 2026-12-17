/**
 * Storage keys and DICOMweb paths: only safe keys reach a backend, and only the three DICOMweb shapes
 * map to storage. Breaks if a crafted path (`..`, absolute, odd characters) could read outside the
 * storage root, an unlisted file could be served, or an R2 body is announced with a length other
 * than the bytes streamed on, or the R2 variables are read under other names (the stand then falls
 * back to the local folder).
 */
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveDicomwebPath } from "@/server/dicomweb/routes";
import {
  createLocalStorage,
  decodedContentLength,
  isSafeStorageKey,
  parseListPage,
  readR2Settings,
} from "@/server/storage";

describe("storage keys", () => {
  it.each(["../etc/passwd", "/abs", "a/../b", "a//b", "a/b\u0000", ""])(
    "refuses %p",
    (key) => {
      expect(isSafeStorageKey(key)).toBe(false);
    },
  );

  it("round-trips bytes through the local folder", async () => {
    const storage = createLocalStorage(
      await mkdtemp(path.join(os.tmpdir(), "rw-storage-")),
    );
    await storage.put(
      "dicom-web/a/b",
      new TextEncoder().encode("hello"),
      "text/plain",
    );
    const stored = await storage.get("dicom-web/a/b");
    const chunks: Buffer[] = [];
    for await (const chunk of stored!.body) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("hello");
    expect(await storage.get("dicom-web/missing")).toBeNull();
  });

  /** Listing finds nested keys under one prefix only; deleting is idempotent. */
  it("lists by prefix and deletes in the local folder", async () => {
    const storage = createLocalStorage(
      await mkdtemp(path.join(os.tmpdir(), "rw-storage-")),
    );
    const bytes = new TextEncoder().encode("x");
    await storage.put("key-images/a.webp", bytes, "image/webp");
    await storage.put("key-images/b/c.webp", bytes, "image/webp");
    await storage.put("dicom-web/a", bytes, "application/dicom");
    expect((await storage.list("key-images")).sort()).toEqual([
      "key-images/a.webp",
      "key-images/b/c.webp",
    ]);
    expect(await storage.list("missing")).toEqual([]);
    await storage.delete("key-images/a.webp");
    await storage.delete("key-images/a.webp");
    expect(await storage.list("key-images")).toEqual(["key-images/b/c.webp"]);
    expect(await storage.list("dicom-web")).toEqual(["dicom-web/a"]);
    await expect(storage.list("../etc")).rejects.toThrow("Unsafe storage key");
  });
});

describe("R2 listing", () => {
  /** A truncated page hands back its continuation token; entity references are decoded. */
  it("reads keys and the continuation token of a ListObjectsV2 page", () => {
    expect(
      parseListPage(
        "<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>key-images/a.webp</Key></Contents><Contents><Key>key-images/b&amp;c.webp</Key></Contents><NextContinuationToken>t1</NextContinuationToken></ListBucketResult>",
      ),
    ).toEqual({
      keys: ["key-images/a.webp", "key-images/b&c.webp"],
      nextToken: "t1",
    });
    expect(
      parseListPage(
        "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>",
      ),
    ).toEqual({ keys: [], nextToken: null });
  });
});

describe("R2 body length", () => {
  // R2 answers JSON gzip-encoded without Content-Length; announcing 0 for it would send every
  // DICOMweb JSON file to the viewer empty.
  it("is unknown without Content-Length or for a content-encoded body", () => {
    expect(
      decodedContentLength(new Headers({ "content-encoding": "gzip" })),
    ).toBeNull();
    expect(
      decodedContentLength(
        new Headers({ "content-length": "120", "content-encoding": "gzip" }),
      ),
    ).toBeNull();
    expect(decodedContentLength(new Headers())).toBeNull();
  });

  it("is the announced length for a plain body", () => {
    expect(
      decodedContentLength(new Headers({ "content-length": "2508800" })),
    ).toBe(2508800);
  });
});

describe("DICOMweb paths", () => {
  it("maps the series list, metadata and frames, nothing else", () => {
    expect(resolveDicomwebPath("studies/1.2/series")).toEqual({
      key: "dicom-web/studies/1.2/series/index.json",
      contentType: "application/dicom+json",
    });
    expect(
      resolveDicomwebPath("studies/1.2/series/3.4/metadata")?.contentType,
    ).toBe("application/dicom+json");
    expect(
      resolveDicomwebPath("studies/1.2/series/3.4/instances/5.6/frames/1")
        ?.contentType,
    ).toBe("application/octet-stream");
    expect(resolveDicomwebPath("studies/1.2/series/index.json")).toBeNull();
    expect(resolveDicomwebPath("studies/../secrets")).toBeNull();
  });
});

describe("R2 settings", () => {
  const FULL_ENVIRONMENT = {
    R2_ENDPOINT: "https://account.r2.cloudflarestorage.com/",
    R2_ACCESS_KEY_ID: "key",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET: "studies",
  };

  it("reads all four variables and trims the endpoint's trailing slash", () =>
    expect(readR2Settings(FULL_ENVIRONMENT)).toEqual({
      endpoint: "https://account.r2.cloudflarestorage.com",
      accessKeyId: "key",
      secretAccessKey: "secret",
      bucket: "studies",
    }));

  it("falls back to the local folder when any variable is missing", () =>
    Object.keys(FULL_ENVIRONMENT).forEach((name) =>
      expect(
        readR2Settings({ ...FULL_ENVIRONMENT, [name]: undefined }),
      ).toBeNull(),
    ));
});
