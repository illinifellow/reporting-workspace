/**
 * @file Page object of the workstation: how a test reaches the worklist, the viewer, the report,
 * the dock and the side bar, by the names a reader sees (roles and accessible names), so a test
 * reads like the steps a radiologist takes.
 *
 * Waits are web-first: every helper returns once the screen shows the state it promises, never
 * after a fixed pause.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { E2E_CONFIG } from "@/e2e/config";
import type { CaseRow, WorkspaceApi } from "@/e2e/support/api";

/** A dock pane of the workstation. */
export type PaneId = "worklist" | "viewer" | "report";

/** Title of each pane as its header shows it. */
const PANE_TITLES: Record<PaneId, string> = {
  worklist: "Worklist",
  viewer: "Viewer",
  report: "Report",
};

/** Narrower than this, a pane is folded to a strip, px. */
const MIN_PANE_WIDTH = 200;

/** How long a pane gets to show after its rail button is pressed before it is pressed again, ms. */
const SETTLE_TIMEOUT = 5000;

/** The workstation of one page. */
export class Workspace {
  constructor(
    readonly page: Page,
    readonly api: WorkspaceApi,
  ) {}

  /** The side bar (rail). */
  get rail(): Locator {
    return this.page.getByRole("navigation", { name: "Workspace" });
  }

  /** The status bar at the bottom of the window. */
  get statusBar(): Locator {
    return this.page.getByRole("contentinfo");
  }

  /**
   * @param pane - The pane.
   * @returns The pane's frame (header and body).
   */
  pane(pane: PaneId): Locator {
    return this.page
      .locator("[data-panel-box]")
      .filter({ has: this.page.locator(`[data-surface="pane.${pane}"]`) });
  }

  /**
   * @param pane - The pane.
   * @returns The pane's body.
   */
  paneBody(pane: PaneId): Locator {
    return this.page.locator(`[data-surface="pane.${pane}"]`);
  }

  /** The worklist's case list. */
  get worklist(): Locator {
    return this.paneBody("worklist");
  }

  /**
   * @param patientName - Patient's display name.
   * @returns The button opening that patient's case.
   */
  openButton(patientName: string): Locator {
    return this.page.getByRole("button", {
      name: `Open the case of ${patientName}`,
    });
  }

  /**
   * Scrolls the worklist until a patient's case is listed (the list loads a page at a time as it
   * is scrolled), as a reader does before naming the patient.
   *
   * @param patientName - Patient's display name.
   */
  async scrollToCase(patientName: string): Promise<void> {
    const button = this.openButton(patientName);
    await expect(async () => {
      if (!(await button.count())) {
        await this.caseButtons.last().scrollIntoViewIfNeeded();
        await this.worklist.hover();
        await this.page.mouse.wheel(0, 2000);
      }
      await expect(button).toBeAttached({ timeout: SETTLE_TIMEOUT });
    }).toPass({ timeout: E2E_CONFIG.timeouts.expect });
    await button.scrollIntoViewIfNeeded();
  }

  /** Every case's open button, in the list's order. */
  get caseButtons(): Locator {
    return this.page.getByRole("button", { name: /^Open the case of / });
  }

  /** The report's text. */
  get editor(): Locator {
    return this.page.getByRole("textbox", { name: "Report text" });
  }

  /** The report's formatting toolbar. */
  get toolbar(): Locator {
    return this.page.getByRole("toolbar", { name: "Formatting" });
  }

  /**
   * @param name - Accessible name, exact.
   * @returns The report pane's button of that name.
   */
  reportButton(name: string | RegExp): Locator {
    return this.pane("report").getByRole("button", {
      name,
      exact: typeof name === "string",
    });
  }

  /** The viewer pane's header title with the active series and slice ("AX T2 · image 1/27"). */
  get viewerTitle(): Locator {
    return this.pane("viewer").locator("[data-pane-header]");
  }

