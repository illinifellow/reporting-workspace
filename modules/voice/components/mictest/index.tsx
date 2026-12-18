/**
 * The microphone test of Settings → Voice: the live waveform of the floating composer and one
 * button. The button records a few seconds and plays them back at once; the waveform follows the
 * recording, then the playback, so the reader hears and sees how the workspace hears them.
 *
 * The test opens its own stream of the chosen device only while it records, and stops only that
 * stream's tracks when the recording ends, the device changes or the row unmounts; the voice
 * capture's stream, the shared audio context and the stored device are never touched.
 * Also here: {@link useMicrophones}, the browser's audio inputs for the microphone picker.
 */
import { useEffect, useRef, useState } from "react";
import { LuMic, LuPlay } from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import SizeReserve from "@/components/sizereserve";
import Waveform, { type WaveformHandle } from "@/components/waveform";
import { useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import {
  ANALYSER_FFT_SIZE,
  ANALYSER_SMOOTHING,
  createMicrophoneGraph,
  stepBallistics,
  teardownMicrophoneGraph,
  type MicrophoneGraph,
} from "@/modules/voice/audio/analyser";
import { audioContextProvider } from "@/modules/voice/audio/context";
import styles from "@/modules/voice/components/mictest/index.module.scss";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { resolveVoiceStrings } from "@/modules/voice/strings";

/** One audio input. */
export interface MicrophoneOption {
  deviceId: string;
  label: string;
}

/** Every mounted picker's re-read, for {@link refreshMicrophones}. */
const microphoneReaders = new Set<() => void>();

/** Reads the audio inputs again in every mounted picker (labels become readable once allowed). */
export const refreshMicrophones = (): void => {
  for (const read of microphoneReaders) read();
};

/**
 * Whether the browser has refused the microphone for good, so it will not ask again.
 *
 * @returns `true` when the permission is `denied`; `false` when it may still ask or is unknown.
 */
const isMicrophoneDenied = (): Promise<boolean> =>
  navigator.permissions
    ? navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => status.state === "denied")
        .catch(() => false)
    : Promise.resolve(false);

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
    microphoneReaders.add(read);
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
      microphoneReaders.delete(read);
      media.removeEventListener("devicechange", read);
      permission?.removeEventListener("change", read);
    };
  }, []);
  return devices;
};

/** The test's phase. */
type TestPhase = "idle" | "recording" | "playing" | "blocked";

/** The waveform's resting envelope: a flat dotted line. */
const SILENCE = [0];

/** An analyser the meter reads, with its reused buffers. */
interface LevelTap {
  analyser: AnalyserNode;
  bytes: Uint8Array<ArrayBuffer>;
  levels: number[];
}

/** The playback's tap: the test recording's element routed through an analyser to the speakers. */
interface PlaybackTap extends LevelTap {
  /** The element the tap was built on; a media element takes one source node for its lifetime. */
  element: HTMLAudioElement;
}

/**
 * Routes an audio element through an analyser to the context's output, so the meter can follow
 * what plays.
 *
 * @param element - The element to tap.
 * @param context - The running audio context.
 * @returns The tap.
 */
