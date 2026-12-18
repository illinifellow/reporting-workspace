/**
 * @jest-environment node
 *
 * Opening the microphone a reader chose in Settings → Voice. A phone used as the computer's
 * microphone gets a new device id each time it reconnects, so a stored choice can point at a
 * device that is no longer there; listening must then use the default microphone instead of
 * stopping with "we couldn't find a microphone". Breaks when a missing chosen device stops
 * listening, when a refused permission is hidden behind the default device, or when a present
 * chosen device is not asked for exactly.
 */
import { requestMicrophoneStream } from "@/modules/voice/sagas/listen";

const STREAM = { id: "stream" } as unknown as MediaStream;

/**
 * Installs a `navigator.mediaDevices.getUserMedia` that answers by the constraints it gets.
 *
 * @param answer - Returns the stream or throws, per call's constraints.
 * @returns The constraints of every call, in order.
 */
const installGetUserMedia = (
  answer: (constraints: MediaStreamConstraints) => MediaStream,
): MediaStreamConstraints[] => {
  const calls: MediaStreamConstraints[] = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          calls.push(constraints);
          return answer(constraints);
        },
      },
    },
  });
  return calls;
};

/**
 * @param name - The DOMException name.
 * @returns An error shaped like a `getUserMedia` rejection.
 */
const rejection = (name: string) => Object.assign(new Error(name), { name });

describe("requestMicrophoneStream", () => {
  /** A stale id after the phone reconnects: the default microphone listens, the choice is kept. */
  it.each(["OverconstrainedError", "NotFoundError"])(
    "falls back to the default microphone when the chosen one is gone (%s)",
    async (name) => {
      const calls = installGetUserMedia((constraints) => {
        if (constraints.audio === true) return STREAM;
        throw rejection(name);
      });
      await expect(requestMicrophoneStream("gone-device")).resolves.toEqual({
        stream: STREAM,
        fallback: true,
      });
      expect(calls).toEqual([
        { audio: { deviceId: { exact: "gone-device" } } },
        { audio: true },
      ]);
    },
  );

  /** A refused permission must surface as such, not be retried on another device. */
  it("rethrows a refused permission without trying the default", async () => {
    const calls = installGetUserMedia(() => {
      throw rejection("NotAllowedError");
    });
    await expect(requestMicrophoneStream("phone")).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    expect(calls).toHaveLength(1);
  });

  /** A connected chosen device is the one listened to. */
  it("asks for the chosen device exactly while it is connected", async () => {
    const calls = installGetUserMedia(() => STREAM);
    await expect(requestMicrophoneStream("phone")).resolves.toEqual({
      stream: STREAM,
      fallback: false,
    });
    expect(calls).toEqual([{ audio: { deviceId: { exact: "phone" } } }]);
  });
});
