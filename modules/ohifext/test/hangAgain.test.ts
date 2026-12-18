/**
 * The reader's hanging against the order in which series arrive. OHIF runs its own protocol once
 * the studies' first series settle, which can come after the bridge hung the target, and a prior's
 * series can arrive after compare was turned on. Breaks when the bridge stops laying the reader's
 * hanging again after OHIF's run (a case opened from the worklist shows a prior instead of the
 * target), when a comparison hung before the prior loaded never brings the prior beside it, or
 * when the compare toggle shows the wrong state while the series settle (a press then turns the
 * reader's comparison off).
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import type {
  HangingPlan,
  ViewerEvent,
  ViewerInstanceHandle,
  ViewerSeries,
} from "@/modules/ohifext/handle";
import { registerInstance } from "@/modules/ohifext/instances";
import { viewerActions, type ViewerStudy } from "@/modules/ohifext/reducer";
import { settingsActions } from "@/modules/settings/reducer";
import { createStore } from "@/store/configureStore";

const STUDIES: ViewerStudy[] = [
  {
    studyInstanceUid: "1.1",
    accession: "ACC1",
    studyDate: "2026-12-16",
    description: "MR L-spine",
    role: "target",
  },
  {
    studyInstanceUid: "1.2",
    accession: "ACC2",
    studyDate: "2024-03-12",
    description: "MR L-spine",
    role: "prior",
  },
];

/**
 * @param studyInstanceUid - The study of the series.
 * @param seriesNumber - Its series number, also naming its display set.
 * @returns A sagittal T2 series with images.
 */
const seriesOf = (
  studyInstanceUid: string,
  seriesNumber: number,
): ViewerSeries => ({
  studyInstanceUid,
  seriesInstanceUid: `${studyInstanceUid}.${seriesNumber}`,
  displaySetInstanceUid: `ds-${studyInstanceUid}-${seriesNumber}`,
  description: "SAG T2",
  seriesNumber,
  modality: "MR",
  imageCount: 17,
  plane: "sagittal",
});

/** Waits past the bridge's settle delay so a pending hanging runs. */
const settle = () =>
  new Promise((resolve) =>
    setTimeout(resolve, OHIFEXT_CONFIG.hangingSettleMs + 100),
  );

/**
 * Starts a store on a case with a target and a prior, the compare setting as given, and one viewer
 * whose hangings are recorded.
 *
 * @param comparing - The reader's compare setting.
 * @returns How to send the viewer's events, the recorded hangings and compare toggle states, and
 *   how to stop the viewer.
 */
const startViewer = (comparing: boolean) => {
  const store = createStore();
  store.dispatch(
    settingsActions.SET_PREFERENCE({
      section: "viewer",
      key: "autoCompare",
      value: comparing,
    }),
  );
  store.dispatch(viewerActions.GET_CASE({ caseId: "case-1" }));
  store.dispatch(
    viewerActions.GET_CASE_SUCCESS({
      caseId: "case-1",
      studies: STUDIES,
      levelMaps: [],
    }),
  );
  let emit: (event: ViewerEvent) => void = () => undefined;
  const hang = jest.fn<void, [HangingPlan]>();
  const showComparison = jest.fn<
    void,
    [{ available: boolean; active: boolean }]
  >();
  const handle = new Proxy(
    {
      instanceId: "viewer",
      listen: (listener: (event: ViewerEvent) => void) => {
        emit = listener;
        return () => undefined;
      },
      hang,
      showComparison,
    },
    {
      get: (target, key) =>
        key in target ? target[key as keyof typeof target] : jest.fn(),
    },
  ) as unknown as ViewerInstanceHandle;
  const stop = registerInstance(handle);
  return {
    emit: (event: ViewerEvent) => emit(event),
    hang,
    showComparison,
    stop,
  };
};

describe("hanging against the order series arrive in", () => {
  it("lays the reader's hanging again when OHIF runs its protocol", async () => {
    const { emit, hang, stop } = startViewer(false);
    try {
      emit({ kind: "seriesLoaded", series: [seriesOf("1.1", 1)] });
      await settle();
      expect(hang).toHaveBeenCalledTimes(1);
      emit({ kind: "seriesLoaded", series: [seriesOf("1.2", 1)] });
      await settle();
      expect(hang).toHaveBeenCalledTimes(1);
      emit({ kind: "protocolApplied" });
      await settle();
      expect(hang).toHaveBeenCalledTimes(2);
      expect(hang.mock.calls[1][0].displaySetInstanceUids[0]).toBe("ds-1.1-1");
    } finally {
      stop();
    }
  });

  it("brings the prior beside the target once its series load", async () => {
    const { emit, hang, stop } = startViewer(true);
    try {
      emit({ kind: "seriesLoaded", series: [seriesOf("1.1", 1)] });
      await settle();
      expect(hang.mock.calls.at(-1)?.[0].displaySetInstanceUids).toEqual([
        "ds-1.1-1",
      ]);
      emit({ kind: "seriesLoaded", series: [seriesOf("1.2", 1)] });
      await settle();
      expect(hang.mock.calls.at(-1)?.[0].displaySetInstanceUids).toEqual([
        "ds-1.1-1",
        "ds-1.2-1",
      ]);
    } finally {
      stop();
    }
  });

  it("shows the compare setting on the toggle before the series settle", () => {
    const { emit, hang, showComparison, stop } = startViewer(true);
    try {
      emit({ kind: "seriesLoaded", series: [seriesOf("1.1", 1)] });
      expect(showComparison).toHaveBeenLastCalledWith({
        available: true,
        active: true,
      });
      expect(hang).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});