  /**
   * Opens the workspace and waits until the worklist shows its cases, putting the default layout
   * back when another browser of the user has hidden or folded the worklist.
   *
   * @param path - Address to open (default: the workspace).
   */
  async open(path = "/"): Promise<void> {
    await this.page.goto(path);
    await expect(
      this.page.locator("[data-panel-box]:visible").first(),
    ).toBeVisible({
      timeout: E2E_CONFIG.timeouts.navigation,
    });
    // The user's saved layout lands a moment after the dock's defaults and may hide the worklist.
    await expect(async () => {
      if (!(await this.usable("worklist"))) await this.resetLayout();
      await expect(this.caseButtons.first()).toBeVisible({
        timeout: SETTLE_TIMEOUT,
      });
    }).toPass({ timeout: E2E_CONFIG.timeouts.navigation });
  }

  /**
   * Opens a case by its address, shows the viewer and the report if the layout hides them, and
   * waits until the report shows.
   *
   * @param patientName - Patient's display name.
   * @returns The case's row.
   */
  async openCase(patientName: string): Promise<CaseRow> {
    const row = await this.api.caseOf(patientName);
    await this.page.goto(`/cases/${row.id}`);
    await expect(
      this.page.locator("[data-panel-box]:visible").first(),
    ).toBeVisible({
      timeout: E2E_CONFIG.timeouts.navigation,
    });
    await this.ensureCasePanes();
    await this.waitForReport();
    return row;
  }

  /**
   * The layout belongs to the user and follows every browser signed in as him, so another browser
   * may have closed or folded the case's panes: then the default layout is put back.
   */
  async ensureCasePanes(): Promise<void> {
    // The user's saved layout lands a moment after the dock's defaults: checked until it holds.
    await expect(async () => {
      if (!(await this.usable("viewer")) || !(await this.usable("report")))
        await this.resetLayout();
      await expect(this.editor).toBeVisible({ timeout: SETTLE_TIMEOUT });
      expect(await this.usable("viewer")).toBe(true);
    }).toPass({ timeout: E2E_CONFIG.timeouts.navigation });
  }

  /**
   * @param pane - The pane.
   * @returns Whether the pane is on screen and wide enough to work in.
   */
  async usable(pane: PaneId): Promise<boolean> {
    const box = await this.pane(pane).boundingBox();
    return box !== null && box.width >= MIN_PANE_WIDTH;
  }

  /** Waits until the report pane shows the open case's report (loaded, whatever its text). */
  async waitForReport(): Promise<void> {
    await expect(this.editor).toBeVisible({
      timeout: E2E_CONFIG.timeouts.navigation,
    });
    await expect(this.statusBar).not.toContainText("Loading report", {
      timeout: E2E_CONFIG.timeouts.navigation,
    });
  }

  /** Waits until the viewer shows the first image of a series ("· image 1/27" in its title). */
  async waitForImages(): Promise<void> {
    await expect(this.viewerTitle).toContainText(/image \d+\/\d+/, {
      timeout: E2E_CONFIG.timeouts.viewer,
    });
  }

  /** The viewer's compare toggle, "Show the prior beside the study". */
  get compareToggle(): Locator {
    return this.paneBody("viewer").getByRole("button", {
      name: "Show the prior beside the study",
    });
  }

  /**
   * @returns Whether the viewer compares: "Scroll both series together" is enabled only while the
   *   prior is set beside the study.
   */
  async comparing(): Promise<boolean> {
    return this.paneBody("viewer")
      .getByRole("button", { name: "Scroll both series together" })
      .isEnabled();
  }

  /**
   * Turns the compare setting on or off with the viewer's toggle and waits until the viewer shows it.
   *
   * @param on - The state wanted; a toggle already in it is left alone.
   */
  async setComparing(on: boolean): Promise<void> {
    if ((await this.comparing()) === on) return;
    await this.compareToggle.click();
    await expect.poll(() => this.comparing()).toBe(on);
  }

  /**
   * Gives the viewer the keyboard by clicking near the bottom of its first viewport, a quarter of
   * its width in from the left (a click without a drag changes nothing in the image, and Add key
   * image sits at the bottom centre), so viewer shortcuts reach it.
   */
  async focusViewer(): Promise<void> {
    const viewport = this.paneBody("viewer")
      .locator("[data-viewportid]")
      .first();
    const box = await viewport.boundingBox();
    if (!box) throw new Error("No viewport on screen");
    await this.page.mouse.click(box.x + box.width / 4, box.y + box.height - 12);
  }

