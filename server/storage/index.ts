/**
 * Object storage adapter: Cloudflare R2 (S3 API, private bucket) or a local folder.
 *
 * DICOMweb files, key images and organization logos are read, written, listed and deleted only
 * through this adapter (the demo reset lists and deletes orphaned key images). R2 is used when
 * `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` are all set; otherwise
 * the folder `storage.localDir`. Keys are slash-separated paths of safe characters; anything else
 * (`..`, absolute paths, odd characters) is refused before touching either backend. The browser never
 * sees a storage key or a bucket URL: authenticated routes stream the bytes.
 */
import { createReadStream } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { AwsClient } from "aws4fetch";
import { SERVER_CONFIG } from "@/server/config";

/** One stored object, ready to stream. */
export interface StoredObject {
  body: Readable;
  /** Size in bytes when known. */
  contentLength: number | null;
}

/** Prefix of the static DICOMweb files in storage. */
export const DICOMWEB_STORAGE_PREFIX = "dicom-web";

/** The storage operations the server uses. */
export interface ObjectStorage {
  /** Backend name for logs. */
  readonly kind: "r2" | "local";
  /**
   * Reads an object.
   *
   * @param key - Object key.
   * @returns The object, or `null` when absent.
   */
  get: (key: string) => Promise<StoredObject | null>;
  /**
   * Writes an object (overwriting).
   *
   * @param key - Object key.
   * @param bytes - Content.
   * @param contentType - Media type stored with it.
   */
  put: (
    key: string,
    bytes: Uint8Array<ArrayBuffer>,
    contentType: string,
  ) => Promise<void>;
  /**
   * Lists the keys under a folder-like prefix.
   *
   * @param prefix - Key prefix without the trailing slash (`key-images`); only keys under
   *   `<prefix>/` are returned.
   * @returns Every key under the prefix, in no particular order; empty when there is none.
   */
  list: (prefix: string) => Promise<string[]>;
  /**
   * Deletes an object; an absent object is not an error.
   *
   * @param key - Object key.
   */
  delete: (key: string) => Promise<void>;
}

/** Allowed key shape: path segments of letters, digits, `.`, `_`, `-`. */
const STORAGE_KEY_PATTERN =
  /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

/**
 * Tells whether a key is safe to hand to a backend.
 *
 * @param key - Candidate key.
 * @returns False for empty keys, `..` segments, absolute paths and unexpected characters.
 */
export const isSafeStorageKey = (key: string): boolean =>
  key.length > 0 &&
  key.length <= 1024 &&
  STORAGE_KEY_PATTERN.test(key) &&
  !key.split("/").some((segment) => segment === ".." || segment === ".");

/**
 * Refuses an unsafe key.
 *
 * @param key - Key.
 * @throws Error naming the problem (callers validate input first, so this is a programming error).
 */
const assertSafeKey = (key: string): void => {
  if (!isSafeStorageKey(key)) throw new Error("Unsafe storage key");
};

/**
 * Storage in a local folder.
 *
 * @param rootDir - Absolute folder.
 * @returns The adapter.
 */
export const createLocalStorage = (rootDir: string): ObjectStorage => ({
  kind: "local",
  get: async (key) => {
    assertSafeKey(key);
    const filePath = path.join(rootDir, key);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return null;
      return { body: createReadStream(filePath), contentLength: info.size };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  },
  put: async (key, bytes) => {
    assertSafeKey(key);
    const filePath = path.join(rootDir, key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, bytes);
  },
  list: async (prefix) => {
    assertSafeKey(prefix);
    try {
      const entries = await readdir(path.join(rootDir, prefix), {
        recursive: true,
        withFileTypes: true,
      });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) =>
          path
            .relative(rootDir, path.join(entry.parentPath, entry.name))
            .split(path.sep)
            .join("/"),
        );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  },
  delete: async (key) => {
    assertSafeKey(key);
    await rm(path.join(rootDir, key), { force: true });
  },
});

/** R2 connection settings. */
export interface R2Settings {
  /** S3 API origin of the account, e.g. `https://<account>.r2.cloudflarestorage.com`, no trailing slash. */
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/**
 * Size of a fetched body as the reader will receive it.
 *
 * R2 answers compressible objects gzip-encoded and without `Content-Length`; `fetch` decodes the body,
 * so any announced length then describes the encoded bytes, not the ones streamed on.
 *
 * @param headers - Response headers.
 * @returns The length when `Content-Length` is present and the body is not content-encoded, else
 *   `null`.
 */
export const decodedContentLength = (headers: Headers): number | null => {
  const header = headers.get("content-length");
  if (header === null || headers.get("content-encoding")) return null;
  const length = Number(header);
  return Number.isSafeInteger(length) && length >= 0 ? length : null;
};

/** XML character references a ListObjectsV2 answer may carry. */
const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/**
 * Decodes XML character references.
 *
 * @param text - Element text.
 * @returns The text with `&amp;`-style references replaced.
 */
const decodeXml = (text: string): string =>
  text.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_match, name: string) => XML_ENTITIES[name],
  );

