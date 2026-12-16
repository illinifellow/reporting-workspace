/**
 * The report toolbar built from `config.yaml` → `toolbar`: every configured command reaches the
 * bar in the editable report, and only the pinned groups in a read-only one. Breaks when the
 * toolbar and its config disagree on a group's shape (the toolbar then throws while it folds).
 */
import { ReportToolbar } from "@/modules/report/components/toolbar";
import { REPORT_CONFIG } from "@/modules/report/config";
import { renderWithStore } from "@/test/renderWithStore";

/** Command ids the bar holds, row and fold menu together. */
const drawnCommands = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-command]")].map((node) =>
    node.getAttribute("data-command"),
  );

describe("ReportToolbar", () => {
  it("draws every configured command of an editable report", () => {
    const { container } = renderWithStore(
      <ReportToolbar editor={null} formatting />,
    );
    expect(drawnCommands(container)).toEqual(
      REPORT_CONFIG.toolbar.flatMap(({ commands }) => commands),
    );
  });

  it("keeps only the pinned groups of a read-only report", () => {
    const { container } = renderWithStore(
      <ReportToolbar editor={null} formatting={false} />,
    );
    expect(drawnCommands(container)).toEqual(
      REPORT_CONFIG.toolbar
        .filter(({ pinned }) => pinned)
        .flatMap(({ commands }) => commands),
    );
  });
});