  /**
   * Places the caret at the end of the report's last paragraph and types there.
   *
   * @param text - What to type.
   */
  async typeAtEnd(text: string): Promise<void> {
    await this.caretAtEnd();
    await this.page.keyboard.type(text);
  }

  /**
   * Places the caret at the end of the report's last paragraph. End would stop at the end of the
   * paragraph's first wrapped line, so the selection is set on the paragraph itself.
   */
  async caretAtEnd(): Promise<void> {
    const last = this.editor.getByRole("paragraph").last();
    await last.click();
    await last.evaluate((paragraph) => {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(false);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
  }

  /** Waits until the status bar says the latest change reached the server. */
  async waitForSaved(): Promise<void> {
    await expect(this.statusBar).toContainText(/Report saved/, {
      timeout: E2E_CONFIG.timeouts.navigation,
    });
  }

  /**
   * Shows a pane from the side bar if it is not on screen.
   *
   * @param pane - The pane.
   */
  async showPane(pane: PaneId): Promise<void> {
    const body = this.paneBody(pane);
    // The rail button toggles, and the user's synced layout may open the pane just as it is
    // pressed: pressing again until the pane stays open settles either order.
    await expect(async () => {
      if (!(await body.isVisible())) {
        await this.rail
          .getByRole("button", { name: PANE_TITLES[pane], exact: true })
          .click();
      }
      await expect(body).toBeVisible({ timeout: SETTLE_TIMEOUT });
    }).toPass({ timeout: E2E_CONFIG.timeouts.expect });
  }

  /**
   * Opens Settings from the side bar at a section.
   *
   * @param section - The section's name in the Settings sidebar ("Display", "Data"…).
   */
  async openSettings(section: string): Promise<void> {
    await this.rail
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    const settings = this.page.locator('[data-surface="settings"]');
    await settings
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: section, exact: true })
      .click();
  }

  /** Leaves Settings by its back button, if they are open, and waits until they are gone. */
  async closeSettings(): Promise<void> {
    const settings = this.page.locator('[data-surface="settings"]');
    if (await settings.isVisible())
      await settings
        .getByRole("button", { name: "Back to the workspace" })
        .click();
    await expect(settings).toBeHidden();
  }

  /** Puts the panes back to the default layout (the palette's Reset layout). */
  async resetLayout(): Promise<void> {
    await this.runCommand("Reset layout");
    await expect(this.page.getByRole("dialog")).toBeHidden();
  }

  /**
   * Drags a seam between panes sideways with the mouse, as a reader resizes them.
   *
   * @param index - The seam's position from the left (0 is the first).
   * @param deltaX - How far to move it, px (negative is to the left).
   */
  async dragSeam(index: number, deltaX: number): Promise<void> {
    const seam = this.page.getByRole("separator").nth(index);
    const box = await seam.boundingBox();
    if (!box) throw new Error(`Seam ${index} is not on screen`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + deltaX, y, { steps: 12 });
    await this.page.mouse.up();
  }

  /**
   * Opens the command palette and runs a command by its title.
   *
   * @param title - The command's title as the palette lists it.
   */
  async runCommand(title: string): Promise<void> {
    const dialog = this.page.getByRole("dialog", { name: "Commands" });
    // A palette still playing its closing motion holds the last query; the next one opens fresh.
    await expect(dialog).toBeHidden();
    // A press before the page's shortcuts are listening is lost: pressed again until it opens.
    await expect(async () => {
      if (!(await dialog.isVisible()))
        await this.page.keyboard.press("ControlOrMeta+k");
      await expect(dialog).toBeVisible({ timeout: SETTLE_TIMEOUT });
    }).toPass({ timeout: E2E_CONFIG.timeouts.expect });
    await dialog.getByRole("textbox").fill(title);
    await dialog
      .getByRole("option", { name: new RegExp(`^${escapeRegExp(title)}`) })
      .first()
      .click();
  }
}

/**
 * @param text - Literal text.
 * @returns The text with every regular-expression character escaped.
 */
export const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