/**
 * Reads one page of an S3 ListObjectsV2 answer.
 *
 * @param xml - Response body.
 * @returns The page's keys and the continuation token when the listing is truncated, else `null`.
 */
export const parseListPage = (
  xml: string,
): { keys: string[]; nextToken: string | null } => {
  const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) =>
    decodeXml(match[1]),
  );
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const token = xml.match(
    /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/,
  );
  return { keys, nextToken: truncated && token ? decodeXml(token[1]) : null };
};

/**
 * Storage in a private R2 bucket over the S3 API (signed requests, no public URLs).
 *
 * @param settings - Endpoint, keys and bucket.
 * @returns The adapter.
 * @throws Error from `get`/`put`/`list`/`delete` naming the status when R2 answers neither success
 *   nor 404.
 */
export const createR2Storage = (settings: R2Settings): ObjectStorage => {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const urlOf = (key: string) =>
    `${settings.endpoint}/${settings.bucket}/${key
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
  return {
    kind: "r2",
    get: async (key) => {
      assertSafeKey(key);
      const response = await client.fetch(urlOf(key));
      if (response.status === 404) return null;
      if (!response.ok || !response.body)
        throw new Error(`R2 GET answered ${response.status}`);
      return {
        body: Readable.fromWeb(
          response.body as import("node:stream/web").ReadableStream<Uint8Array>,
        ),
        contentLength: decodedContentLength(response.headers),
      };
    },
    put: async (key, bytes, contentType) => {
      assertSafeKey(key);
      const response = await client.fetch(urlOf(key), {
        method: "PUT",
        body: bytes,
        headers: { "Content-Type": contentType },
      });
      if (!response.ok) throw new Error(`R2 PUT answered ${response.status}`);
    },
    list: async (prefix) => {
      assertSafeKey(prefix);
      const keys: string[] = [];
      let token: string | null = null;
      do {
        const query = new URLSearchParams({
          "list-type": "2",
          prefix: `${prefix}/`,
        });
        if (token) query.set("continuation-token", token);
        const response = await client.fetch(
          `${settings.endpoint}/${settings.bucket}?${query}`,
        );
        if (!response.ok)
          throw new Error(`R2 LIST answered ${response.status}`);
        const page = parseListPage(await response.text());
        keys.push(...page.keys);
        token = page.nextToken;
      } while (token);
      return keys;
    },
    delete: async (key) => {
      assertSafeKey(key);
      const response = await client.fetch(urlOf(key), { method: "DELETE" });
      if (!response.ok && response.status !== 404)
        throw new Error(`R2 DELETE answered ${response.status}`);
    },
  };
};

/**
 * Reads the R2 settings from the environment.
 *
 * @param environment - Variables (defaults to `process.env`).
 * @returns The settings when all four variables are set, else `null`.
 */
export const readR2Settings = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
): R2Settings | null => {
  const endpoint = environment.R2_ENDPOINT?.replace(/\/+$/, "");
  const accessKeyId = environment.R2_ACCESS_KEY_ID;
  const secretAccessKey = environment.R2_SECRET_ACCESS_KEY;
  const bucket = environment.R2_BUCKET;
  return endpoint && accessKeyId && secretAccessKey && bucket
    ? { endpoint, accessKeyId, secretAccessKey, bucket }
    : null;
};

let activeStorage: ObjectStorage | null = null;

/**
 * The process-wide storage.
 *
 * @returns R2 when configured, else the local folder.
 */
export const getStorage = (): ObjectStorage => {
  if (activeStorage) return activeStorage;
  const r2 = readR2Settings();
  activeStorage = r2
    ? createR2Storage(r2)
    : createLocalStorage(
        path.resolve(process.cwd(), SERVER_CONFIG.storage.localDir),
      );
  return activeStorage;
};

/**
 * Replaces the process-wide storage (tests) or clears it.
 *
 * @param storage - Adapter to use, or `null` to pick the configured one on next use.
 */
export const setStorage = (storage: ObjectStorage | null): void => {
  activeStorage = storage;
};