const createPlaybackTap = (
  element: HTMLAudioElement,
  context: AudioContext,
): PlaybackTap => {
  const source = context.createMediaElementSource(element);
  const analyser = context.createAnalyser();
  analyser.fftSize = ANALYSER_FFT_SIZE;
  analyser.smoothingTimeConstant = ANALYSER_SMOOTHING;
  source.connect(analyser);
  analyser.connect(context.destination);
  return {
    element,
    analyser,
    bytes: new Uint8Array(analyser.frequencyBinCount),
    levels: new Array<number>(analyser.frequencyBinCount).fill(0),
  };
};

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
  const [denied, setDenied] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const waveform = useRef<WaveformHandle>(null);
  const microphoneTap = useRef<MicrophoneGraph | null>(null);
  const playbackTap = useRef<PlaybackTap | null>(null);
  // The microphone's tap, built on the open stream and torn down with it.
  useEffect(() => {
    if (!stream) return;
    const context = audioContextProvider.primeOnGesture();
    if (!context) return;
    let alive = true;
    void context.resume().then(() => {
      if (alive && context.state === "running")
        microphoneTap.current = createMicrophoneGraph(stream, context);
    });
    return () => {
      alive = false;
      teardownMicrophoneGraph(microphoneTap.current);
      microphoneTap.current = null;
      for (const track of stream.getTracks()) track.stop();
    };
  }, [stream]);
  // The waveform: frames painted straight into it, from the playback while it plays and from the
  // test's own microphone stream while it records.
  useEffect(() => {
    if (!stream && phase !== "playing") return;
    let frame = 0;
    const paint = () => {
      const tap: LevelTap | null =
        phase === "playing" ? playbackTap.current : microphoneTap.current;
      if (tap) {
        tap.analyser.getByteFrequencyData(tap.bytes);
        stepBallistics(tap.levels, tap.bytes, VOICE_CONFIG.meter.release);
      }
      waveform.current?.setAmplitudes(tap ? tap.levels : SILENCE);
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frame);
      waveform.current?.setAmplitudes(SILENCE);
    };
  }, [stream, phase]);
  // A new device closes the test's stream; the next test opens one of that device.
  useEffect(() => setStream(null), [deviceId]);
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
      void isMicrophoneDenied().then(setDenied);
      return null;
    }
  };
  /**
   * Asks the browser for the microphone from the press itself, so it shows its permission dialog;
   * the probe's tracks stop at once and the pickers read the now-labelled devices. Where the
   * browser refuses for good, the row says how to allow it instead.
   */
  const allow = async () => {
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of probe.getTracks()) track.stop();
      setDenied(false);
      setPhase("idle");
      refreshMicrophones();
    } catch (error) {
      logger.warn("microphone access refused", {
        name: (error as Error).name,
      });
      setDenied(await isMicrophoneDenied());
    }
  };
  /** Records the test, then plays it back; while blocked, asks for the microphone instead. */
  const test = async () => {
    // Playback runs to its end; a press meanwhile starts nothing.
    if (phase === "playing") return;
    if (phase === "blocked") return allow();
    audioContextProvider.primeOnGesture();
    const source = await open();
    if (!source || typeof MediaRecorder === "undefined") return;
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(source);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      // The test's own stream closes as soon as its recording ends.
      setStream(null);
      const audio = player.current;
      if (!audio) return;
      const url = URL.createObjectURL(
        new Blob(chunks, { type: recorder.mimeType }),
      );
      audio.src = url;
      const context = audioContextProvider.getContext();
      if (context && playbackTap.current?.element !== audio)
        playbackTap.current = createPlaybackTap(audio, context);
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
  // Every phase's button is laid out in one reserved slot, so the row never moves as they swap.
  const button = (shown: TestPhase) => (
    <Button
      variant={"secondary"}
      size={COMPACT}
      Icon={shown === "playing" ? LuPlay : LuMic}
      state={shown === "recording" ? "loading" : null}
      aria-disabled={shown === "playing" || undefined}
      className={styles.button}
      onClick={() => void test()}
    >
      {strings[shown]}
    </Button>
  );
  return (
    <div
      className={styles.test}
      data-phase={phase}
      aria-busy={busy || undefined}
    >
      <Waveform
        ref={waveform}
        amplitudes={SILENCE}
        className={styles.waveform}
      />
      <SizeReserve
        activeKey={phase}
        states={{
          idle: button("idle"),
          recording: button("recording"),
          playing: button("playing"),
          blocked: button("blocked"),
        }}
      />
      {phase === "blocked" && denied ? (
        <p className={styles.denied} role={"status"}>
          {strings.denied}
        </p>
      ) : null}
      <audio ref={player} className={styles.player} />
    </div>
  );
};

export default MicTest;
