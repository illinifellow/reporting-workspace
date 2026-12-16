/**
 * @file The patient sheet's body: facts, history, studies, folding, sketch, failure and copy.
 *
 * Fails when a fact or study goes missing, the role tags show for a lone study, a closed section
 * stops stating its count, the sketch or the retry disappears, or a press stops copying.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PatientPanel } from "@/modules/patient/components/panel";
import { DEFAULT_CHOICES } from "@/modules/patient/reducer";
import { resolvePatientStrings } from "@/modules/patient/strings";
import type { CaseInfo, CaseStudy } from "@/modules/patient/types";

const strings = resolvePatientStrings("en");

const study = (id: string, accession: string, date: string): CaseStudy => ({
  id,
  studyInstanceUid: `1.2.${id}`,
  accession,
  studyDate: date,
  region: "lumbar",
  modality: "MR",
  description: `MRI lumbar ${id}`,
});

const INFO: CaseInfo = {
  patient: {
    id: "p",
    displayName: "Jane Doe",
    sex: "F",
    birthDate: "1970-03-12",
    ageYears: 54,
    weightKg: 70,
    clinicalHistory: "Low back pain (ICD-10: M54.5)",
  },
  target: study("t", "ACC-T", "2026-12-16"),
  priors: [study("p1", "ACC-P1", "2024-03-12")],
};

const renderPanel = (props: Partial<Parameters<typeof PatientPanel>[0]> = {}) =>
  render(
    <PatientPanel
      info={INFO}
      failed={false}
      onRetry={jest.fn()}
      open={DEFAULT_CHOICES.open}
      onToggleSection={jest.fn()}
      onCopyFailed={jest.fn()}
      strings={strings}
      {...props}
    />,
  );

describe("PatientPanel", () => {
  /** Every fact, the cleaned history and both studies with their roles are on screen. */
  it("shows the patient, the history and the studies", () => {
    renderPanel();
    for (const text of [
      "Jane Doe",
      "Female",
      "54y",
      "12 Mar 1970",
      "70 kg",
      "Low back pain",
      "ACC-T",
      "ACC-P1",
      "Target",
      "Prior",
      "MRI lumbar p1",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
  });

  /** A lone study needs no role tag: there is nothing to tell it from. */
  it("drops the role tags without priors", () => {
    renderPanel({ info: { ...INFO, priors: [] } });
    expect(screen.queryByText("Target")).toBeNull();
  });

  /** A closed section keeps its heading and says how many entries it hides; a press toggles it. */
  it("states the count of a closed section and toggles on press", () => {
    const onToggleSection = jest.fn();
    renderPanel({
      open: { ...DEFAULT_CHOICES.open, studies: false },
      onToggleSection,
    });
    expect(screen.queryByText("ACC-T")).toBeNull();
    expect(screen.getByText("(2)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Studies/ }));
    expect(onToggleSection).toHaveBeenCalledWith("studies");
  });

  /** Without data the same sections are sketched, busy, with no values. */
  it("sketches the sections while loading", () => {
    const { container } = renderPanel({ info: undefined });
    expect(container.firstElementChild).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Jane Doe")).toBeNull();
    expect(screen.getByText("Patient")).toBeInTheDocument();
  });

  /** A failed load offers a retry instead of a sketch that never ends. */
  it("offers a retry after a failed load", () => {
    const onRetry = jest.fn();
    renderPanel({ info: undefined, failed: true, onRetry });
    fireEvent.click(screen.getByRole("button", { name: strings.retry }));
    expect(onRetry).toHaveBeenCalled();
  });

  /** A value copies itself; a refusal is reported, never swallowed. */
  it("copies a value and reports a refusal", async () => {
    const writeText = jest.fn().mockResolvedValueOnce(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    jest.spyOn(document, "hasFocus").mockReturnValue(true);
    const onCopyFailed = jest.fn();
    renderPanel({ onCopyFailed });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy ACC-T" }));
    });
    expect(writeText).toHaveBeenCalledWith("ACC-T");
    writeText.mockRejectedValueOnce(new Error("denied"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Jane Doe" }));
    });
    expect(onCopyFailed).toHaveBeenCalled();
  });
});
