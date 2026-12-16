/**
 * The microphone test of Settings → Voice, as in Zoom or Meet: a live level meter of the chosen
 * microphone and a test recording of a few seconds played back at once, so the reader hears how
 * the workspace hears them.
 *
 * The test opens its own stream of the chosen device while the Settings row is shown (or after the
 * first press, where the browser has not yet allowed the microphone), and closes it on unmount.
 * Also here: {@link useMicrophones}, the browser's audio inputs for the microphone picker.
 */
import { useEffect, useRef, useState } from "react";
import { LuMic, LuPlay, LuSquare } from "react-icons/lu";
import Waveform, { type WaveformHandle } from "@/components/waveform";
import { useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import {
  createMicrophoneGraph,
  stepBallistics,
  teardownMicrophoneGraph,
  type MicrophoneGraph,
} from "@/modules/voice/audio/analyser";
import { audioContextProvider } from "@/modules/voice/audio/context";
import { meterBands } from "@/modules/voice/audio/meter";
import styles from "@/modules/voice/components/mictest/index.module.scss";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { resolveVoiceStrings } from "@/modules/voice/strings";

/** One audio input. */
export interface MicrophoneOption {
  deviceId: string;
  label: string;
}

/**
 * The browser's audio inputs, read again when a device comes or goes and when the page is allowed to
 * use the microphone (device names become readable then).
 *
 * @returns The inputs; labels are empty until the page may use the microphone.
 */
export const useMicrophones = (): MicrophoneOption[] => {
  const [devices, setDevices] = useState<MicrophoneOption[]>([]);
  useEffect(() => {
    const media =
      typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let alive = true;
    let permission: PermissionStatus | null = null;
    const read = () =>
      media
        .enumerateDevices()
        .then((all) => {
          if (alive)
            setDevices(
              all
                .filter(
                  (device) =>
                    device.kind === "audioinput" &&
                    device.deviceId !== "default",
                )
                .map((device) => ({
                  deviceId: device.deviceId,
                  label: device.label,
                })),
            );
        })
        .catch((error: unknown) =>
          logger.warn("microphones not listed", { error: String(error) }),
        );
    void read();
    media.addEventListener("devicechange", read);
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        permission = status;
        status.addEventListener("change", read);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      media.removeEventListener("devicechange", read);
      permission?.removeEventListener("change", read);
    };
  }, []);
  return devices;
};

/** The test's phase. */
type TestPhase = "idle" | "recording" | "playing" | "blocked";

/** The waveform's resting envelope. */
const SILENCE = [0];

/** Props of {@link MicTest}. */
export interface MicTestProps {
  /** The microphone to test, `default` for the system's. */
  deviceId: string;
}

/**
 * @param props - {@link MicTestProps}.
 * @returns The level meter and the test button.
 */
export const MicTest = ({ deviceId }: MicTestProps) => {
  const strings = useStrings(resolveVoiceStrings).micTest;
  const [phase, setPhase] = useState<TestPhase>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const waveform = useRef<WaveformHandle>(null);
  const player = useRef<HTMLAudioElement>(null);
  // The meter of the open stream: frames painted straight into the waveform and the level bar.
  useEffect(() => {
    if (!stream) return;
    const context = audioContextProvider.primeOnGesture();
    if (!context) return;
    let graph: MicrophoneGraph | null = null;
    let frame = 0;
    let looping = true;
    void context.resume().then(() => {
      if (!looping || context.state !== "running") return;
      graph = createMicrophoneGraph(stream, context);
      const active = graph;
      const paint = () => {
        if (!looping) return;
        active.analyser.getByteFrequencyData(active.bytes);
        stepBallistics(active.levels, active.bytes, VOICE_CONFIG.meter.release);
        waveform.current?.setAmplitudes(active.levels);
        root.current?.style.setProperty(
          "--meterLevel",
          meterBands(active.levels).level.toFixed(3),
        );
        frame = requestAnimationFrame(paint);
      };
      frame = requestAnimationFrame(paint);
    });
    return () => {
      looping = false;
      cancelAnimationFrame(frame);
      teardownMicrophoneGraph(graph);
      for (const track of stream.getTracks()) track.stop();
    };
  }, [stream]);
  // A new device: the open stream is replaced by one of that device, opened at once when the page
  // may already use the microphone.
  useEffect(() => {
    setStream(null);
    let alive = true;
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (alive && status.state === "granted") void openRef.current();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [deviceId]);
  /**
   * Opens the chosen microphone.
   *
   * @returns The stream, or `null` when the browser refused.
   */
  const open = async (): Promise<MediaStream | null> => {
    if (stream) return stream;
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase("blocked");
      return null;
    }
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        audio:
          deviceId === "default" ? true : { deviceId: { exact: deviceId } },
      });
      setStream(opened);
      return opened;
    } catch (error) {
      logger.warn("microphone test refused", { name: (error as Error).name });
      setPhase("blocked");
      return null;
    }
  };
  const openRef = useRef(open);
  openRef.current = open;
  /** Records the test, then plays it back. */
  const test = async () => {
    audioContextProvider.primeOnGesture();
    const source = await open();
    if (!source || typeof MediaRecorder === "undefined") return;
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(source);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      const audio = player.current;
      if (!audio) return;
      const url = URL.createObjectURL(
        new Blob(chunks, { type: recorder.mimeType }),
      );
      audio.src = url;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPhase("idle");
      };
      setPhase("playing");
      void audio.play().catch(() => setPhase("idle"));
    };
    setPhase("recording");
    recorder.start();
    setTimeout(
      () => recorder.stop(),
      VOICE_CONFIG.micTest.recordSeconds * 1000,
    );
  };
  const busy = phase === "recording" || phase === "playing";
  const Icon =
    phase === "recording" ? LuSquare : phase === "playing" ? LuPlay : LuMic;
  return (
    <div ref={root} className={styles.test} data-phase={phase}>
      <span className={styles.level} aria-hidden={"true"} />
      <Waveform
        ref={waveform}
        amplitudes={SILENCE}
        className={styles.waveform}
      />
      <button
        type={"button"}
        className={styles.button}
        disabled={busy}
        onClick={() => void test()}
      >
        <Icon aria-hidden={"true"} />
        <span>{strings[phase]}</span>
      </button>
      <audio ref={player} className={styles.player} />
    </div>
  );
};

export default MicTest;
