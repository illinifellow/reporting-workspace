/**
 * The worklist's fuller card and its table columns: the priors summary, the queue time, readable
 * study descriptions, the shown columns (config defaults, the reader's choices, the fixed patient
 * column), the card's copyable accession and the column chooser. Breaks if a card loses its
 * accession or queue time, if a hidden column still shows, if the patient's column can be hidden,
 * or if the chooser stops changing the table.
 */
import { fireEvent, screen } from "@testing-library/react";
import { CaseCard } from "@/modules/worklist/components/card";
import { ColumnChooser } from "@/modules/worklist/components/columnChooser";
import {
  formatDuration,
  formatPriorsSummary,
  formatStudyLine,
  readableDescription,
} from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import { selectShownColumns } from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

const STRINGS = {
  priors: "{count} priors",
  onePrior: "{count} prior",
  noPriors: "no priors",
  priorsSummary: "{priors} · last {date}",
  durationMinutes: "{count} min",
  durationHours: "{count} h",
  durationDays: "{count} d",
};

const CASE: WorklistCase = {
  id: "a",
  status: "unread",
  holdUntil: null,
  signedAt: null,
  updatedAt: "2026-12-16T10:00:00.000Z",
  latestSeq: 1,
  patientName: "Jane Doe",
  sex: "F",
  ageYears: 50,
  accession: "RWA123",
  studyDate: "2026-12-10",
  region: "lumbar",
  description: "MRI LUMBAR SPINE WO CONTRAST",
  receivedAt: "2026-12-16T08:00:00.000Z",
  priorsCount: 2,
  lastPriorDate: "2020-05-22",
  keyImagesCount: 0,
};

describe("formats", () => {
  it("names the latest prior's date beside the count, and says none plainly", () => {
    expect(formatPriorsSummary(2, "2020-05-22", STRINGS)).toMatch(
      /^2 priors · last 22 May 2020$/,
    );
    expect(formatPriorsSummary(0, null, STRINGS)).toBe("no priors");
  });

  it("writes a queue time in whole minutes, hours or days", () => {
    expect(formatDuration(20_000, STRINGS)).toBe("1 min");
    expect(formatDuration(35 * 60_000, STRINGS)).toBe("35 min");
    expect(formatDuration(150 * 60_000, STRINGS)).toBe("2 h");
    expect(formatDuration(50 * 3_600_000, STRINGS)).toBe("2 d");
  });

  it("puts a long description in capitals into sentence case, keeping the kept words", () => {
    expect(readableDescription("MRI LUMBAR SPINE WO CONTRAST")).toBe(
      "MRI lumbar spine WO contrast",
    );
    expect(readableDescription("MRI lumbar spine")).toBe("MRI lumbar spine");
    expect(readableDescription("MRI L-SPINE")).toBe("MRI L-SPINE");
  });
});

describe("shown columns", () => {
  it("shows the config's columns, follows the reader's choices and keeps the patient's column", () => {
    const store = createStore();
    const shown = () => selectShownColumns(store.getState());
    expect(shown()).toContain("accession");
    expect(shown()).not.toContain("description");
    expect(shown()[0]).toBe("patientName");
    store.dispatch(
      worklistActions.SET_COLUMN_VISIBLE({
        column: "description",
        visible: true,
      }),
    );
    store.dispatch(
      worklistActions.SET_COLUMN_VISIBLE({
        column: "accession",
        visible: false,
      }),
    );
    store.dispatch(
      worklistActions.SET_COLUMN_VISIBLE({
        column: "patientName",
        visible: false,
      }),
    );
    expect(shown()).toContain("description");
    expect(shown()).not.toContain("accession");
    expect(shown()).toContain("patientName");
  });

  it("turns a column on and off from the chooser's switch", () => {
    const store = createStore();
    renderWithStore(<ColumnChooser label={""} />, store);
    fireEvent.click(screen.getByRole("switch", { name: "Key images" }));
    expect(selectShownColumns(store.getState())).toContain("keyImagesCount");
    expect(screen.getByRole("switch", { name: "Patient" })).toBeDisabled();
  });
});

describe("case card", () => {
  const now = Date.parse("2026-12-16T10:30:00.000Z");

  it("shows the accession, the priors summary and the time in queue, and copies the accession", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    jest.spyOn(document, "hasFocus").mockReturnValue(true);
    const onOpen = jest.fn();
    renderWithStore(
      <CaseCard
        item={CASE}
        current={false}
        open={false}
        now={now}
        onOpen={onOpen}
        onCopyFailed={jest.fn()}
      />,
    );
    expect(screen.getByText("2 priors")).toBeInTheDocument();
    expect(
      screen.getByText(/MRI lumbar spine WO contrast/),
    ).toBeInTheDocument();
    expect(screen.getByText(/In queue/).textContent).toBe("In queue 2 h");
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the accession RWA123" }),
    );
    expect(writeText).toHaveBeenCalledWith("RWA123");
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Open the case of Jane Doe" }),
    );
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("says nothing about the queue for a signed case", () => {
    renderWithStore(
      <CaseCard
        item={{ ...CASE, status: "signed" }}
        current={false}
        open={false}
        now={now}
        onOpen={jest.fn()}
        onCopyFailed={jest.fn()}
      />,
    );
    expect(screen.queryByText(/In queue/)).toBeNull();
  });
});

describe("formatStudyLine", () => {
  /** The region is said once: dropped when the description names it, kept when it does not. */
  it("leaves the region out when the description names it", () => {
    expect(formatStudyLine("Lumbar", "MRI lumbar spine WO contrast")).toBe(
      "MRI lumbar spine WO contrast",
    );
    expect(formatStudyLine("Lumbar", "MRI WO contrast")).toBe(
      "Lumbar · MRI WO contrast",
    );
  });
});
